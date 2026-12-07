import {
  BaseExtension,
  ChartContext
} from "./base.extension";
import {
  inject,
  Injectable
} from "@angular/core";
import {
  combineLatest,
  distinctUntilChanged,
  Observable,
  Subscription,
  switchMap
} from "rxjs";
import {
  map,
  startWith
} from "rxjs/operators";
import {IPositionLineAdapter} from '@terminal-widgets-lib/assets/charting_library';
import {DASHBOARD_CONTEXT_SERVICE} from '@terminal-core-lib/features/dashboard/services/dashboard-context-service.types';
import {PortfolioSubscriptionsService} from '@terminal-core-lib/features/portfolios/services/portfolio-subscriptions';
import {TranslatorService} from '@terminal-core-lib/features/translations/services/translator.service';
import {
  LineMarkerPosition,
  TechChartWidgetSettings
} from '@terminal-widgets-lib/widgets/tech-chart/widget-settings.types';
import {Position} from '@terminal-core-lib/features/portfolios/types/position.types';
import {ChartDrawings} from './chart-drawings';

@Injectable()
export class PositionDisplayExtension extends BaseExtension {
  private readonly currentDashboardService = inject(DASHBOARD_CONTEXT_SERVICE);

  private readonly portfolioSubscriptionsService = inject(PortfolioSubscriptionsService);

  private readonly translatorService = inject(TranslatorService);

  private readonly lines = new ChartDrawings<IPositionLineAdapter>(line => line.remove());

  private positionSub: Subscription | null = null;

  apply(context: ChartContext): void {
    this.destroyState();
    if (!(context.settings.showPosition ?? true)) {
      return;
    }

    const chartApi = this.getChartApi(context);
    const themeColors = context.theme.themeColors;
    this.positionSub = combineLatest({
      position: this.getCurrentPosition(context.settings),
      translator: this.translatorService.getTranslator('tech-chart/tech-chart')
    }).subscribe(({position, translator}) => {
      if (!position) {
        this.lines.clear();
        return;
      }

      const color = position.qtyTFutureBatch >= 0 ? themeColors.buyColor : themeColors.sellColor;
      const backgroundColor = position.qtyTFutureBatch >= 0 ? themeColors.buyColorBackground : themeColors.sellColorBackground;

      void this.lines.set('position', () => chartApi.createPositionLine(), line => {
        line.setText(translator(['position']))
          .setQuantity(position.qtyTFutureBatch.toString())
          .setPrice(position.avgPrice)
          .setLineColor(color)
          .setBodyBackgroundColor(themeColors.componentBackground)
          .setBodyBorderColor(color)
          .setQuantityBackgroundColor(color)
          .setQuantityBorderColor(backgroundColor)
          .setQuantityTextColor(themeColors.chartPrimaryTextColor)
          .setBodyTextColor(themeColors.chartPrimaryTextColor)
          .setLineLength(this.getMarkerLineLengthPercent(context.settings.positionLineMarkerPosition), "percentage");
      });
    });
  }

  destroyState(): void {
    this.positionSub?.unsubscribe();
    this.lines.clear();
  }

  private getCurrentPosition(settings: TechChartWidgetSettings): Observable<Position | null> {
    return this.currentDashboardService.selectedPortfolio$.pipe(
      switchMap(portfolio => this.portfolioSubscriptionsService.getAllPositionsSubscription(portfolio.portfolio, portfolio.exchange).pipe(
        startWith([])
      )),
      map(positions => positions.filter(p => p.avgPrice && p.qtyTFutureBatch)),
      map(x => x.find(p => p.targetInstrument.symbol === settings.symbol && p.targetInstrument.exchange === settings.exchange) ?? null),
      distinctUntilChanged((p, c) => p?.avgPrice === c?.avgPrice && p?.qtyTFutureBatch === c?.qtyTFutureBatch),
    );
  }

  private getMarkerLineLengthPercent(position: LineMarkerPosition | undefined): number {
    switch (position) {
      case LineMarkerPosition.Left:
        return 90;
      case LineMarkerPosition.Middle:
        return 40;
      default:
        return 10;
    }
  }
}

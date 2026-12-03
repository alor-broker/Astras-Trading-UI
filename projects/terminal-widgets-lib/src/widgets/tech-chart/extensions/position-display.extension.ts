import {inject, Injectable} from '@angular/core';
import {combineLatest, distinctUntilChanged, map, startWith, Subscription, switchMap} from 'rxjs';
import {DASHBOARD_CONTEXT_SERVICE} from '@terminal-core-lib/features/dashboard/services/dashboard-context-service.types';
import {PortfolioSubscriptionsService} from '@terminal-core-lib/features/portfolios/services/portfolio-subscriptions';
import {TranslatorService} from '@terminal-core-lib/features/translations/services/translator.service';
import {LineMarkerPosition} from '../widget-settings.types';
import {BaseExtension, ChartContext} from './base.extension';

@Injectable()
export class PositionDisplayExtension extends BaseExtension {
  private readonly dashboard = inject(DASHBOARD_CONTEXT_SERVICE);
  private readonly portfolios = inject(PortfolioSubscriptionsService);
  private readonly translations = inject(TranslatorService);
  private subscription?: Subscription;

  apply(context: ChartContext): void {
    this.destroyState();
    if (!(context.settings.showPosition ?? true)) {
      return;
    }

    const position$ = this.dashboard.selectedPortfolio$.pipe(
      switchMap(({portfolio, exchange}) => this.portfolios.getAllPositionsSubscription(portfolio, exchange).pipe(
        map(positions => positions.find(p => p.avgPrice !== 0 && p.qtyTFutureBatch !== 0
          && p.targetInstrument.symbol === context.settings.symbol && p.targetInstrument.exchange === context.settings.exchange)),
        startWith(null)
      )),
      distinctUntilChanged((a, b) => a?.avgPrice === b?.avgPrice && a?.qtyTFutureBatch === b?.qtyTFutureBatch)
    );
    this.subscription = combineLatest({
      position: position$,
      translate: this.translations.getTranslator('tech-chart/tech-chart')
    }).subscribe(({position, translate}) => {
      if (!position) {
        context.lines.removeLine('position');
        return;
      }
      const colors = context.theme.themeColors;
      const isLong = position.qtyTFutureBatch > 0;
      const color = isLong ? colors.buyColor : colors.sellColor;
      context.lines.setLine({
        id: 'position',
        price: position.avgPrice,
        text: translate(['position']),
        quantity: position.qtyTFutureBatch,
        markerPosition: context.settings.positionLineMarkerPosition ?? LineMarkerPosition.Right,
        lineColor: color,
        background: colors.componentBackground,
        textColor: colors.chartPrimaryTextColor,
        quantityBackground: color,
        quantityBorder: isLong ? colors.buyColorBackground : colors.sellColorBackground,
        quantityColor: colors.chartPrimaryTextColor
      });
    });
    this.subscription.add(() => context.lines.removeLine('position'));
  }

  destroyState(): void {
    this.subscription?.unsubscribe();
  }
}

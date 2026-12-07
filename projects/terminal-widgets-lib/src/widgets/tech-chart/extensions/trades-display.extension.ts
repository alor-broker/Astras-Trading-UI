import {
  BaseExtension,
  ChartContext
} from "./base.extension";
import {
  combineLatest,
  Subject,
  Subscription,
  take,
  TeardownLogic
} from "rxjs";
import {
  inject,
  Injectable
} from "@angular/core";
import {
  debounceTime,
  map
} from "rxjs/operators";
import {Trade} from '@terminal-core-lib/features/portfolios/types/trade.types';
import {ChartDrawings} from './chart-drawings';
import {DASHBOARD_CONTEXT_SERVICE} from '@terminal-core-lib/features/dashboard/services/dashboard-context-service.types';
import {PortfolioSubscriptionsService} from '@terminal-core-lib/features/portfolios/services/portfolio-subscriptions';
import {TranslatorService} from '@terminal-core-lib/features/translations/services/translator.service';
import {MarketService} from '@terminal-core-lib/features/market-config/market.service';
import {TradesHistoryService} from '@terminal-core-lib/features/client-info/services/trade-history.service';
import {MarketExchange} from '@terminal-core-lib/features/market-config/market-config.types';
import {TranslatorFn} from '@terminal-core-lib/features/translations/services/translator-service.types';
import {
  TechChartTradesDisplaySettings,
  TradeDisplayMarker
} from '@terminal-widgets-lib/widgets/tech-chart/widget-settings.types';
import {
  EntityId,
  IChartWidgetApi,
  TimezoneInfo
} from '@terminal-widgets-lib/assets/charting_library';
import {ThemeSettings} from '@terminal-core-lib/features/themes/themes.types';
import {Side} from '@terminal-core-lib/common/types/side.types';
import {PortfolioKey} from '@terminal-core-lib/common/types/portfolio.types';

class TradesState {
  readonly drawings: ChartDrawings<EntityId>;

  private readonly loadedData = new Map<string, Trade>();

  private oldestTrade: Trade | null = null;

  private readonly tearDown = new Subscription();

  constructor(readonly chart: IChartWidgetApi) {
    this.drawings = new ChartDrawings(id => chart.removeEntity(id));
    this.tearDown.add(() => this.drawings.clear());
  }

  addLoadedItem(item: Trade): void {
    this.loadedData.set(item.id, item);

    if (!this.oldestTrade || this.oldestTrade.date.getTime() > item.date.getTime()) {
      this.oldestTrade = item;
    }
  }

  getOldestTrade(): Trade | null {
    return this.oldestTrade;
  }

  getTradesForRange(fromSec: number, toSec: number): Trade[] {
    return Array.from(this.loadedData.values())
      .filter(t => {
        const tradeTime = Math.round(t.date.getTime() / 1000);
        return tradeTime >= fromSec && tradeTime <= toSec;
      });
  }

  destroy(): void {
    this.tearDown.unsubscribe();
  }

  onDestroy(teardown: TeardownLogic): void {
    this.tearDown.add(teardown);
  }
}

@Injectable()
export class TradesDisplayExtension extends BaseExtension {
  private readonly currentDashboardService = inject(DASHBOARD_CONTEXT_SERVICE);

  private readonly portfolioSubscriptionsService = inject(PortfolioSubscriptionsService);

  private readonly tradesHistoryService = inject(TradesHistoryService);

  private readonly translatorService = inject(TranslatorService);

  private readonly marketService = inject(MarketService);

  private tradesState: TradesState | null = null;

  private initTimezoneChangeSub: Subscription | null = null;

  private initTradesDisplaySub: Subscription | null = null;

  destroyState(): void {
    this.initTimezoneChangeSub?.unsubscribe();
    this.initTradesDisplaySub?.unsubscribe();
    this.tradesState?.destroy();
    this.tradesState = null;
  }

  apply(context: ChartContext): void {
    this.destroyState();
    if (!(context.settings.showTrades ?? false)) {
      return;
    }

    this.initTradesDisplay(context);
    this.initTimezoneChangeHandler(context);
  }

  private initTradesDisplay(context: ChartContext): void {
    const settings = context.settings;

    this.initTradesDisplaySub?.unsubscribe();
    this.initTradesDisplaySub = combineLatest({
      portfolio: this.currentDashboardService.selectedPortfolio$,
      exchanges: this.marketService.getAllExchanges(),
      translator: this.translatorService.getTranslator('tech-chart/tech-chart')
    }).subscribe(({portfolio, exchanges, translator}) => {
      this.tradesState?.destroy();
      const state = new TradesState(this.getChartApi(context));
      this.tradesState = state;

      state.onDestroy(
        this.portfolioSubscriptionsService.getTradesSubscription(portfolio.portfolio, portfolio.exchange).pipe(
          map(trades => trades.filter(t => t.targetInstrument.symbol === settings.symbol && t.targetInstrument.exchange === settings.exchange))
        ).subscribe(trades => {
          trades.forEach(trade => {
            state.addLoadedItem(trade);
            this.drawTrade(state, trade, context, exchanges, translator);
          });
        })
      );

      const visibleRangeChange$ = new Subject<void>();
      const checkHistoryHandler = (): void => visibleRangeChange$.next();
      const rangeChanged = state.chart.onVisibleRangeChanged();
      rangeChanged.subscribe(null, checkHistoryHandler);
      state.onDestroy(() => {
        visibleRangeChange$.complete();
        rangeChanged.unsubscribe(null, checkHistoryHandler);
      });

      const fillHistory = (): void => this.fillTradesHistoryCurrentRange(state, context, portfolio, exchanges, translator);
      state.onDestroy(visibleRangeChange$.pipe(debounceTime(500)).subscribe(fillHistory));
      fillHistory();
    });
  }

  private initTimezoneChangeHandler(context: ChartContext): void {
    const timezoneChangedHandler = (): void => this.initTradesDisplay(context);

    const timezoneApi = this.getChartApi(context).getTimezoneApi();

    timezoneApi.onTimezoneChanged()
      .subscribe(null, timezoneChangedHandler);

    this.initTimezoneChangeSub = new Subscription(() => {
      timezoneApi.onTimezoneChanged()
        .unsubscribe(null, timezoneChangedHandler);
    });
  }

  private drawTrade(
    state: TradesState,
    trade: Trade,
    context: ChartContext,
    exchanges: MarketExchange[],
    translator: TranslatorFn
  ): void {
    if (trade.targetInstrument.symbol !== context.settings.symbol
      || trade.targetInstrument.exchange !== context.settings.exchange
      || state.drawings.hasLoaded(trade.id)) {
      return;
    }

    const range = state.chart.getVisibleRange();
    const tradeTime = Math.round(trade.date.getTime() / 1000);
    if (tradeTime < range.from || tradeTime > range.to) {
      return;
    }

    const settings = context.settings.trades ?? {
      marker: TradeDisplayMarker.Arrows,
      buyTradeColor: context.theme.themeColors.buyColorAccent,
      sellTradeColor: context.theme.themeColors.sellColorAccent,
      markerSize: 20
    };

    void state.drawings.set(trade.id, () => {
      switch (settings.marker) {
        case TradeDisplayMarker.Arrows:
          return this.drawIconsShape(trade, state.chart, settings, {buy: 0xf30c, sell: 0xf309});
        case TradeDisplayMarker.Carets:
          return this.drawIconsShape(trade, state.chart, settings, {buy: 0xf0d8, sell: 0xf0d7});
        default:
          return this.drawNoteShape(trade, exchanges, state.chart, settings, context.theme, translator);
      }
    });
  }

  private drawNoteShape(
    trade: Trade,
    exchanges: MarketExchange[],
    chartApi: IChartWidgetApi,
    settings: TechChartTradesDisplaySettings,
    theme: ThemeSettings,
    translator: TranslatorFn): Promise<EntityId> {
    let chartSelectedTimezone: string | undefined = (chartApi.getTimezoneApi().getTimezone() as TimezoneInfo | undefined)?.id;
    if ((chartSelectedTimezone ?? 'exchange') === 'exchange') {
      const exchange = exchanges.find(x => x.exchange === trade.targetInstrument.exchange);
      chartSelectedTimezone = exchange?.settings.timezone;
    }

    const tradeDateStr = trade.date.toLocaleDateString(
      'RU-ru',
      {
        timeZone: chartSelectedTimezone
      }
    );

    const tradeTimeStr = trade.date.toLocaleTimeString(
      'RU-ru',
      {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: chartSelectedTimezone
      }
    );

    const tooltipParts = [
      `${translator(['sideLabel'])}: ${trade.side}`,
      `${translator(['priceLabel'])}: ${trade.price}`,
      `${translator(['qtyLabel'])}: ${trade.qtyBatch}`,
      `${translator(['timeLabel'])}: ${tradeDateStr} ${tradeTimeStr}`,
    ];

    const tradeTime = Math.round(trade.date.getTime() / 1000);

    return chartApi.createMultipointShape(
      [
        {
          time: tradeTime,
          price: trade.price
        }
      ],
      {
        lock: true,
        disableSelection: false,
        disableSave: true,
        disableUndo: true,
        shape: "note",
        text: tooltipParts.join(',\n'),
        zOrder: 'top',
        overrides: {
          markerColor: trade.side === Side.Buy ? settings.buyTradeColor : settings.sellTradeColor,
          backgroundColor: theme.themeColors.primaryColor,
          fontSize: 12,
          backgroundTransparency: 20,
          textColor: theme.themeColors.textMaxContrastColor
        }
      }
    );
  }

  private drawIconsShape(
    trade: Trade,
    chartApi: IChartWidgetApi,
    settings: TechChartTradesDisplaySettings,
    icons: { buy: number, sell: number }
  ): Promise<EntityId> {
    const tradeTime = Math.round(trade.date.getTime() / 1000);

    return chartApi.createShape(
      {
        time: tradeTime,
        price: trade.price
      },
      {
        lock: true,
        disableSelection: false,
        disableSave: true,
        disableUndo: true,
        shape: "icon",
        // Full list of icons https://www.tradingview.com/charting-library-docs/latest/ui_elements/drawings/Drawings-List#icons
        icon: trade.side === Side.Buy ? icons.buy : icons.sell,
        zOrder: 'top',
        overrides: {
          // https://www.tradingview.com/charting-library-docs/latest/api/modules/Charting_Library/#drawingoverrides
          color: trade.side === Side.Buy ? settings.buyTradeColor : settings.sellTradeColor,
          size: settings.markerSize
        }
      }
    );
  }

  private fillTradesHistoryCurrentRange(
    state: TradesState,
    context: ChartContext,
    portfolio: PortfolioKey,
    exchanges: MarketExchange[],
    translator: TranslatorFn
  ): void {
    const range = state.chart.getVisibleRange();
    const drawTrades = (): void => {
      state.getTradesForRange(range.from, range.to).forEach(trade => {
        this.drawTrade(state, trade, context, exchanges, translator);
      });
    };

    const oldestTrade = state.getOldestTrade();
    if (oldestTrade && range.from * 1000 >= oldestTrade.date.getTime()) {
      drawTrades();
      return;
    }

    const startTradeId = oldestTrade?.id ?? null;
    const historySub = this.tradesHistoryService.getTradesHistoryForSymbol(
      portfolio.exchange,
      portfolio.portfolio,
      context.settings.symbol,
      {from: startTradeId, limit: 50}
    ).pipe(take(1)).subscribe(historyTrades => {
      const trades = historyTrades?.filter(t => t.id !== startTradeId);
      if (!trades || trades.length === 0) {
        return;
      }

      trades.forEach(trade => state.addLoadedItem(trade));
      drawTrades();
      this.fillTradesHistoryCurrentRange(state, context, portfolio, exchanges, translator);
    });

    state.onDestroy(historySub);
  }
}

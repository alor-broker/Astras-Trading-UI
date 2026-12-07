import {
  BaseExtension,
  ChartContext
} from "./base.extension";
import {
  finalize,
  merge,
  Observable,
  Subscription,
  switchMap,
  take,
  tap
} from "rxjs";
import {
  inject,
  Injectable
} from "@angular/core";
import {
  debounceTime,
  defaultIfEmpty,
  map,
  startWith
} from "rxjs/operators";
import {
  IChartWidgetApi,
  IOrderLineAdapter
} from "@terminal-widgets-lib/assets/charting_library/charting_library";
import {DASHBOARD_CONTEXT_SERVICE} from '@terminal-core-lib/features/dashboard/services/dashboard-context-service.types';
import {PortfolioSubscriptionsService} from "@terminal-core-lib/features/portfolios/services/portfolio-subscriptions";
import {OrdersDialogService} from "@terminal-core-lib/features/orders/services/orders-dialog.service";
import {TranslatorService} from "@terminal-core-lib/features/translations/services/translator.service";
import {TranslatorFn} from '@terminal-core-lib/features/translations/services/translator-service.types';
import {
  LineMarkerPosition,
  TechChartWidgetSettings
} from '@terminal-widgets-lib/widgets/tech-chart/widget-settings.types';
import {
  Order,
  StopOrder
} from '@terminal-core-lib/features/portfolios/types/order.types';
import {OrderType} from '@terminal-core-lib/features/orders/types/orders.types';
import {ThemeColors} from '@terminal-core-lib/features/themes/themes.types';
import {Side} from '@terminal-core-lib/common/types/side.types';
import {
  EditOrderDialogParams,
  OrderFormType
} from '@terminal-core-lib/features/orders/services/orders-dialog-service.types';
import {Condition} from '@terminal-core-lib/common/types/condition.types';
import {ConditionHelper} from '@terminal-core-lib/common/utils/condition.helper';
import {StopMarketOrderEdit} from '@terminal-core-lib/features/orders/types/edit-order.types';
import {MathHelper} from '@terminal-core-lib/common/utils/math.helper';
import {ConfirmableOrderCommandsService} from '@terminal-core-lib/features/orders/services/confirmable-order-commands.service';
import {ChartDrawings} from './chart-drawings';

@Injectable()
export class OrdersDisplayExtension extends BaseExtension {
  private readonly currentDashboardService = inject(DASHBOARD_CONTEXT_SERVICE);

  private readonly portfolioSubscriptionsService = inject(PortfolioSubscriptionsService);

  private readonly orderCommandService = inject(ConfirmableOrderCommandsService);

  private readonly ordersDialogService = inject(OrdersDialogService);

  private readonly translatorService = inject(TranslatorService);

  private drawOrdersSub: Subscription | null = null;

  apply(context: ChartContext): void {
    this.destroyState();
    if (!(context.settings.showOrders ?? true)) {
      return;
    }

    const chartApi = this.getChartApi(context);
    const markerPosition = context.settings.ordersLineMarkerPosition ?? LineMarkerPosition.Right;
    this.drawOrdersSub = this.translatorService.getTranslator('tech-chart/tech-chart').pipe(
      switchMap(translator => merge(
        this.setupOrdersUpdate(chartApi, this.getLimitOrdersStream(context.settings), (order, line) => {
          this.fillOrderBaseParameters(order, line, context.theme.themeColors, markerPosition);
          this.fillLimitOrder(order, line, translator, context);
        }),
        this.setupOrdersUpdate(chartApi, this.getStopOrdersStream(context.settings), (order, line) => {
          this.fillOrderBaseParameters(order, line, context.theme.themeColors, markerPosition);
          this.fillStopOrder(order, line, translator, context);
        })
      ))
    ).subscribe();
  }

  destroyState(): void {
    this.drawOrdersSub?.unsubscribe();
  }

  private setupOrdersUpdate<T extends Order>(
    chartApi: IChartWidgetApi,
    data$: Observable<T[]>,
    fillOrderLine: (order: T, line: IOrderLineAdapter) => void
  ): Observable<T[]> {
    const lines = new ChartDrawings<IOrderLineAdapter>(line => line.remove());
    return data$.pipe(
      tap(orders => {
        const visible = orders.filter(order => order.status === 'working' || order.status === 'rejected');
        lines.retain(new Set(visible.map(order => order.id)));

        for (const order of visible) {
          if (!lines.hasLoaded(order.id)) {
            void lines.set(order.id, () => chartApi.createOrderLine(), line => fillOrderLine(order, line));
          }
        }
      }),
      finalize(() => lines.clear())
    );
  }

  private getLimitOrdersStream(instrumentKey: TechChartWidgetSettings): Observable<Order[]> {
    return this.currentDashboardService.selectedPortfolio$.pipe(
      switchMap(portfolio => this.portfolioSubscriptionsService.getOrdersSubscription(portfolio.portfolio, portfolio.exchange).pipe(
        debounceTime(100),
        map(orders => orders.allOrders.filter(o => o.type === OrderType.Limit
          && o.targetInstrument.symbol === instrumentKey.symbol && o.targetInstrument.exchange === instrumentKey.exchange)),
        startWith([])
      ))
    );
  }

  private getStopOrdersStream(instrumentKey: TechChartWidgetSettings): Observable<StopOrder[]> {
    return this.currentDashboardService.selectedPortfolio$.pipe(
      switchMap(portfolio => this.portfolioSubscriptionsService.getStopOrdersSubscription(portfolio.portfolio, portfolio.exchange).pipe(
        debounceTime(100),
        map(orders => orders.allOrders.filter(o => o.targetInstrument.symbol === instrumentKey.symbol && o.targetInstrument.exchange === instrumentKey.exchange)),
        startWith([])
      ))
    );
  }

  private fillOrderBaseParameters(
    order: Order,
    orderLineAdapter:
    IOrderLineAdapter,
    themeColors: ThemeColors,
    position: LineMarkerPosition
  ): void {
    orderLineAdapter
      .setQuantity((order.qtyBatch - (order.filledQtyBatch ?? 0)).toString())
      .setQuantityBackgroundColor(themeColors.componentBackground)
      .setQuantityTextColor(themeColors.chartPrimaryTextColor)
      .setQuantityBorderColor(themeColors.primaryColor)
      .setBodyBorderColor(themeColors.primaryColor)
      .setBodyBackgroundColor(themeColors.componentBackground)
      .setLineStyle(2)
      .setLineColor(themeColors.primaryColor)
      .setCancelButtonBackgroundColor(themeColors.componentBackground)
      .setCancelButtonBorderColor('transparent')
      .setCancelButtonIconColor(themeColors.primaryColor)
      .setBodyTextColor(order.side === Side.Buy ? themeColors.buyColor : themeColors.sellColor)
      .setLineLength(this.getMarkerLineLengthPercent(position), "percentage")
    ;
  }

  private fillLimitOrder(
    order: Order,
    orderLineAdapter: IOrderLineAdapter,
    translator: TranslatorFn,
    context: ChartContext
  ): void {
    const getEditCommand = (): EditOrderDialogParams => ({
      orderId: order.id,
      orderType: OrderFormType.Limit,
      instrumentKey: order.targetInstrument,
      portfolioKey: order.ownedPortfolio,
      initialValues: {}
    } as EditOrderDialogParams);

    orderLineAdapter.setText('L')
      .setTooltip(`${translator([order.side === Side.Buy ? 'buy' : 'sell'])} ${translator(['limit'])}`)
      .setPrice(order.price)
      .onCancel(() => this.orderCommandService.cancelOrders([{
          orderId: order.id,
          portfolio: order.ownedPortfolio.portfolio,
          exchange: order.targetInstrument.exchange,
          orderType: order.type
        }]).pipe(
          take(1)
        ).subscribe()
      )
      .onModify(() => this.ordersDialogService.openEditOrderDialog(getEditCommand()))
      .onMove(() => {
          if (context.settings.orders?.editWithoutConfirmation ?? false) {
            const newPrice = orderLineAdapter.getPrice();
            if (newPrice === order.price) {
              return;
            }

            this.editLimitOrderPrice(order, newPrice, () => orderLineAdapter.setPrice(order.price));
          } else {
            const params = {
              ...getEditCommand(),
              cancelCallback: (): IOrderLineAdapter => orderLineAdapter.setPrice(order.price)
            };

            params.initialValues = {
              ...params.initialValues,
              price: orderLineAdapter.getPrice(),
              hasPriceChanged: orderLineAdapter.getPrice() !== order.price
            };
            this.ordersDialogService.openEditOrderDialog(params);
          }
        }
      );
  }

  private fillStopOrder(
    order: StopOrder,
    orderLineAdapter: IOrderLineAdapter,
    translator: TranslatorFn,
    context: ChartContext
  ): void {
    const conditionType: Condition = ConditionHelper.getConditionTypeByString(order.conditionType)!;
    const orderText = 'S'
      + (order.type === OrderType.StopLimit ? 'L' : 'M')
      + ' '
      + (ConditionHelper.getConditionSign(conditionType) as string);

    const orderTooltip = translator([order.side === Side.Buy ? 'buy' : 'sell'])
      + ' '
      + translator([order.type === OrderType.StopLimit ? 'stopLimit' : 'stopMarket'])
      + ' ('
      + translator([(conditionType as Condition | null) ?? ''])
      + ')';

    const getEditCommand = (): EditOrderDialogParams => ({
      orderId: order.id,
      orderType: OrderFormType.Stop,
      instrumentKey: order.targetInstrument,
      portfolioKey: order.ownedPortfolio,
      initialValues: {}
    } as EditOrderDialogParams);

    orderLineAdapter
      .setText(orderText)
      .setTooltip(orderTooltip)
      .setPrice(order.triggerPrice)
      .onCancel(() => this.orderCommandService.cancelOrders([{
          orderId: order.id,
          portfolio: order.ownedPortfolio.portfolio,
          exchange: order.targetInstrument.exchange,
          orderType: order.type
        }]).pipe(
          take(1)
        ).subscribe()
      )
      .onModify(() => this.ordersDialogService.openEditOrderDialog(getEditCommand()))
      .onMove(() => {
          if (context.settings.orders?.editWithoutConfirmation ?? false) {
            const newPrice = orderLineAdapter.getPrice();
            if (newPrice === order.triggerPrice) {
              return;
            }

            this.editStopOrderPrice(order, newPrice, () => orderLineAdapter.setPrice(order.triggerPrice));
          } else {
            const params = {
              ...getEditCommand(),
              cancelCallback: (): IOrderLineAdapter => orderLineAdapter.setPrice(order.triggerPrice)
            };

            params.initialValues = {
              ...params.initialValues,
              price: orderLineAdapter.getPrice(),
              hasPriceChanged: orderLineAdapter.getPrice() !== order.price
            };
            this.ordersDialogService.openEditOrderDialog(params);
          }
        }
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

  private editLimitOrderPrice(order: Order, newPrice: number, cancelCallback: () => void): void {
    this.orderCommandService.submitLimitOrderEdit(
      {
        orderId: order.id,
        side: order.side,
        quantity: order.qtyBatch - (order.filledQtyBatch ?? 0),
        price: newPrice,
        instrument: order.targetInstrument,
        allowMargin: true
      },
      order.ownedPortfolio
    ).pipe(
      take(1),
      defaultIfEmpty(null)
    ).subscribe(result => {
      if (result === null) {
        cancelCallback();
      }
    });
  }

  private editStopOrderPrice(order: StopOrder, newPrice: number, cancelCallback: () => void): void {
    const editOrder: StopMarketOrderEdit = {
      orderId: order.id,
      side: order.side,
      quantity: order.qtyBatch - (order.filledQtyBatch ?? 0),
      condition: ConditionHelper.getConditionTypeByString(order.conditionType)!,
      triggerPrice: newPrice,
      instrument: order.targetInstrument,
      allowMargin: true
    };

    if (order.type === OrderType.StopMarket) {
      this.orderCommandService.submitStopMarketOrderEdit(
        editOrder,
        order.ownedPortfolio
      ).pipe(
        take(1),
        defaultIfEmpty(null)
      ).subscribe(result => {
        if (result === null) {
          cancelCallback();
        }
      });

      return;
    }

    if (order.type === OrderType.StopLimit) {
      this.orderCommandService.submitStopLimitOrderEdit({
          ...editOrder,
          price: MathHelper.round(
            order.price! - (order.triggerPrice - newPrice),
            Math.max(
              MathHelper.getPrecision(order.price),
              MathHelper.getPrecision(order.triggerPrice),
              MathHelper.getPrecision(newPrice)
            )
          )
        },
        order.ownedPortfolio
      ).pipe(
        take(1),
        defaultIfEmpty(null)
      ).subscribe(result => {
        if (result === null) {
          cancelCallback();
        }
      });
    }
  }
}

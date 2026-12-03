import {inject, Injectable} from '@angular/core';
import {combineLatest, defaultIfEmpty, map, Observable, startWith, Subscription, switchMap, take} from 'rxjs';
import {DASHBOARD_CONTEXT_SERVICE} from '@terminal-core-lib/features/dashboard/services/dashboard-context-service.types';
import {PortfolioSubscriptionsService} from '@terminal-core-lib/features/portfolios/services/portfolio-subscriptions';
import {OrdersDialogService} from '@terminal-core-lib/features/orders/services/orders-dialog.service';
import {TranslatorService} from '@terminal-core-lib/features/translations/services/translator.service';
import {TranslatorFn} from '@terminal-core-lib/features/translations/services/translator-service.types';
import {Order, StopOrder} from '@terminal-core-lib/features/portfolios/types/order.types';
import {OrderType} from '@terminal-core-lib/features/orders/types/orders.types';
import {OrderCommandResult} from '@terminal-core-lib/features/orders/types/new-order.types';
import {Side} from '@terminal-core-lib/common/types/side.types';
import {EditOrderDialogParams, OrderFormType} from '@terminal-core-lib/features/orders/services/orders-dialog-service.types';
import {ConditionHelper} from '@terminal-core-lib/common/utils/condition.helper';
import {MathHelper} from '@terminal-core-lib/common/utils/math.helper';
import {ConfirmableOrderCommandsService} from '@terminal-core-lib/features/orders/services/confirmable-order-commands.service';
import {BaseExtension, ChartContext} from './base.extension';
import {LineMarkerPosition} from '../widget-settings.types';
import {TradingLine} from './trading-lines-overlay';

@Injectable()
export class OrdersDisplayExtension extends BaseExtension {
  private readonly dashboard = inject(DASHBOARD_CONTEXT_SERVICE);
  private readonly portfolios = inject(PortfolioSubscriptionsService);
  private readonly commands = inject(ConfirmableOrderCommandsService);
  private readonly dialogs = inject(OrdersDialogService);
  private readonly translations = inject(TranslatorService);
  private subscription?: Subscription;

  apply(context: ChartContext): void {
    this.destroyState();
    if (!(context.settings.showOrders ?? true)) {
      return;
    }

    let displayed = new Set<string>();
    const orders$ = this.dashboard.selectedPortfolio$.pipe(
      switchMap(({portfolio, exchange}) => combineLatest({
        limits: this.portfolios.getOrdersSubscription(portfolio, exchange).pipe(
          map(data => data.allOrders.filter(order => order.type === OrderType.Limit)),
          startWith([])
        ),
        stops: this.portfolios.getStopOrdersSubscription(portfolio, exchange).pipe(
          map(data => data.allOrders),
          startWith([])
        )
      }).pipe(startWith({limits: [], stops: []})))
    );

    this.subscription = combineLatest({
      orders: orders$,
      translate: this.translations.getTranslator('tech-chart/tech-chart')
    }).subscribe(({orders, translate}) => {
      const current = new Set<string>();
      for (const order of [...orders.limits, ...orders.stops]) {
        if ((order.status !== 'working' && order.status !== 'rejected')
          || order.targetInstrument.symbol !== context.settings.symbol
          || order.targetInstrument.exchange !== context.settings.exchange) {
          continue;
        }
        const line = this.makeLine(context, translate, order);
        current.add(line.id);
        context.lines.setLine(line);
      }
      displayed.forEach(id => {
        if (!current.has(id)) {
          context.lines.removeLine(id);
        }
      });
      displayed = current;
    });
    this.subscription.add(() => displayed.forEach(id => context.lines.removeLine(id)));
  }

  destroyState(): void {
    this.subscription?.unsubscribe();
  }

  private makeLine(context: ChartContext, translate: TranslatorFn, order: Order | StopOrder): TradingLine {
    const stop = 'triggerPrice' in order ? order : undefined;
    const colors = context.theme.themeColors;
    const isBuy = order.side === Side.Buy;
    const condition = stop && ConditionHelper.getConditionTypeByString(stop.conditionType);
    const stopLimit = order.type === OrderType.StopLimit;
    const typeLabel = stop ? (stopLimit ? 'stopLimit' : 'stopMarket') : 'limit';
    const tooltip = [translate([isBuy ? 'buy' : 'sell']), translate([typeLabel])].join(' ')
      + (condition != null ? ' (' + translate([condition]) + ')' : '');
    const dialog: EditOrderDialogParams = {
      orderId: order.id,
      orderType: stop ? OrderFormType.Stop : OrderFormType.Limit,
      instrumentKey: order.targetInstrument,
      portfolioKey: order.ownedPortfolio,
      initialValues: {}
    };

    return {
      id: [order.ownedPortfolio.exchange, order.ownedPortfolio.portfolio, order.type, order.id].join('/'),
      price: stop?.triggerPrice ?? order.price,
      text: stop ? ((stopLimit ? 'SL' : 'SM') + (condition != null ? ' ' + (ConditionHelper.getConditionSign(condition) ?? '') : '')) : 'L',
      quantity: order.qtyBatch - (order.filledQtyBatch ?? 0),
      markerPosition: context.settings.ordersLineMarkerPosition ?? LineMarkerPosition.Right,
      lineColor: colors.primaryColor,
      background: colors.componentBackground,
      textColor: isBuy ? colors.buyColor : colors.sellColor,
      quantityBackground: colors.componentBackground,
      quantityBorder: colors.primaryColor,
      quantityColor: colors.chartPrimaryTextColor,
      order: {
        tooltip,
        editLabel: translate(['editOrder']),
        cancelLabel: translate(['cancelOrder']),
        edit: () => this.dialogs.openEditOrderDialog(dialog),
        cancel: () => this.commands.cancelOrders([{
          orderId: order.id,
          portfolio: order.ownedPortfolio.portfolio,
          exchange: order.targetInstrument.exchange,
          orderType: order.type
        }]).pipe(take(1)).subscribe(),
        move: (price, restore) => this.moveOrder(order, dialog, context.settings.orders?.editWithoutConfirmation ?? false, price, restore)
      }
    };
  }

  private moveOrder(
    order: Order | StopOrder,
    dialog: EditOrderDialogParams,
    withoutConfirmation: boolean,
    price: number,
    restore: () => void
  ): void {
    const stop = 'triggerPrice' in order ? order : undefined;
    const stopLimit = order.type === OrderType.StopLimit;
    const values: EditOrderDialogParams['initialValues'] = {hasPriceChanged: true};
    if (stop) {
      values.triggerPrice = price;
      if (stopLimit) {
        values.price = MathHelper.round(order.price + (price - stop.triggerPrice), Math.max(
          MathHelper.getPrecision(order.price), MathHelper.getPrecision(stop.triggerPrice), MathHelper.getPrecision(price)
        ));
      }
    } else {
      values.price = price;
    }

    if (!withoutConfirmation) {
      this.dialogs.openEditOrderDialog({...dialog, initialValues: values, cancelCallback: restore, onSubmitFailed: restore});
      return;
    }

    const edit = {
      orderId: order.id,
      side: order.side,
      quantity: order.qtyBatch - (order.filledQtyBatch ?? 0),
      instrument: order.targetInstrument,
      allowMargin: true
    };
    let result$: Observable<OrderCommandResult>;
    if (!stop) {
      result$ = this.commands.submitLimitOrderEdit({...edit, price}, order.ownedPortfolio);
    } else {
      const condition = ConditionHelper.getConditionTypeByString(stop.conditionType);
      if (condition == null) {
        restore();
        return;
      }
      const stopEdit = {...edit, triggerPrice: price, condition};
      result$ = stopLimit
        ? this.commands.submitStopLimitOrderEdit({...stopEdit, price: values.price!}, order.ownedPortfolio)
        : this.commands.submitStopMarketOrderEdit(stopEdit, order.ownedPortfolio);
    }
    result$.pipe(take(1), defaultIfEmpty(null)).subscribe({
      next: result => {
        if (result?.isSuccess !== true) {
          restore();
        }
      },
      error: restore
    });
  }
}

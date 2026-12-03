import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  output,
  ViewEncapsulation
} from '@angular/core';
import {
  combineLatest,
  map,
  startWith,
  switchMap
} from 'rxjs';
import {TranslocoDirective} from '@jsverse/transloco';
import {NzTooltipDirective} from 'ng-zorro-antd/tooltip';
import {
  NzDescriptionsComponent,
  NzDescriptionsItemComponent
} from 'ng-zorro-antd/descriptions';
import {
  AsyncPipe,
  DecimalPipe
} from '@angular/common';
import {toObservable} from '@angular/core/rxjs-interop';
import {InstrumentIcon} from '@terminal-core-lib/common/components/instrument-icon/instrument-icon';
import {InstrumentKey} from '@terminal-core-lib/common/types/instrument.types';
import {PortfolioKey} from '@terminal-core-lib/common/types/portfolio.types';
import {QuotesService} from '@terminal-core-lib/features/instruments/services/quotes.service';
import {PortfolioSubscriptionsService} from '@terminal-core-lib/features/portfolios/services/portfolio-subscriptions';

@Component({
  selector: 'ats-instrument-info',
  templateUrl: './instrument-info.html',
  styleUrls: ['./instrument-info.less'],
  imports: [
    TranslocoDirective,
    NzTooltipDirective,
    NzDescriptionsComponent,
    NzDescriptionsItemComponent,
    AsyncPipe,
    DecimalPipe,
    InstrumentIcon
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None
})
export class InstrumentInfo {
  readonly priceSelected = output<number>();

  readonly qtySelected = output<number>();

  readonly instrumentKey = input.required<InstrumentKey>();

  readonly currentPortfolio = input.required<PortfolioKey>();

  private readonly quoteService = inject(QuotesService);

  private readonly portfolioSubscriptionsService = inject(PortfolioSubscriptionsService);

  private readonly instrumentKey$ = toObservable(this.instrumentKey);

  protected readonly quote$ = this.instrumentKey$.pipe(
    switchMap(instrument => this.quoteService.getQuotesSubscription(
      instrument.symbol,
      instrument.exchange,
      instrument.instrumentGroup
    ).pipe(startWith(null)))
  );

  protected readonly position$ = combineLatest([
    this.instrumentKey$,
    toObservable(this.currentPortfolio)
  ]).pipe(
    switchMap(([instrument, portfolio]) =>
      this.portfolioSubscriptionsService.getInstrumentPositionSubscription(portfolio, instrument)
    ),
    map(position => {
      if (position == null) {
        return null;
      }

      return {
        abs: Math.abs(position.qtyTFutureBatch),
        quantity: position.qtyTFutureBatch
      };
    })
  );
}

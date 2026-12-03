import {
  ComponentFixture,
  TestBed
} from '@angular/core/testing';
import {TranslocoTestingModule} from '@jsverse/transloco';
import {
  NEVER,
  of
} from 'rxjs';
import {ICONS_STORAGE_URL_PROVIDER} from '@terminal-core-lib/config/api-url-providers';
import {
  PortfolioSubscriptionsServiceMockFactory,
  PortfolioSubscriptionsServiceMockResult
} from '@testing-lib/angular/portfolio-subscriptions-service.mock';
import {
  QuotesServiceMockFactory,
  QuotesServiceMockResult
} from '@testing-lib/angular/quotes-service.mock';
import {InstrumentFixtures} from '@testing-lib/fixtures/instrument';
import {PortfolioFixtures} from '@testing-lib/fixtures/portfolio';
import {PositionFixtures} from '@testing-lib/fixtures/position';
import {InstrumentInfo} from './instrument-info';

describe('InstrumentInfo', () => {
  let fixture: ComponentFixture<InstrumentInfo>;
  let element: HTMLElement;
  let quotes: QuotesServiceMockResult;
  let positions: PortfolioSubscriptionsServiceMockResult;

  beforeEach(() => {
    quotes = QuotesServiceMockFactory.create();
    positions = PortfolioSubscriptionsServiceMockFactory.create();

    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: {en: {}, 'order-commands/instrument-info/en': {}},
          translocoConfig: {defaultLang: 'en', availableLangs: ['en']}
        })
      ],
      providers: [
        quotes.provider,
        positions.provider,
        {provide: ICONS_STORAGE_URL_PROVIDER, useValue: {iconsStorageUrl: '/icons'}}
      ]
    });

    fixture = TestBed.createComponent(InstrumentInfo);
    element = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('instrumentKey', InstrumentFixtures.createInstrumentKey({symbol: 'SBER'}));
    fixture.componentRef.setInput('currentPortfolio', PortfolioFixtures.createPortfolioKey());
  });

  it('should show the instrument and position while waiting for the first quote', async () => {
    quotes.service.getQuotesSubscription.mockReturnValue(NEVER);
    positions.service.getInstrumentPositionSubscription.mockReturnValue(
      of(PositionFixtures.createPosition({qtyTFutureBatch: -3}))
    );

    fixture.detectChanges();
    await fixture.whenStable();

    expect(element.querySelector('.ticker')?.textContent).toBe('SBER');
    expect(element.querySelector('.badge')?.textContent?.trim()).toBe('3');
    expect(element.querySelector('.price')?.textContent?.trim()).toBe('-');
    expect(element.querySelector('.dynamic button')).toBeNull();
  });

  it('should clear the previous prices when switching to an instrument without quotes', async () => {
    quotes.service.getQuotesSubscription
      .mockReturnValueOnce(of({last_price: 100, ask: 101, bid: 99}))
      .mockReturnValue(NEVER);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(element.querySelector('.price')?.textContent?.trim()).toBe('100');
    expect(element.querySelectorAll('.dynamic button')).toHaveLength(2);

    fixture.componentRef.setInput('instrumentKey', InstrumentFixtures.createInstrumentKey({symbol: 'GAZP'}));
    fixture.detectChanges();
    await fixture.whenStable();

    expect(element.querySelector('.ticker')?.textContent).toBe('GAZP');
    expect(element.querySelector('.price')?.textContent?.trim()).toBe('-');
    expect(element.querySelector('.dynamic button')).toBeNull();
  });
});

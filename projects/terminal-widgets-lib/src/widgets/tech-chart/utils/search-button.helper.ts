import {
  filter,
  Observable,
  Subscription
} from "rxjs";
import {SyntheticInstrumentsHelper} from "./synthetic-instruments.helper";
import {IChartingLibraryWidget} from '@terminal-widgets-lib/assets/charting_library';
import {InstrumentSearchService} from '@terminal-widgets-lib/widgets/tech-chart/services/instrument-search.service';
import {Instrument} from '@terminal-core-lib/common/types/instrument.types';
import {ThemeType} from '@terminal-core-lib/features/themes/themes.types';

export class SearchButtonHelper {
  static create(
    chartWidget: IChartingLibraryWidget,
    instrumentSearchService: InstrumentSearchService,
    activeInstrument$: Observable<Instrument>,
    themeType: ThemeType
  ): Subscription {
    const searchBtn = chartWidget.createButton({
      align: 'left',
      useTradingViewStyle: false
    });

    searchBtn.style.maxWidth = '100px';
    searchBtn.style.padding = '8px 8px 9px 8px';
    searchBtn.style.borderRadius = '4px';
    searchBtn.style.fontWeight = '600';
    searchBtn.style.overflow = 'hidden';
    searchBtn.style.textOverflow = 'ellipsis';
    searchBtn.style.cursor = 'pointer';

    searchBtn.addEventListener('click', () => {
      instrumentSearchService.openModal({value: chartWidget.activeChart().symbol() ?? null});
    });

    searchBtn.addEventListener('mouseenter', () => {
      searchBtn.style.backgroundColor = themeType === ThemeType.dark ? '#2a2e39' : '#f0f3fa';
    });

    searchBtn.addEventListener('mouseleave', () => {
      searchBtn.style.backgroundColor = 'transparent';
    });

    const searchBtnParentEl = searchBtn.parentElement!.parentElement!;
    searchBtnParentEl.nextElementSibling!.remove();
    searchBtnParentEl.parentElement!.prepend(searchBtnParentEl);

    const subscriptions = new Subscription();
    subscriptions.add(instrumentSearchService.modalData$.pipe(
      filter(symbol => symbol != null)
    ).subscribe(symbol => {
      void chartWidget.activeChart().setSymbol(symbol).catch(error => console.error(error));
    }));

    subscriptions.add(activeInstrument$.subscribe(instrument => {
      const instrumentStr = SyntheticInstrumentsHelper.isSyntheticInstrument(instrument.symbol)
        ? instrument.symbol
        : instrument.shortName;

      searchBtn.innerText = instrumentStr;
      searchBtn.setAttribute('data-tooltip', instrumentStr);
    }));

    return subscriptions;
  }
}

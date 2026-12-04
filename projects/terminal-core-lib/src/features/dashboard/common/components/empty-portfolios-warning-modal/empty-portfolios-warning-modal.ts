import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
  ViewEncapsulation
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {
  filter,
  take
} from 'rxjs';
import {EXTERNAL_LINKS_CONFIG} from '../../../../external-links/external-links.types';
import {HelpService} from '../../../../help-docs/services/help.service';
import {PortfoliosStoreFacade} from '../../../../portfolios/store/portfolios-store-facade';
import {
  NzModalComponent,
  NzModalContentDirective,
  NzModalFooterDirective,
  NzModalTitleDirective
} from 'ng-zorro-antd/modal';
import {TranslocoDirective} from '@jsverse/transloco';
import {NzTypographyComponent} from 'ng-zorro-antd/typography';
import {ExternalLink} from '../../../../external-links/components/external-link/external-link';
import {AsyncPipe} from '@angular/common';
import {NzButtonComponent} from 'ng-zorro-antd/button';

@Component({
  selector: 'ats-empty-portfolios-warning-modal',
  imports: [
    NzModalComponent,
    NzModalTitleDirective,
    NzModalContentDirective,
    NzModalFooterDirective,
    TranslocoDirective,
    NzTypographyComponent,
    ExternalLink,
    AsyncPipe,
    NzButtonComponent
  ],
  templateUrl: './empty-portfolios-warning-modal.html',
  styleUrl: './empty-portfolios-warning-modal.less',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None
})
export class EmptyPortfoliosWarningModal {
  protected readonly isVisible = signal(false);

  protected readonly helpLink$ = inject(HelpService).getSectionHelp('main');

  private readonly externalLinksConfig = inject(EXTERNAL_LINKS_CONFIG);

  protected readonly supportLink = this.externalLinksConfig.support;

  protected readonly videoTutorialLink = this.externalLinksConfig.videoTutorial;

  constructor() {
    inject(PortfoliosStoreFacade).portfolios$.pipe(
      filter(portfolios => portfolios.length === 0),
      take(1),
      takeUntilDestroyed()
    ).subscribe(() => this.isVisible.set(true));
  }
}

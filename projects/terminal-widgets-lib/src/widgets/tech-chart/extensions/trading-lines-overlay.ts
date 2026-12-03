import {IChartingLibraryWidget, IChartWidgetApi, IPriceScaleApi} from '@terminal-widgets-lib/assets/charting_library';
import {MathHelper} from '@terminal-core-lib/common/utils/math.helper';
import {Subscription} from 'rxjs';
import {LineMarkerPosition} from '../widget-settings.types';

export interface TradingLine {
  id: string;
  price: number;
  text: string;
  quantity: number;
  markerPosition: LineMarkerPosition;
  lineColor: string;
  background: string;
  textColor: string;
  quantityBackground: string;
  quantityBorder: string;
  quantityColor: string;
  order?: {
    tooltip: string;
    editLabel: string;
    cancelLabel: string;
    edit(): void;
    cancel(): void;
    move(price: number, restore: () => void): void;
  };
}

const markerOffsets = {
  [LineMarkerPosition.Left]: '90%',
  [LineMarkerPosition.Middle]: '40%',
  [LineMarkerPosition.Right]: '10%'
};

class TradingLineView {
  readonly row: HTMLDivElement;
  readonly axisLabel: HTMLSpanElement;
  private readonly body: HTMLSpanElement;
  private readonly quantity: HTMLElement;
  private readonly cancel?: HTMLButtonElement;
  private previewPrice?: number;
  private drag?: {pointerId: number, startY: number, offsetY: number};
  private lastCoordinate?: number;
  private lastPrice?: number;

  constructor(
    doc: Document,
    private line: TradingLine,
    private readonly scale: () => IPriceScaleApi | null,
    private readonly minStep: number,
    private readonly requestRender: () => void
  ) {
    this.row = doc.createElement('div');
    this.row.className = 'ats-trading-line';
    const badge = doc.createElement('div');
    badge.className = 'badge';
    this.body = doc.createElement('span');
    this.quantity = doc.createElement(line.order ? 'button' : 'span');
    this.quantity.className = 'quantity';
    badge.append(this.body, this.quantity);
    this.row.append(badge);
    this.axisLabel = doc.createElement('span');

    if (line.order) {
      this.row.classList.add('order');
      this.body.className = 'drag-handle';
      this.body.onpointerdown = (event: PointerEvent): void => this.startDrag(event);
      this.body.onpointermove = (event: PointerEvent): void => this.updateDrag(event);
      this.body.onpointerup = (event: PointerEvent): void => this.finishDrag(event);
      this.body.onpointercancel = this.body.onlostpointercapture = (): void => this.abortDrag();
      this.cancel = doc.createElement('button');
      this.cancel.className = 'cancel';
      this.cancel.textContent = '×';
      badge.append(this.cancel);
      this.quantity.onclick = (): void => this.line.order?.edit();
      this.cancel.onclick = (): void => this.line.order?.cancel();
      for (const name of ['pointerdown', 'mousedown', 'touchstart', 'dblclick', 'click']) {
        badge.addEventListener(name, event => event.stopPropagation());
      }
    }

    this.update(line);
  }

  update(line: TradingLine): void {
    if (this.line.price !== line.price) {
      this.abortDrag();
      this.previewPrice = undefined;
    }
    this.line = line;
    this.body.textContent = line.text;
    this.quantity.textContent = !line.order && line.quantity > 0 ? `+${line.quantity}` : String(line.quantity);
    this.body.title = line.order?.tooltip ?? '';
    this.body.style.color = line.textColor;
    this.quantity.style.color = line.quantityColor;
    this.quantity.style.backgroundColor = line.quantityBackground;
    this.quantity.style.borderColor = line.quantityBorder;
    this.row.style.color = line.lineColor;
    this.axisLabel.style.backgroundColor = line.lineColor;
    this.row.style.setProperty('--ats-line-background', line.background);
    this.row.style.setProperty('--ats-line-color', line.lineColor);
    this.row.style.setProperty('--ats-marker-offset', markerOffsets[line.markerPosition]);
    if (line.order && this.cancel) {
      this.quantity.title = line.order.editLabel;
      this.quantity.setAttribute('aria-label', `${line.order.editLabel}, ${line.quantity}`);
      this.cancel.title = line.order.cancelLabel;
      this.cancel.setAttribute('aria-label', line.order.cancelLabel);
    }
  }

  render(scale: IPriceScaleApi | null, height: number, chart: IChartWidgetApi): void {
    const price = this.previewPrice ?? this.line.price;
    const y = scale?.priceToCoordinate(price);
    const hidden = y == null || !Number.isFinite(y) || y < 0 || y > height;
    if (this.row.hidden !== hidden) {
      this.row.hidden = this.axisLabel.hidden = hidden;
    }
    if (y == null || hidden) {
      this.abortDrag();
      return;
    }
    const coordinate = Math.round(y);
    if (this.lastCoordinate !== coordinate) {
      this.row.style.top = this.axisLabel.style.top = `${coordinate}px`;
      this.lastCoordinate = coordinate;
    }
    if (this.lastPrice !== price) {
      this.axisLabel.textContent = chart.priceFormatter().format(price);
      this.lastPrice = price;
    }
  }

  remove(): void {
    this.abortDrag();
    this.row.remove();
    this.axisLabel.remove();
  }

  private startDrag(event: PointerEvent): void {
    if (event.button !== 0 || !event.isPrimary || this.drag || !(this.minStep > 0)) {
      return;
    }
    event.preventDefault();
    this.drag = {
      pointerId: event.pointerId,
      startY: event.clientY,
      offsetY: event.clientY - this.row.getBoundingClientRect().top
    };
    this.body.setPointerCapture(event.pointerId);
  }

  private updateDrag(event: PointerEvent): void {
    if (this.drag?.pointerId !== event.pointerId) {
      return;
    }
    const bounds = this.row.parentElement!.getBoundingClientRect();
    const y = event.clientY - bounds.top - this.drag.offsetY;
    const price = this.scale()?.coordinateToPrice(y);
    this.previewPrice = y >= 0 && y <= bounds.height && price != null && Number.isFinite(price)
      ? MathHelper.roundByMinStepMultiplicity(price, this.minStep)
      : undefined;
    this.requestRender();
  }

  private finishDrag(event: PointerEvent): void {
    if (this.drag?.pointerId !== event.pointerId) {
      return;
    }
    const moved = this.drag.startY !== event.clientY;
    this.updateDrag(event);
    const price = this.previewPrice;
    this.abortDrag();
    if (moved && price != null && price !== this.line.price) {
      this.previewPrice = price;
      this.line.order?.move(price, () => {
        if (this.previewPrice === price) {
          this.previewPrice = undefined;
          this.requestRender();
        }
      });
    }
  }

  private abortDrag(): void {
    if (!this.drag) {
      return;
    }
    const {pointerId} = this.drag;
    this.drag = undefined;
    this.previewPrice = undefined;
    this.requestRender();
    if (this.body.hasPointerCapture(pointerId)) {
      this.body.releasePointerCapture(pointerId);
    }
  }
}

/** The two hosts follow the main series pane and its price axis inside the 33.1 chart iframe. */
export class TradingLinesOverlay {
  private readonly rows = new Map<string, TradingLineView>();
  private readonly paneLayer: HTMLDivElement;
  private readonly axisLayer: HTMLDivElement;
  private readonly paneElements: HTMLCollectionOf<Element>;
  private readonly iframe: HTMLIFrameElement;
  private readonly frameWindow: Window;
  private readonly chart: IChartWidgetApi;
  private subscriptions?: Subscription;
  private inViewport = false;
  private animateUntil = 0;
  private reconcileTimer?: number;
  private frame?: number;
  private scale: IPriceScaleApi | null = null;

  constructor(
    private readonly container: HTMLElement,
    private readonly widget: IChartingLibraryWidget,
    private readonly minStep: number
  ) {
    this.iframe = container.querySelector('iframe')!;
    const doc = this.iframe.contentDocument!;
    this.chart = widget.activeChart();
    this.frameWindow = doc.defaultView!;
    this.paneElements = doc.getElementsByClassName('chart-gui-wrapper');
    this.paneLayer = doc.createElement('div');
    this.paneLayer.className = 'ats-trading-lines';
    this.axisLayer = doc.createElement('div');
    this.axisLayer.className = 'ats-trading-prices';
  }

  setLine(line: TradingLine): void {
    const existing = this.rows.get(line.id);
    if (existing) {
      existing.update(line);
    } else {
      const view = new TradingLineView(this.paneLayer.ownerDocument, line, () => this.scale, this.minStep, this.requestRender);
      this.rows.set(line.id, view);
      this.paneLayer.append(view.row);
      this.axisLayer.append(view.axisLabel);
      if (this.rows.size === 1) {
        this.watchChart();
      }
    }
    this.requestRender();
  }

  removeLine(id: string): void {
    this.rows.get(id)?.remove();
    this.rows.delete(id);
    if (!this.rows.size) {
      this.destroy();
    }
  }

  destroy(): void {
    this.subscriptions?.unsubscribe();
    this.inViewport = false;
    this.animateUntil = 0;
    this.frameWindow.clearTimeout(this.reconcileTimer);
    if (this.frame != null) {
      this.frameWindow.cancelAnimationFrame(this.frame);
      this.frame = undefined;
    }
    this.rows.forEach(view => view.remove());
    this.rows.clear();
    this.scale = null;
    this.paneLayer.remove();
    this.axisLayer.remove();
  }

  private watchChart(): void {
    const subscriptions = new Subscription();
    this.subscriptions = subscriptions;
    const timeScale = this.chart.getTimeScale();
    const chartEvents = [
      this.chart.onVisibleRangeChanged(),
      this.chart.onDataLoaded(),
      timeScale.barSpacingChanged(),
      timeScale.rightOffsetChanged()
    ];
    for (const event of chartEvents) {
      event.subscribe(null, this.requestRender);
      subscriptions.add(() => event.unsubscribe(null, this.requestRender));
    }
    for (const event of ['onTick', 'reset_scales', 'panes_height_changed', 'panes_order_changed', 'series_event'] as const) {
      this.widget.subscribe(event, this.requestRender);
      subscriptions.add(() => {
        // Angular can detach the iframe before ngOnDestroy runs.
        if (this.iframe.contentWindow === this.frameWindow) {
          this.widget.unsubscribe(event, this.requestRender);
        }
      });
    }

    const observer = new IntersectionObserver(entries => {
      if (!subscriptions.closed) {
        this.inViewport = entries[entries.length - 1].isIntersecting;
        this.requestRender();
      }
    });
    observer.observe(this.container);
    subscriptions.add(() => observer.disconnect());

    const controller = new AbortController();
    const options = {capture: true, passive: true, signal: controller.signal};
    const win = this.frameWindow;
    win.document.addEventListener('visibilitychange', this.requestRender, options);
    win.addEventListener('resize', this.requestRender, options);
    win.addEventListener('wheel', this.animateGesture, options);
    win.addEventListener('pointermove', event => {
      if (event.buttons !== 0) {
        this.animateGesture();
      }
    }, options);
    win.addEventListener('pointerup', this.requestRender, options);
    subscriptions.add(() => controller.abort());
  }

  private readonly animateGesture = (): void => {
    // Keep following the scale briefly after the last input, including wheel zoom.
    this.animateUntil = this.frameWindow.performance.now() + 150;
    this.requestRender();
  };

  private readonly requestRender = (): void => {
    if (this.inViewport && !this.frameWindow.document.hidden) {
      this.frame ??= this.frameWindow.requestAnimationFrame(this.render);
    }
  };

  private readonly render = (now: number): void => {
    this.frame = undefined;
    this.frameWindow.clearTimeout(this.reconcileTimer);
    if (!this.inViewport || this.frameWindow.document.hidden) {
      return;
    }
    const pane = this.chart.getPanes().find(item => item.hasMainSeries());
    const host = pane && this.paneElements.item(pane.paneIndex());
    this.scale = pane?.getMainSourcePriceScale() ?? null;
    if (host != null && pane != null && this.scale != null) {
      if (this.paneLayer.parentElement !== host) {
        host.append(this.paneLayer);
      }
      const cell = host.parentElement!;
      const rightIndex = pane.getRightPriceScales().indexOf(this.scale);
      const side = rightIndex >= 0 ? cell.nextElementSibling : cell.previousElementSibling;
      const index = rightIndex >= 0 ? rightIndex : pane.getLeftPriceScales().indexOf(this.scale);
      const axis = side?.getElementsByClassName('price-axis').item(index);
      this.axisLayer.classList.toggle('left', rightIndex < 0);
      if (axis && this.axisLayer.parentElement !== axis) {
        axis.append(this.axisLayer);
      } else if (!axis) {
        this.axisLayer.remove();
      }
    }
    const height = host != null && pane != null && !pane.isCollapsed() ? pane.getHeight() : 0;
    this.rows.forEach(view => view.render(height > 0 ? this.scale : null, height, this.chart));
    if (now < this.animateUntil) {
      this.requestRender();
    } else {
      // Advanced Charts 33.1 exposes no event for every change of the vertical price range.
      this.reconcileTimer = this.frameWindow.setTimeout(this.requestRender, 500);
    }
  };
}

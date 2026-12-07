import {ChartDrawings} from './chart-drawings';

describe('ChartDrawings', () => {
  it('should create one pending line and apply only the latest update', async () => {
    const drawings = new ChartDrawings<string>(vi.fn());
    const create = vi.fn(() => Promise.resolve('line'));
    const first = vi.fn();
    const latest = vi.fn();

    await Promise.all([
      drawings.set('position', create, first),
      drawings.set('position', create, latest)
    ]);

    expect(create).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledWith('line');
  });

  it('should update an existing position without creating another line', async () => {
    const drawings = new ChartDrawings<string>(vi.fn());
    const create = vi.fn(() => Promise.resolve('line'));
    const update = vi.fn();
    await drawings.set('position', create);

    await drawings.set('position', create, update);

    expect(create).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith('line');
  });

  it('should discard a cancelled order even if its line arrives after a replacement with the same id', async () => {
    const remove = vi.fn();
    const drawings = new ChartDrawings<string>(remove);
    const configureCancelled = vi.fn();
    let resolveCancelled!: (line: string) => void;
    const pending = new Promise<string>(resolve => {
      resolveCancelled = resolve;
    });
    const cancelled = drawings.set('order', () => pending, configureCancelled);

    drawings.retain(new Set());
    await drawings.set('order', () => Promise.resolve('replacement'));
    resolveCancelled('cancelled');
    await cancelled;

    expect(configureCancelled).not.toHaveBeenCalled();
    expect(remove.mock.calls).toEqual([['cancelled']]);
    expect(drawings.hasLoaded('order')).toBe(true);
  });

  it('should remove both loaded and pending trade markers when clearing the chart', async () => {
    const remove = vi.fn();
    const drawings = new ChartDrawings<string>(remove);
    await drawings.set('first', () => Promise.resolve('loaded'));
    const pending = drawings.set('second', () => Promise.resolve('late'));

    drawings.clear();
    await pending;

    expect(remove.mock.calls).toEqual([['loaded'], ['late']]);
    expect(drawings.hasLoaded('second')).toBe(false);
  });

  it('should allow retrying after creation fails', async () => {
    const drawings = new ChartDrawings<string>(vi.fn());
    const error = new Error('Chart data unavailable');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await drawings.set('order', () => Promise.reject(error));
      await drawings.set('order', () => Promise.resolve('line'));

      expect(log).toHaveBeenCalledWith(error);
      expect(drawings.hasLoaded('order')).toBe(true);
    } finally {
      log.mockRestore();
    }
  });
});

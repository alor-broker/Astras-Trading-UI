interface Drawing<T> {
  item?: T;
  update?: (item: T) => void;
}

export class ChartDrawings<T> {
  private readonly drawings = new Map<string, Drawing<T>>();

  constructor(private readonly removeItem: (item: T) => void) {
  }

  hasLoaded(id: string): boolean {
    return this.drawings.get(id)?.item !== undefined;
  }

  async set(id: string, create: () => Promise<T>, update?: (item: T) => void): Promise<void> {
    const existing = this.drawings.get(id);
    const drawing: Drawing<T> = existing ?? {};
    drawing.update = update;

    try {
      if (!existing) {
        this.drawings.set(id, drawing);
        const item = await create();

        // The same id can be requested again while the original drawing is loading.
        if (this.drawings.get(id) !== drawing) {
          this.remove(item);
          return;
        }

        drawing.item = item;
      }

      if (drawing.item !== undefined) {
        drawing.update?.(drawing.item);
        drawing.update = undefined;
      }
    } catch (error) {
      if (this.drawings.get(id) === drawing) {
        this.deleteDrawing(id, drawing);
        console.error(error);
      }
    }
  }

  retain(ids: ReadonlySet<string>): void {
    for (const [id, drawing] of this.drawings) {
      if (!ids.has(id)) {
        this.deleteDrawing(id, drawing);
      }
    }
  }

  clear(): void {
    this.retain(new Set());
  }

  private deleteDrawing(id: string, drawing: Drawing<T>): void {
    this.drawings.delete(id);
    if (drawing.item !== undefined) {
      this.remove(drawing.item);
    }
  }

  private remove(item: T): void {
    try {
      this.removeItem(item);
    } catch {
      // The chart may already have been disposed.
    }
  }
}

export type CapturedCheckpoint = { blob: Blob; tick: number };

export type WorldCheckpoint = CapturedCheckpoint & { id: number; parent: number | null };

export const CHECKPOINT_BYTES = 512 * 1024 * 1024;
export const CHECKPOINT_COUNT = 32;

export class WorldCheckpointHistory {
  private nodes: WorldCheckpoint[] = [];
  private cursor: number | null = null;
  private nextId = 1;
  private preferred = new Map<number, number>();
  private used = 0;

  constructor(private readonly byteLimit = CHECKPOINT_BYTES, private readonly countLimit = CHECKPOINT_COUNT) {}

  get entries(): readonly WorldCheckpoint[] { return this.nodes; }
  get current(): WorldCheckpoint | undefined { return this.get(this.cursor); }
  get bytes(): number { return this.used; }
  get undoTarget(): WorldCheckpoint | undefined { return this.get(this.current?.parent ?? null); }
  get redoTarget(): WorldCheckpoint | undefined {
    return this.cursor === null ? undefined : this.get(this.preferred.get(this.cursor) ?? null);
  }

  get(id: number | null): WorldCheckpoint | undefined {
    return this.nodes.find(node => node.id === id);
  }

  add(capture: CapturedCheckpoint): WorldCheckpoint {
    if (this.nodes.length >= this.countLimit || this.used + capture.blob.size > this.byteLimit) {
      throw new Error("Checkpoint history is full. Export needed checkpoints or clear history before capturing another.");
    }
    if (!Number.isSafeInteger(capture.tick) || capture.tick < 0 || capture.blob.size <= 0) throw new Error("Invalid checkpoint");
    const node = { ...capture, id: this.nextId++, parent: this.cursor };
    this.nodes = [...this.nodes, node];
    this.used += node.blob.size;
    this.select(node.id);
    return node;
  }

  select(id: number): void {
    const node = this.get(id);
    if (!node) throw new Error("Checkpoint no longer exists");
    if (node.parent !== null) this.preferred.set(node.parent, id);
    this.cursor = id;
  }

  detach(): void { this.cursor = null; }

  clear(): void {
    this.nodes = [];
    this.cursor = null;
    this.preferred.clear();
    this.used = 0;
  }
}

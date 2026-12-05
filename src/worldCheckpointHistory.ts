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

  requireCapacity(captures: readonly CapturedCheckpoint[]): void {
    if (this.nodes.length + captures.length > this.countLimit || this.used + captures.reduce((sum,capture) => sum + capture.blob.size,0) > this.byteLimit) {
      throw new Error("Checkpoint history is full. Export needed checkpoints or clear history before capturing another.");
    }
    if (captures.some(capture => !Number.isSafeInteger(capture.tick) || capture.tick < 0 || capture.blob.size <= 0)) throw new Error("Invalid checkpoint");
  }

  addPair(before: CapturedCheckpoint, after: CapturedCheckpoint): WorldCheckpoint {
    this.requireCapacity([before,after]);
    this.add(before);
    return this.add(after);
  }

  add(capture: CapturedCheckpoint): WorldCheckpoint {
    this.requireCapacity([capture]);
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

  encodeArchive(): Blob {
    const header = new TextEncoder().encode(JSON.stringify({
      magic: "LIFESIM-CHECKPOINTS", version: 1, cursor: this.cursor, nextId: this.nextId,
      preferred: [...this.preferred],
      nodes: this.nodes.map(({ id, parent, tick, blob }) => ({ id, parent, tick, bytes: blob.size }))
    }));
    const prefix = new ArrayBuffer(4);
    new DataView(prefix).setUint32(0, header.length, true);
    return new Blob([prefix, header, ...this.nodes.map(node => node.blob)], { type: "application/octet-stream" });
  }

  static async decodeArchive(blob: Blob, validate: (blob: Blob, tick: number) => Promise<void>, byteLimit = CHECKPOINT_BYTES, countLimit = CHECKPOINT_COUNT): Promise<WorldCheckpointHistory> {
    const headerLimit = 65536;
    if (blob.size < 4 || blob.size > byteLimit + headerLimit + 4) throw new Error("Checkpoint archive exceeds storage limits");
    const length = new DataView(await blob.slice(0,4).arrayBuffer()).getUint32(0,true);
    if (!length || length > headerLimit || length + 4 > blob.size) throw new Error("Invalid checkpoint archive header");
    const meta = JSON.parse(await blob.slice(4,4+length).text());
    const positive = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
    const nonnegative = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
    if (!meta || meta.magic !== "LIFESIM-CHECKPOINTS" || meta.version !== 1 ||
        !Array.isArray(meta.nodes) || meta.nodes.length > countLimit || !Array.isArray(meta.preferred) ||
        meta.preferred.length > meta.nodes.length || !positive(meta.nextId)) throw new Error("Invalid checkpoint archive metadata");
    const history = new WorldCheckpointHistory(byteLimit, countLimit);
    const byId = new Map<number, WorldCheckpoint>();
    let offset = 4 + length;
    let lastId = 0;
    for (const item of meta.nodes) {
      if (!item || !positive(item.id) || item.id <= lastId || item.id >= meta.nextId || !nonnegative(item.tick) ||
          !positive(item.bytes) || (item.parent !== null && (!positive(item.parent) || !byId.has(item.parent)))) throw new Error("Invalid checkpoint graph");
      const end = offset + item.bytes;
      if (!Number.isSafeInteger(end) || end > blob.size || history.used + item.bytes > byteLimit) throw new Error("Truncated or oversized checkpoint archive");
      const checkpoint: WorldCheckpoint = { id: item.id, parent: item.parent, tick: item.tick, blob: blob.slice(offset,end) };
      byId.set(item.id, checkpoint);
      history.nodes.push(checkpoint);
      history.used += item.bytes;
      offset = end;
      lastId = item.id;
    }
    if (offset !== blob.size) throw new Error("Checkpoint archive length mismatch");
    if (meta.cursor !== null && (!positive(meta.cursor) || !byId.has(meta.cursor))) throw new Error("Invalid checkpoint cursor");
    for (const pair of meta.preferred) {
      if (!Array.isArray(pair) || pair.length !== 2 || !positive(pair[0]) || !positive(pair[1]) ||
          byId.get(pair[1])?.parent !== pair[0] || history.preferred.has(pair[0])) throw new Error("Invalid checkpoint redo path");
      history.preferred.set(pair[0],pair[1]);
    }
    for (const node of history.nodes) await validate(node.blob,node.tick);
    history.cursor = meta.cursor;
    history.nextId = meta.nextId;
    return history;
  }

  clear(): void {
    this.nodes = [];
    this.cursor = null;
    this.preferred.clear();
    this.used = 0;
  }
}

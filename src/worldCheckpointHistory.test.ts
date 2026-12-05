import { describe, expect, it } from "vitest";
import { WorldCheckpointHistory } from "./worldCheckpointHistory";

const snapshot = (tick: number, size = 4) => ({ tick, blob: new Blob([new Uint8Array(size)]) });

describe("manual world checkpoint branches", () => {
  it("keeps divergent children and remembers the most recently chosen redo path", () => {
    const history = new WorldCheckpointHistory(32, 8);
    const root = history.add(snapshot(3));
    const child = history.add(snapshot(4));
    expect(child.parent).toBe(root.id);
    expect(history.undoTarget).toBe(root);
    history.select(root.id);
    expect(history.redoTarget).toBe(child);
    const fork = history.add(snapshot(7));
    expect(fork.parent).toBe(root.id);
    expect(history.entries).toEqual([root, child, fork]);
    history.select(root.id);
    expect(history.redoTarget).toBe(fork);
    history.select(child.id);
    history.select(root.id);
    expect(history.redoTarget).toBe(child);
    expect(history.bytes).toBe(12);
  });

  it("rejects over-budget captures without changing history or its cursor", () => {
    const history = new WorldCheckpointHistory(8, 3);
    const root = history.add(snapshot(0, 8));
    expect(() => history.add(snapshot(1, 1))).toThrow(/full/);
    expect(history.entries).toEqual([root]);
    expect(history.current).toBe(root);
    expect(history.bytes).toBe(8);
    const countBound = new WorldCheckpointHistory(64, 1);
    countBound.add(snapshot(0));
    expect(() => countBound.add(snapshot(1))).toThrow(/full/);
  });

  it("round-trips branch topology, cursor, redo choices and binary checkpoint contents", async () => {
    const history = new WorldCheckpointHistory(128, 8);
    const a = history.add({ tick: 1, blob: new Blob(["root"]) });
    const b = history.add({ tick: 2, blob: new Blob(["first branch"]) });
    history.select(a.id);
    const c = history.add({ tick: 3, blob: new Blob(["second branch"]) });
    history.select(a.id);
    const seen: [number, string][] = [];
    const restored = await WorldCheckpointHistory.decodeArchive(history.encodeArchive(), async (blob,tick) => {
      seen.push([tick, await blob.text()]);
    }, 128, 8);
    expect(seen).toEqual([[1,"root"],[2,"first branch"],[3,"second branch"]]);
    expect(restored.entries.map(({ id,parent,tick }) => ({ id,parent,tick }))).toEqual(history.entries.map(({ id,parent,tick }) => ({ id,parent,tick })));
    expect(restored.current?.id).toBe(a.id);
    expect(restored.redoTarget?.id).toBe(c.id);
    restored.select(b.id);
    expect(restored.undoTarget?.id).toBe(a.id);
    expect(restored.add(snapshot(4)).id).toBe(4);
  });

  it("rejects corrupted archives and invalid payloads without altering the original", async () => {
    const history = new WorldCheckpointHistory(128,8);
    history.add(snapshot(1));
    const archive = history.encodeArchive();
    const validate = async () => {};
    await expect(WorldCheckpointHistory.decodeArchive(archive.slice(0,-1),validate,128,8)).rejects.toThrow();
    await expect(WorldCheckpointHistory.decodeArchive(new Blob([archive,"x"]),validate,128,8)).rejects.toThrow();
    await expect(WorldCheckpointHistory.decodeArchive(archive,async () => { throw new Error("bad payload"); },128,8)).rejects.toThrow("bad payload");
    const length = new DataView(await archive.slice(0,4).arrayBuffer()).getUint32(0,true);
    const meta = JSON.parse(await archive.slice(4,4+length).text());
    meta.nodes[0].parent = meta.nodes[0].id;
    const changed = new TextEncoder().encode(JSON.stringify(meta));
    const prefix = new ArrayBuffer(4);
    new DataView(prefix).setUint32(0,changed.length,true);
    await expect(WorldCheckpointHistory.decodeArchive(new Blob([prefix,changed,archive.slice(4+length)]),validate,128,8)).rejects.toThrow("Invalid checkpoint graph");
    expect(history.entries.length).toBe(1);
  });

  it("detaches independent roots and clears data without reusing IDs", () => {
    const history = new WorldCheckpointHistory();
    const root = history.add(snapshot(3));
    history.detach();
    const other = history.add(snapshot(8));
    expect(other.parent).toBeNull();
    expect(history.undoTarget).toBeUndefined();
    expect(history.get(root.id)).toBe(root);
    history.clear();
    expect(history.bytes).toBe(0);
    expect(history.current).toBeUndefined();
    expect(history.redoTarget).toBeUndefined();
    expect(() => history.select(other.id)).toThrow();
    expect(history.add(snapshot(0)).id).toBeGreaterThan(other.id);
  });
});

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

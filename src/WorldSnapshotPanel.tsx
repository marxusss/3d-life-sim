import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { WorldCheckpointHistory, type CapturedCheckpoint, type WorldCheckpoint } from "./worldCheckpointHistory";
import { decodeWorldSnapshot } from "./worldSnapshot";
import { ParticleRegionPanel } from "./ParticleRegionPanel";
import type { RegionSelection, RegionEdit } from "./particleRegionEdit";

type Props = {
  save: () => Promise<void>;
  load: (blob: Blob) => Promise<void>;
  capture: () => Promise<CapturedCheckpoint>;
  exportCheckpoint: (blob: Blob, tick: number) => Promise<void>;
  exportArchive: (blob: Blob) => Promise<void>;
  cohorts: number;
  brushCenter: () => [number,number,number] | null;
  inspectRegion: (selection: RegionSelection) => Promise<{count:number;tick:number}>;
  editRegion: (selection: RegionSelection, edit: RegionEdit, history: WorldCheckpointHistory) => Promise<{count:number;checkpoint:number}>;
};

export type WorldSnapshotPanelHandle = {
  addCheckpointPair: (before: CapturedCheckpoint, after: CapturedCheckpoint) => void;
};

export const WorldSnapshotPanel = forwardRef<WorldSnapshotPanelHandle, Props>(function WorldSnapshotPanel({ save, load, capture, exportCheckpoint, exportArchive, cohorts, brushCenter, inspectRegion, editRegion }, ref) {
  const input = useRef<HTMLInputElement>(null);
  const archiveInput = useRef<HTMLInputElement>(null);
  const [history, setHistory] = useState(() => new WorldCheckpointHistory());
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  useImperativeHandle(ref, () => ({
    addCheckpointPair: (before, after) => {
      try { setSelectedId(history.addPair(before, after).id); }
      catch { /* Best-effort: skip this automatic checkpoint when history is full or the pair is invalid. */ }
    }
  }), [history]);
  const execute = async (action: () => Promise<void>, success: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setStatus("");
    try {
      await action();
      if (success) setStatus(success);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const restore = async (node: WorldCheckpoint) => {
    await load(node.blob);
    history.select(node.id);
    setSelectedId(node.id);
  };
  const selected = history.get(selectedId);
  const undo = history.undoTarget;
  const redo = history.redoTarget;
  return <div className="settings-actions">
    <button type="button" data-testid="world-save" disabled={busy} onClick={() => void execute(save, "World saved")}>Save world</button>
    <button type="button" data-testid="world-load" disabled={busy} onClick={() => input.current?.click()}>Load world</button>
    <input ref={input} type="file" accept=".lifesim-world" data-testid="world-file" hidden onChange={(event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void execute(async () => {
        await load(file);
        history.detach();
        setSelectedId(null);
      }, "World restored (paused)");
    }} />
    <button type="button" data-testid="checkpoint-capture" disabled={busy} onClick={() => void execute(async () => {
      const node = history.add(await capture());
      setSelectedId(node.id);
    }, "Checkpoint captured")}>Capture checkpoint</button>
    <p>Capture live changes before restoring another checkpoint. Export the checkpoint graph to retain all branches across browser sessions.</p>
    <button type="button" data-testid="checkpoint-export-graph" disabled={busy || history.entries.length === 0} onClick={() => void execute(() => exportArchive(history.encodeArchive()), "Checkpoint graph exported")}>Export checkpoint graph</button>
    <button type="button" data-testid="checkpoint-import-graph" disabled={busy} onClick={() => archiveInput.current?.click()}>Import checkpoint graph</button>
    <input ref={archiveInput} type="file" accept=".lifesim-branches" data-testid="checkpoint-graph-file" hidden onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void execute(async () => {
        const restored = await WorldCheckpointHistory.decodeArchive(file, async (blob,tick) => {
          if ((await decodeWorldSnapshot(blob)).state.timestep !== tick) throw new Error("Checkpoint tick does not match its snapshot");
        });
        if (restored.current) await load(restored.current.blob);
        setHistory(restored);
        setSelectedId(restored.current?.id ?? null);
      }, "Checkpoint graph imported");
    }} />
    <label>Checkpoint
      <select data-testid="checkpoint-select" disabled={busy || history.entries.length === 0} value={selectedId ?? ""} onChange={event => setSelectedId(event.target.value ? Number(event.target.value) : null)}>
        <option value="">Choose checkpoint</option>
        {history.entries.map(node => <option key={node.id} value={node.id}>#{node.id} · tick {node.tick} · {node.parent === null ? "root" : "from #" + node.parent}{node.id === history.current?.id ? " (current branch)" : ""}</option>)}
      </select>
    </label>
    <button type="button" data-testid="checkpoint-restore" disabled={busy || !selected} onClick={() => selected && void execute(() => restore(selected), "Checkpoint restored (paused)")}>Restore selected</button>
    <button type="button" data-testid="checkpoint-undo" disabled={busy || !undo} onClick={() => undo && void execute(() => restore(undo), "Previous checkpoint restored (paused)")}>Undo checkpoint</button>
    <button type="button" data-testid="checkpoint-redo" disabled={busy || !redo} onClick={() => redo && void execute(() => restore(redo), "Next checkpoint restored (paused)")}>Redo checkpoint</button>
    <button type="button" disabled={busy || !selected} onClick={() => selected && void execute(() => exportCheckpoint(selected.blob, selected.tick), "Checkpoint exported")}>Export selected</button>
    <button type="button" disabled={busy || !history.current} onClick={() => {
      history.detach();
      setSelectedId(null);
      setStatus("Next capture starts a new root");
    }}>New root</button>
    <button type="button" disabled={busy || history.entries.length === 0} data-testid="checkpoint-clear-history" onClick={() => {
      if (!window.confirm(`Clear all ${history.entries.length} checkpoint${history.entries.length === 1 ? "" : "s"} and branches? This cannot be undone.`)) return;
      history.clear();
      setSelectedId(null);
      setStatus("Checkpoint history cleared");
    }}>Clear history</button>
    <ParticleRegionPanel cohorts={cohorts} busy={busy} brushCenter={brushCenter} measure={selection => execute(async () => {
      const result = await inspectRegion(selection);
      setStatus(`${result.count.toLocaleString()} particles at tick ${result.tick}`);
    }, "")} apply={(selection, edit) => execute(async () => {
      const result = await editRegion(selection,edit,history);
      setSelectedId(result.checkpoint);
      setStatus(`Edited ${result.count.toLocaleString()} particles (paused)`);
    }, "")} />
    <p>{history.entries.length} checkpoints · {(history.bytes / (1024 * 1024)).toFixed(1)} MiB</p>
    <p role="status" data-testid="world-status">{busy ? "Processing world…" : status}</p>
  </div>;
});

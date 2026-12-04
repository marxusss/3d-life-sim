import { useRef, useState } from "react";

export function WorldSnapshotPanel({ save, load }: { save: () => Promise<void>; load: (file: File) => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const execute = async (action: () => Promise<void>, success: string) => {
    setBusy(true);
    setStatus("");
    try {
      await action();
      setStatus(success);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  return <div className="settings-actions">
    <button type="button" data-testid="world-save" disabled={busy} onClick={() => void execute(save, "World saved")}>Save world</button>
    <button type="button" data-testid="world-load" disabled={busy} onClick={() => input.current?.click()}>Load world</button>
    <input ref={input} type="file" accept=".lifesim-world" data-testid="world-file" hidden onChange={(event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void execute(() => load(file), "World restored (paused)");
    }} />
    <p role="status" data-testid="world-status">{busy ? "Processing world…" : status}</p>
  </div>;
}

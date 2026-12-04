import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { SimSpeedDebugLab } from "./SimSpeedDebugLab";
import "./styles.css";

if (import.meta.hot) {
  const persistSettings = () => window.__lifesimPersistHmrSettings?.();
  // beforeUpdate covers React Fast Refresh. A hook-order or dependency change makes Fast Refresh
  // remount App, which discards its React state; the fresh mount restores this snapshot. If the
  // update preserves state the snapshot simply goes unused until the next update overwrites it.
  import.meta.hot.on("vite:beforeUpdate", persistSettings);
  import.meta.hot.on("vite:beforeFullReload", persistSettings);
}

const searchParams = new URLSearchParams(window.location.search);
const Root = import.meta.env.DEV && searchParams.get("simSpeedLab") === "1" ? SimSpeedDebugLab : App;

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);

// Shared retry wrapper for in-page evidence probes. Transient renderer-busy errors are retried
// after a short delay; any other error fails immediately so genuine failures surface on the
// first attempt instead of burning the retry budget.
const BUSY_MARKERS = ["World renderer is busy", "World is not initialized"];

export async function runProbe(page, evaluate, request, label, { attempts = 30, delayMs = 1000 } = {}) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await evaluate(request);
    } catch (error) {
      const message = String(error?.message ?? error);
      if (!BUSY_MARKERS.some(marker => message.includes(marker))) throw error;
      await page.waitForTimeout(delayMs);
    }
  }
  throw new Error(`${label} did not settle`);
}

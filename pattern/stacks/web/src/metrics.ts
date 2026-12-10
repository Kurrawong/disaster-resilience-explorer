// Bytes and requests from the service worker (public/sw.js), and the step timer the adapters use
// for their metrics events. All times are performance.now() milliseconds.
import type { Metric } from "./adapter.ts";

export interface Counters {
  data: { bytes: number; requests: number };
  code: { bytes: number; requests: number };
}

const ZERO: Counters = { data: { bytes: 0, requests: 0 }, code: { bytes: 0, requests: 0 } };
let enabled = false;

/** Register the counting worker and wait until it controls the page. Without it, bytes read 0. */
export async function startCounting(): Promise<boolean> {
  if (!("serviceWorker" in navigator)) return false;
  try {
    await navigator.serviceWorker.register("./sw.js", { scope: "./" });
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await Promise.race([
        new Promise((r) => navigator.serviceWorker.addEventListener("controllerchange", r, { once: true })),
        new Promise((r) => setTimeout(r, 3000)),
      ]);
    }
    enabled = !!navigator.serviceWorker.controller;
  } catch {
    enabled = false;
  }
  return enabled;
}

export function counters(): Promise<Counters> {
  const sw = navigator.serviceWorker?.controller;
  if (!enabled || !sw) return Promise.resolve(ZERO);
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    const t = setTimeout(() => resolve(ZERO), 1000);
    ch.port1.onmessage = (e) => { clearTimeout(t); resolve(e.data as Counters); };
    sw.postMessage({ type: "stats" }, [ch.port2]);
  });
}

/** One timed step: begin() takes a snapshot, end() gives the metric. */
export class Step {
  private t0 = performance.now();
  private c0: Promise<Counters>;
  constructor(readonly kind: Metric["kind"], t0?: number) {
    if (t0 != null) this.t0 = t0;
    this.c0 = counters();
  }
  async end(detail?: Record<string, unknown>): Promise<Metric> {
    const ms = performance.now() - this.t0;
    const [a, b] = await Promise.all([this.c0, counters()]);
    return {
      kind: this.kind, ms, at: performance.now(), detail,
      bytes: b.data.bytes - a.data.bytes, requests: b.data.requests - a.data.requests,
      codeBytes: b.code.bytes - a.code.bytes,
    };
  }
}

/** The page's first counters, read at boot, so first paint counts from navigation. */
export const ZERO_COUNTERS = ZERO;

// Tours: a short walkthrough of the page, one step at a time. Each step points at an element with
// a spotlight and a card beside it, with Back, Next and End tour; Escape ends the tour. Ported from
// wrybill's packages/app/src/tour.ts (the tours of jena-lucene-demo), without its routing.
//
// The overview tour (tutorials.ts) starts on a visitor's first load, once its first element is
// drawn. End tour, Escape or Done marks it seen in localStorage, under a key that includes a hash
// of the steps, so a changed tour shows again. The Tutorials menu starts any tour again. A step
// whose element is not on the page, or has no size, is passed over. The highlighted element stays
// usable while its step shows.
//
// A step can change the page: `before` on arriving at it, and `do` when the reader presses Next,
// unless the reader has made that change already (`done`). The page runs both through `act`.

export interface TourAction {
  /** click: click `el` (mousedown when `mousedown` is set), unless `unless` is on the page; type: put `text` in the input `el`. */
  action: "click" | "type";
  el: string;
  unless?: string;
  text?: string;
  mousedown?: boolean;
  /** A selector to wait for after the action, such as the panel a click opens. */
  wait?: string;
}

export interface TourStep {
  title: string;
  /** A sentence, or a list of short points. */
  text: string | string[];
  /** A CSS selector of the element the step points at. Absent: a centred card. */
  target?: string;
  side?: "left" | "right" | "top" | "bottom";
  /** A link to read more. */
  doc?: string;
  /** An edit the step makes when the reader presses Next. */
  do?: TourAction;
  /** A CSS selector that is on the page once the step's edit is made, by the reader or by `do`. */
  done?: string;
  /** An edit the page makes on arriving at the step. */
  before?: TourAction;
}

export interface Tutorial { id: string; title: string; steps: TourStep[]; start?: TourAction[] }

export type Side = "left" | "right" | "top" | "bottom" | "center";
export interface Rect { x: number; y: number; w: number; h: number }

/** Space between the element and the card. */
const GAP = 14;
/** Space kept between the card and the window's edge. */
const MARGIN = 10;
/** Space around the element inside the spotlight. */
const PAD = 6;
/** How long an action waits for its element, or for its `wait` selector. */
const ACTION_WAIT = 30000;
/** How long a step waits for its element, which an earlier step's edit may still be drawing, before it is passed over. */
const ELEMENT_WAIT = 4000;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));

/** The localStorage key that records a tour as seen: its id and a hash of its steps. */
export function tourKey(id: string, steps: TourStep[]): string {
  let h = 0x811c9dc5;
  for (const c of JSON.stringify(steps)) { h ^= c.codePointAt(0)!; h = Math.imul(h, 0x01000193) >>> 0; }
  return `area-brief.tour:${id}:${h.toString(16)}`;
}

/**
 * Where a card of size bw × bh goes beside `target` in a vw × vh window. A step's own side wins
 * when the card fits there. Otherwise the card opens towards the middle of the window: right of
 * an element on the left half, left of one on the right half, then below, then above. When no
 * side has room, or there is no element, the card is centred.
 */
export function bubblePlacement(target: Rect | null, vw: number, vh: number, bw: number, bh: number, preferred?: TourStep["side"]): { x: number; y: number; side: Side } {
  const centre = { x: Math.round((vw - bw) / 2), y: Math.round((vh - bh) / 2), side: "center" as Side };
  if (!target) return centre;
  const cx = target.x + target.w / 2, cy = target.y + target.h / 2;
  const at = (side: Side) => {
    switch (side) {
      case "right": return { x: target.x + target.w + GAP, y: clamp(cy - bh / 2, MARGIN, vh - MARGIN - bh), side };
      case "left": return { x: target.x - GAP - bw, y: clamp(cy - bh / 2, MARGIN, vh - MARGIN - bh), side };
      case "bottom": return { x: clamp(cx - bw / 2, MARGIN, vw - MARGIN - bw), y: target.y + target.h + GAP, side };
      default: return { x: clamp(cx - bw / 2, MARGIN, vw - MARGIN - bw), y: target.y - GAP - bh, side };
    }
  };
  const fits = (p: { x: number; y: number }) => p.x >= MARGIN && p.x + bw <= vw - MARGIN && p.y >= MARGIN && p.y + bh <= vh - MARGIN;
  const order: Side[] = cx < vw / 2 ? ["right", "left", "bottom", "top"] : ["left", "right", "bottom", "top"];
  if (preferred) order.unshift(preferred);
  for (const side of order) {
    const p = at(side);
    if (fits(p)) return { x: Math.round(p.x), y: Math.round(p.y), side };
  }
  return centre;
}

// ---------- the page's edits ----------

function element(selector: string | undefined): Element | null {
  if (!selector) return null;
  try { return document.querySelector(selector); } catch { return null; }
}

/** Resolves with the element once `selector` matches, or null after `ms`. */
function waitFor(selector: string, ms = ACTION_WAIT): Promise<Element | null> {
  const now = element(selector);
  if (now) return Promise.resolve(now);
  return new Promise((resolve) => {
    const obs = new MutationObserver(() => {
      const el = element(selector);
      if (el) { obs.disconnect(); clearTimeout(t); resolve(el); }
    });
    const t = setTimeout(() => { obs.disconnect(); resolve(element(selector)); }, ms);
    obs.observe(document.body, { childList: true, subtree: true, attributes: true });
  });
}

/** Makes one edit, as a reader would: a click on one of the page's own controls, or typing. */
export async function act(a: TourAction): Promise<void> {
  if (a.unless && element(a.unless)) return;
  const el = await waitFor(a.el);
  if (!el) throw new Error(`no element ${a.el}`);
  if (a.action === "type") {
    const input = el as HTMLInputElement;
    input.focus();
    input.value = a.text ?? "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  } else if (a.mousedown) el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  else (el as HTMLElement).click();
  if (a.wait) await waitFor(a.wait);
}

// ---------- the overlay ----------

interface Run {
  steps: TourStep[];
  key: string;
  i: number;
  dir: 1 | -1;
  /** When the current step began waiting for its element. */
  waiting?: number;
  /** A step's edit is running. */
  doing: boolean;
  /** A step has been drawn. A tour that ends before any is drawn is not recorded as seen. */
  shown: boolean;
  els: { wrap: HTMLElement; shade: HTMLElement; spot: HTMLElement; card: HTMLElement };
  observer: MutationObserver;
}
let run: Run | undefined;

export const seen = (key: string) => { try { return localStorage.getItem(key) === "1"; } catch { return true; } };
const markSeen = (key: string) => { try { localStorage.setItem(key, "1"); } catch { /* storage unavailable: the tour may show again */ } };

/** The element a step points at, when it is on the page with a size. */
function present(step: TourStep): Element | null {
  const el = element(step.target);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? el : null;
}

/** Whether a step's edit shows on the page. */
const isDone = (step: TourStep) => !!step.done && !!element(step.done);

const html = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Looks for a waiting step's element until it is drawn or the wait is over, then draws the step again. */
function poll(step: TourStep) {
  setTimeout(() => {
    if (!run || run.steps[run.i] !== step || run.waiting === undefined) return;
    if (present(step) || performance.now() - run.waiting >= ELEMENT_WAIT) draw(); else poll(step);
  }, 150);
}

function draw() {
  if (!run) return;
  const { steps, els } = run;
  if (run.i < 0) { run.i = 0; run.dir = 1; }
  if (run.i >= steps.length) return endTour(run.shown);
  const cur = steps[run.i];
  if (cur.target && !present(cur)) {
    run.waiting ??= performance.now();
    // An earlier edit may still be drawing the element: look again for a while. A step whose
    // own edit draws its element shows centred until then.
    const building = steps.some((s) => s.do || s.before);
    if (building && performance.now() - run.waiting < ELEMENT_WAIT) poll(cur);
    else if (!cur.do) {
      // Pass over a step whose element is missing, in the direction of travel.
      run.waiting = undefined;
      if (run.dir < 0 && run.i === 0) run.dir = 1;
      run.i += run.dir;
      return draw();
    }
  } else run.waiting = undefined;
  const step = steps[run.i];
  const el = present(step);
  // An element near or past the window's edge comes to the middle, so it and the card beside it are in view.
  if (el) {
    const r = el.getBoundingClientRect();
    const edge = Math.min(120, window.innerHeight / 5);
    if (r.top < edge || r.bottom > window.innerHeight - edge) el.scrollIntoView({ block: r.height > window.innerHeight - 2 * edge ? "start" : "center", inline: "nearest" });
  }
  const n = run.i + 1;
  const last = run.i === steps.length - 1;
  const canDo = !!step.do && !isDone(step);
  els.card.innerHTML = `
    <div class="tour-count">${n} / ${steps.length}</div>
    <h2 class="tour-title" id="tour-title">${html(step.title)}</h2>
    ${Array.isArray(step.text) ? `<ul class="tour-text">${step.text.map((t) => `<li>${html(t)}</li>`).join("")}</ul>` : `<p class="tour-text">${html(step.text)}</p>`}
    <div class="tour-acts">
      ${step.doc ? `<a class="tour-doc" href="${html(step.doc)}" target="_blank" rel="noopener">Docs</a>` : ""}
      <button type="button" class="tour-skip" data-tour="skip">${last ? "Close" : "End tour"}</button>
      <span class="spacer"></span>
      ${n > 1 ? '<button type="button" class="btn" data-tour="back">Back</button>' : ""}
      <button type="button" class="btn primary" data-tour="next"${run.doing ? " disabled" : ""}>${run.doing ? "Working…" : last ? "Done" : "Next"}</button>
    </div>`;
  place();
  run.shown = true;
  els.card.dataset.edit = canDo ? "1" : "";
  els.card.querySelector<HTMLButtonElement>('[data-tour="next"]')?.focus({ preventScroll: true });
}

/** Moves the spotlight and the card to the current step's element. */
function place() {
  if (!run) return;
  const { els, steps } = run;
  const el = present(steps[run.i]);
  const vw = document.documentElement.clientWidth, vh = window.innerHeight;
  let rect: Rect | null = null;
  if (el) {
    const r = el.getBoundingClientRect();
    rect = { x: Math.max(0, r.left - PAD), y: Math.max(0, r.top - PAD), w: Math.min(vw, r.width + 2 * PAD), h: Math.min(vh, r.height + 2 * PAD) };
  }
  // The shade dims the window with the element's rectangle cut out, so the element shows and
  // takes clicks; the spot draws a ring round the cut.
  els.shade.style.clipPath = rect ? `path(evenodd, 'M0 0H${vw}V${vh}H0Z M${rect.x} ${rect.y}h${rect.w}v${rect.h}h${-rect.w}Z')` : "";
  els.spot.hidden = !rect;
  if (rect) Object.assign(els.spot.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` });
  const b = els.card.getBoundingClientRect();
  const p = bubblePlacement(rect, vw, vh, b.width, b.height, steps[run.i].side);
  Object.assign(els.card.style, { left: `${p.x}px`, top: `${p.y}px` });
  els.card.dataset.side = p.side;
}

function onKey(e: KeyboardEvent) {
  if (!run) return;
  // Keys typed into a field the step highlights stay there.
  const typing = (e.target as HTMLElement | null)?.closest?.("input, textarea, select") && !run.els.card.contains(e.target as Node);
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); endTour(true); }
  else if (typing) return;
  else if (e.key === "ArrowRight") { e.preventDefault(); next(); }
  else if (e.key === "ArrowLeft") { e.preventDefault(); move(-1); }
}

/** Next: the step's edit when it is not made yet, then the next step. */
function next() {
  if (run?.els.card.dataset.edit) void doStep(); else move(1);
}

function move(dir: 1 | -1) {
  if (!run || run.doing) return;
  run.dir = dir;
  run.i += dir;
  run.waiting = undefined;
  if (dir < 0 && run.i < 0) run.i = 0;
  void arrive();
}

/** Draws the current step, after the page makes the step's `before` edit. */
async function arrive() {
  if (!run) return;
  const step = run.steps[run.i];
  if (step?.before) {
    run.doing = true;
    draw();
    try { await act(step.before); } catch (e) { console.warn(`Tour: ${(e as Error).message}`); }
    if (!run) return;
    run.doing = false;
  }
  draw();
}

/** Makes the current step's edit, then goes on to the next step. */
async function doStep() {
  if (!run || run.doing) return;
  const step = run.steps[run.i];
  if (!step.do) return;
  run.doing = true;
  draw();
  try { await act(step.do); } catch (e) { console.warn(`Tour: ${(e as Error).message}`); }
  if (!run) return;
  run.doing = false;
  if (run.steps[run.i] === step) move(1);
}

const onResize = () => place();

/** Starts a tour of `steps`; `key` records it as seen when it ends. The page first makes the `start` edits. */
export async function startTour(steps: TourStep[], key: string, start: TourAction[] = []) {
  endTour(false);
  const wrap = document.createElement("div");
  wrap.className = "tour";
  const shade = document.createElement("div");
  shade.className = "tour-shade";
  const spot = document.createElement("div");
  spot.className = "tour-spot";
  const card = document.createElement("div");
  card.className = "tour-card";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.setAttribute("aria-labelledby", "tour-title");
  wrap.append(shade, spot, card);
  document.body.append(wrap);
  card.addEventListener("click", (e) => {
    const a = (e.target as Element).closest<HTMLElement>("[data-tour]")?.dataset.tour;
    if (a === "next") next();
    else if (a === "back") move(-1);
    else if (a === "skip") endTour(true);
  });
  // The page redraws as the reader or a step edits it: follow the element, and offer Next once a step's edit shows.
  let queued = false;
  const observer = new MutationObserver((muts) => {
    if (queued || muts.every((m) => wrap.contains(m.target))) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!run || run.doing) return;
      const step = run.steps[run.i];
      if (step.do && card.dataset.edit && isDone(step)) draw(); else place();
    });
  });
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class", "style"] });
  run = { steps, key, i: 0, dir: 1, doing: false, shown: false, els: { wrap, shade, spot, card }, observer };
  document.addEventListener("keydown", onKey, true);
  addEventListener("resize", onResize);
  addEventListener("scroll", onResize, true);
  if (start.length) {
    run.doing = true;
    card.innerHTML = `<p class="tour-text">Working…</p>`;
    place();
    for (const a of start) {
      try { await act(a); } catch (e) { console.warn(`Tour: ${(e as Error).message}`); }
      if (!run || run.key !== key) return;
    }
    run.doing = false;
  }
  void arrive();
}

/** Ends the running tour, if any; `done` records it as seen. */
export function endTour(done: boolean) {
  if (!run) return;
  if (done) markSeen(run.key);
  run.observer.disconnect();
  run.els.wrap.remove();
  run = undefined;
  document.removeEventListener("keydown", onKey, true);
  removeEventListener("resize", onResize);
  removeEventListener("scroll", onResize, true);
}

/** Starts `steps` once its first element is drawn, unless it was seen; after `wait` ms it starts anyway. */
export function firstVisit(id: string, steps: TourStep[], wait = 30000) {
  const key = tourKey(id, steps);
  if (seen(key)) return;
  const first = steps.find((s) => s.target);
  let started = false;
  const go = () => {
    if (started) return;
    started = true;
    watch.disconnect();
    clearTimeout(timer);
    if (!run) void startTour(steps, key);
  };
  const watch = new MutationObserver(() => { if (first && present(first)) go(); });
  const timer = setTimeout(go, wait);
  if (!first || present(first)) { go(); return; }
  watch.observe(document.body, { childList: true, subtree: true });
}

// The Area Brief's tours (tour.ts): the overview that starts on a first load, and the tutorials the
// Tutorials menu at the top right lists, most important first. Each tutorial shows one feature in a
// few steps, and drives the page by clicking its own controls.
import { endTour, firstVisit, startTour, tourKey, type TourAction, type TourStep, type Tutorial } from "./tour.ts";

/** The Cyclone Yasi hazard study: its New study row, or its row in the Studies list once kept. */
const YASI = '#left [data-a="hazard"][data-v="yasi-2011"], #left [data-a="saved"][data-v="stem:yasi-2011"]';
/** The Yasi study, open with its results. */
const YASI_OPEN = '#app:has(#left [data-v="stem:yasi-2011"].on) #study:not([hidden]) .stabs';
const STUDIES: TourAction = { action: "click", el: '.brand [data-a="studies"]', unless: "#app.mode-study" };
const NEW_STUDY: TourAction = { action: "click", el: '#left [data-a="ltab"][data-v="new"]', unless: '#left [data-a="ltab"][data-v="new"][aria-selected="true"]' };
/** Show a tab of the study panel. */
const tab = (k: string): TourAction => ({ action: "click", el: `#study [data-s="tab"][data-v="${k}"]`, unless: `#study [data-s="tab"][data-v="${k}"][aria-selected="true"]` });
const OPEN_YASI: TourAction[] = [STUDIES, { action: "click", el: YASI, unless: YASI_OPEN, wait: YASI_OPEN }];
const leftSeg = (label: string) => `#left .seg[aria-label="${label}"]`;
const press = (a: string, v: string): TourAction =>
  ({ action: "click", el: `#left [data-a="${a}"][data-v="${v}"]`, unless: `#left [data-a="${a}"][data-v="${v}"][aria-pressed="true"]` });

export const OVERVIEW: TourStep[] = [
  {
    target: "#study", title: "Area Brief", side: "left",
    text: ["Who lives in an area, and what is there, from ASGS regions, the Census, G-NAF addresses and hazard areas.", "This is the Cyclone Yasi 2011 study. Its tabs show the situation reported during the event, the priority areas and the people."],
  },
  { target: ".search", title: "Search", side: "bottom", text: "Find a place, an address, a suburb or a council." },
  { target: "#tools", title: "Map tools", side: "right", text: "Draw a box, a radius or a polygon to study, or click a point to see what is there." },
  { target: "#left .ltabs", title: "Studies and layers", side: "right", text: "Studies lists the studies kept in this browser, with places, statistics and travel times on the map. New study starts one of your own; Explore data searches the data." },
  { target: "#tourbtn", title: "Tutorials", side: "bottom", text: ["Each tutorial shows one feature in a few steps.", "Escape ends a tour at any time."] },
];

export const TUTORIALS: Tutorial[] = [
  {
    id: "hazard", title: "Which areas to focus on", start: OPEN_YASI,
    steps: [
      { target: "#study .dhead", title: "A hazard study", side: "left", text: "Cyclone Yasi's 2011 track, 100 km each side, from the BoM Tropical Cyclone Database." },
      { target: "#study .sclus", title: "Priority SA1s", side: "left", before: tab("priority"), text: ["Clusters of SA1s with many people aged 75+, needing assistance, or with English not well.", "Ranked by persons. The numbers match the map; click one to zoom to it."] },
      { target: "#study .stats", title: "Who lives here", side: "left", before: tab("demo"), text: "Census 2021 counts, apportioned to the area by Mesh Block. The range runs from Mesh Blocks wholly inside to every Mesh Block the area touches." },
      { target: leftSeg("Focus"), title: "Focus", side: "right", before: press("focus", "aged75"), text: "Shades each SA1 of the area by persons per km², here aged 75+." },
      { target: "#placecard", title: "Inside the area", side: "left", text: "Aged care services and schools inside the area, as a list or CSV." },
      { target: "#study .dlgrp", title: "Download", side: "left", text: "A one-page HTML brief, or the study graph as TriG with its PROV records." },
    ],
  },
  {
    id: "search", title: "Find a place or address",
    steps: [
      { target: ".search", title: "Search", side: "right", before: { action: "type", el: "#q", text: "Flinders Street Townsville", wait: "#sugg:not([hidden]) button" }, text: "Names of regions, suburbs and councils, and G-NAF addresses." },
      { target: "#detail", title: "An address", side: "left", before: { action: "click", el: "#sugg button[data-addr]", mousedown: true, wait: '#detail:not([hidden]) [data-a="study-r"]' }, text: "Its Mesh Block, SA1, suburb and council, and its G-NAF record." },
      { target: '#detail .seg[aria-label="Study area round this address"]', title: "Study round it", side: "left", text: "Starts a study of 1, 5 or 20 km round the address." },
      { target: '#tools [data-t="point"]', title: "What is here", side: "right", text: "Click a point on the map for the address, Mesh Block, SA1, suburb and council there." },
    ],
  },
  {
    id: "draw", title: "Study an area you draw", start: [STUDIES, NEW_STUDY],
    steps: [
      { target: '#tools [data-t="box"]', title: "Draw", side: "right", text: "Draw a box, a radius or a polygon. Double-click ends a polygon." },
      { target: '#left [data-a="new-draw"], #left [data-a="study"]', title: "Study it", side: "right", text: "Study the drawn area runs the same steps as a hazard study." },
      { target: '#left [data-a="ltab"][data-v="study"]', title: "Studies", side: "right", text: "Each study is kept in this browser, with its results." },
    ],
  },
  {
    id: "travel", title: "Travel time", start: OPEN_YASI,
    steps: [
      { target: leftSeg("Travel time"), title: "Time to get out", side: "right", before: press("travel", "baseline"), text: "Minutes by road from each SA1 to the nearest road out of the study area, precomputed for the study area." },
      { target: "#legend", title: "Legend", side: "right", text: "SA1s per band of minutes." },
      { target: leftSeg("Travel time"), title: "Road closures", side: "right", before: press("travel", "bruce-murray-kennedy"), text: "The same times with the Bruce Highway closed from Murray River to Kennedy." },
      { target: '#left [data-a="travel-measure"][data-v="hospital"]', title: "Nearest hospital", side: "right", before: press("travel-measure", "hospital"), text: "Minutes by road to the nearest hospital." },
      { target: "#map", title: "One SA1", side: "left", text: "Click an SA1 for its times. Rings from here shows minutes from it to every Mesh Block." },
    ],
  },
  {
    id: "provenance", title: "Where a figure comes from", start: OPEN_YASI,
    steps: [
      { target: '#study [data-s="fig"][data-v="persons"]', title: "Pick a figure", side: "left", before: tab("demo"), do: { action: "click", el: '#study [data-s="fig"][data-v="persons"]', wait: "#prov .phead b" }, done: "#prov .phead b", text: "Every figure in the study has a lineage in the Provenance bar. Next picks Persons." },
      { target: "#prov .pflow", title: "Lineage", side: "top", before: { action: "click", el: '#prov [data-p="toggle"]', unless: "#prov:not(.folded) .pflow", wait: "#prov .pflow" }, text: "From the source download at the top, through ingest and the KG, to the query and the result." },
      { target: "#prov", title: "Records", side: "top", text: "Click a box for its record: the triples about it, from the study graph and the KG." },
    ],
  },
  {
    id: "queries", title: "The queries that run", start: OPEN_YASI,
    steps: [
      { target: "#study .ssteps", title: "Steps", side: "left", before: { action: "click", el: '#study [data-s="steps"]', unless: '#study [data-s="steps"][aria-expanded="true"]', wait: "#study .ssteps" }, text: "Each step of the study is a stored sqlib query or rule set, with its time. A step's name opens it in sqlib, with the arguments it ran with." },
      { target: "#devbtn", title: "Developer controls", side: "left", text: "Shows the map engine, the data source, timings, and Queries: every stored query the page ran, with its parameters." },
    ],
  },
];

/** Fills the Tutorials menu (#tourbtn, #tourmenu) and starts the overview on a first load. */
export function wireTutorials() {
  const btn = document.getElementById("tourbtn")!, menu = document.getElementById("tourmenu")!;
  menu.innerHTML = [{ id: "overview", title: "Overview" }, ...TUTORIALS].map((t) => `<button type="button" role="menuitem" data-tut="${t.id}">${t.title}</button>`).join("");
  const show = (open: boolean) => { menu.hidden = !open; btn.setAttribute("aria-expanded", String(open)); };
  btn.addEventListener("click", () => show(menu.hidden));
  document.addEventListener("click", (e) => { if (!(e.target as Element).closest(".tourwrap")) show(false); });
  menu.addEventListener("click", (e) => {
    const id = (e.target as Element).closest<HTMLElement>("[data-tut]")?.dataset.tut;
    if (!id) return;
    show(false);
    endTour(false);
    const t = TUTORIALS.find((x) => x.id === id);
    if (t) void startTour(t.steps, tourKey(t.id, t.steps), t.start);
    else void startTour(OVERVIEW, tourKey("overview", OVERVIEW));
  });
  firstVisit("overview", OVERVIEW);
}

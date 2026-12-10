// A set of feature ids (fid) in one layer, held as sorted runs. No map SDK here, so another client
// (MapLibre) can reuse it. fids are Hilbert ranks, so the hits of one area form few long runs.

export class IdSet {
  /** Run starts and ends, inclusive, sorted, non-overlapping and non-adjacent: [a0, b0, a1, b1, ...]. */
  readonly runs: Uint32Array;
  readonly size: number;

  constructor(runs: Uint32Array) {
    this.runs = runs;
    let n = 0;
    for (let i = 0; i < runs.length; i += 2) n += runs[i + 1] - runs[i] + 1;
    this.size = n;
  }

  get runCount(): number {
    return this.runs.length / 2;
  }

  static empty(): IdSet {
    return new IdSet(new Uint32Array(0));
  }

  /** From fids in any order, with repeats. */
  static fromFids(fids: ArrayLike<number>): IdSet {
    const sorted = Uint32Array.from(fids).sort();
    const runs: number[] = [];
    for (let i = 0; i < sorted.length; i++) {
      const v = sorted[i];
      const last = runs.length - 1;
      if (last >= 0 && v <= runs[last] + 1) runs[last] = Math.max(runs[last], v);
      else runs.push(v, v);
    }
    return new IdSet(Uint32Array.from(runs));
  }

  /**
   * From a TSV body: one row per hit. The fid is the column named `fid` in a header row, or the
   * first column if there is no header. A row "a-b" or two columns "start end" under a header
   * `start\tend` is a run.
   */
  static fromTsv(text: string): IdSet {
    const lines = text.split("\n");
    let col = 0;
    let runCols: [number, number] | null = null;
    let first = 0;
    const head = lines[0]?.trim().split("\t").map((s) => s.replace(/^\?/, "").toLowerCase()) ?? [];
    if (head.length && head.some((h) => !/^\d+(-\d+)?$/.test(h))) {
      first = 1;
      const s = head.indexOf("start"), e = head.indexOf("end");
      if (s >= 0 && e >= 0) runCols = [s, e];
      else col = Math.max(0, head.indexOf("fid"));
    }
    const fids: number[] = [];
    const runs: number[] = [];
    for (let i = first; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const cells = line.split("\t");
      if (runCols) {
        runs.push(Number(cells[runCols[0]]), Number(cells[runCols[1]]));
        continue;
      }
      const cell = cells[col].replace(/^"|"(\^\^.*)?$/g, "");
      const dash = cell.indexOf("-", 1);
      if (dash > 0) runs.push(Number(cell.slice(0, dash)), Number(cell.slice(dash + 1)));
      else fids.push(Number(cell));
    }
    if (!runs.length) return IdSet.fromFids(fids);
    for (const f of fids) runs.push(f, f);
    return IdSet.fromRuns(runs);
  }

  /** From [a, b] pairs in any order, overlapping or not. */
  static fromRuns(pairs: ArrayLike<number>): IdSet {
    const idx = Array.from({ length: pairs.length / 2 }, (_, i) => i).sort((x, y) => pairs[2 * x] - pairs[2 * y]);
    const out: number[] = [];
    for (const i of idx) {
      const a = pairs[2 * i], b = pairs[2 * i + 1];
      const last = out.length - 1;
      if (last >= 0 && a <= out[last] + 1) out[last] = Math.max(out[last], b);
      else out.push(a, b);
    }
    return new IdSet(Uint32Array.from(out));
  }

  has(fid: number): boolean {
    let lo = 0, hi = this.runCount - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (fid < this.runs[2 * mid]) hi = mid - 1;
      else if (fid > this.runs[2 * mid + 1]) lo = mid + 1;
      else return true;
    }
    return false;
  }

  union(other: IdSet): IdSet {
    return IdSet.fromRuns([...this.runs, ...other.runs]);
  }

  /** Every fid, ascending. */
  *fids(): Generator<number> {
    for (let i = 0; i < this.runs.length; i += 2) for (let f = this.runs[i]; f <= this.runs[i + 1]; f++) yield f;
  }

  /** The set as one flat `field IN (...)` list of every fid. */
  toInList(field: string): string {
    return this.size ? `${field} IN (${[...this.fids()].join(",")})` : "1=0";
  }

  /**
   * The set as SQL-92 where clauses over `field`, each with at most `maxTerms` terms. Single ids are
   * grouped into IN lists of up to 500. One clause when it fits; several to apply one by one.
   */
  toWhere(field: string, maxTerms = Infinity): string[] {
    const terms: string[] = [];
    let singles: number[] = [];
    const flush = () => {
      if (singles.length === 1) terms.push(`${field} = ${singles[0]}`);
      else if (singles.length) terms.push(`${field} IN (${singles.join(",")})`);
      singles = [];
    };
    for (let i = 0; i < this.runs.length; i += 2) {
      const a = this.runs[i], b = this.runs[i + 1];
      if (a === b) {
        singles.push(a);
        if (singles.length >= 500) flush();
      } else if (b === a + 1) {
        singles.push(a, b);
        if (singles.length >= 500) flush();
      } else terms.push(`(${field} >= ${a} AND ${field} <= ${b})`);
    }
    flush();
    if (!terms.length) return ["1=0"];
    const out: string[] = [];
    for (let i = 0; i < terms.length; i += maxTerms) out.push(terms.slice(i, i + maxTerms).join(" OR "));
    return out;
  }
}

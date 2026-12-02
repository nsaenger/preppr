// Hybrid logical clock (README §2.13): wall-clock ms + counter + node id, encoded so that
// plain string comparison gives the global order. Survives clock skew and identical timestamps.

export interface Hlc {
  ms: number;
  counter: number;
  node: string;
}

const MS_WIDTH = 9; // base36 ms fits until the year 5188
const COUNTER_WIDTH = 4;

export const encodeHlc = (h: Hlc) =>
  `${h.ms.toString(36).padStart(MS_WIDTH, '0')}:${h.counter.toString(36).padStart(COUNTER_WIDTH, '0')}:${h.node}`;

export function decodeHlc(s: string): Hlc {
  const [ms, counter, node] = s.split(':');
  return { ms: parseInt(ms!, 36), counter: parseInt(counter!, 36), node: node! };
}

export class HlcClock {
  private last: Hlc;

  constructor(
    readonly node: string,
    private readonly now: () => number = Date.now,
  ) {
    this.last = { ms: 0, counter: 0, node };
  }

  /** Timestamp for a local event. */
  next(): string {
    const pt = this.now();
    this.last = pt > this.last.ms ? { ms: pt, counter: 0, node: this.node } : { ms: this.last.ms, counter: this.last.counter + 1, node: this.node };
    return encodeHlc(this.last);
  }

  /** Advances past a timestamp seen from another device or from storage. */
  observe(remote: string) {
    const r = decodeHlc(remote);
    const pt = this.now();
    const ms = Math.max(pt, this.last.ms, r.ms);
    const counter =
      ms === this.last.ms && ms === r.ms ? Math.max(this.last.counter, r.counter) + 1
      : ms === this.last.ms ? this.last.counter + 1
      : ms === r.ms ? r.counter + 1
      : 0;
    this.last = { ms, counter, node: this.node };
  }
}

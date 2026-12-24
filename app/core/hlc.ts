/** Hybrid logical clock. Stamps are fixed width, so plain string comparison orders them. */
export class Clock {
  private ms = 0;
  private n = 0;
  constructor(private readonly node: string, private readonly now: () => number = Date.now) {}

  next(): string {
    const t = this.now();
    if (t > this.ms) { this.ms = t; this.n = 0; } else if (this.n < 9999) this.n++; else { this.ms++; this.n = 0; }
    return `${String(this.ms).padStart(13, '0')}-${String(this.n).padStart(4, '0')}-${this.node}`;
  }

  /** Never fall behind a stamp we have seen, even when this device's clock is slow. */
  observe(stamp: string): void {
    const ms = Number(stamp.slice(0, 13)), n = Number(stamp.slice(14, 18));
    if (ms > this.ms || (ms === this.ms && n > this.n)) { this.ms = ms; this.n = n; }
  }
}

/** Runs `task` once, `delayMs` after the last call to `schedule()`. */
export class Debounced {
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly task: () => void, private readonly delayMs: number) {}

  schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; this.task(); }, this.delayMs);
  }
}

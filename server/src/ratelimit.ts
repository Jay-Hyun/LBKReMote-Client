export class FailureLimiter {
  private failures = new Map<string, number[]>();

  constructor(private maxFailures: number, private windowMs: number) {}

  private recent(ip: string, now: number): number[] {
    const list = (this.failures.get(ip) ?? []).filter((ts) => now - ts < this.windowMs);
    if (list.length) this.failures.set(ip, list);
    else this.failures.delete(ip);
    return list;
  }

  recordFailure(ip: string, now: number): void {
    const list = this.recent(ip, now);
    list.push(now);
    this.failures.set(ip, list);
  }

  isBlocked(ip: string, now: number): boolean {
    return this.recent(ip, now).length >= this.maxFailures;
  }
}

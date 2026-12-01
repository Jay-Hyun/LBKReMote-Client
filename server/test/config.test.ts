import { describe, it, expect } from 'vitest';
import { parseSessionTtlMs } from '../src/config.js';

describe('parseSessionTtlMs', () => {
  it('accepts a positive integer string', () => {
    expect(parseSessionTtlMs('1800000')).toBe(1_800_000);
  });
  it('defaults when unset', () => {
    expect(parseSessionTtlMs(undefined)).toBe(1_800_000);
  });
  it.each(['0', '-5', 'abc', 'NaN', '1.5', '', 'Infinity'])('throws for %j', (v) => {
    expect(() => parseSessionTtlMs(v)).toThrow(/SESSION_TTL_MS/);
  });
});

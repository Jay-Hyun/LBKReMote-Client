export type AgentTokens = Record<string, string>;

export function parseAgentTokens(raw: string | undefined): AgentTokens {
  const out: AgentTokens = {};
  if (!raw) return out;
  for (const pair of raw.split(',')) {
    const i = pair.indexOf(':');
    if (i <= 0) continue;
    const id = pair.slice(0, i).trim();
    const token = pair.slice(i + 1).trim();
    if (id && token) out[id] = token;
  }
  return out;
}

export function parseSessionTtlMs(raw: string | undefined): number {
  if (raw === undefined) return 1_800_000;
  const n = Number(raw);
  if (raw.trim() === '' || !Number.isFinite(n) || !Number.isInteger(n) || n <= 0) {
    throw new Error('SESSION_TTL_MS must be a positive integer (milliseconds)');
  }
  return n;
}

export const SESSION_TTL_MS = parseSessionTtlMs(process.env.SESSION_TTL_MS);
export const DB_PATH = process.env.DB_PATH ?? './data/app.db';
export const AGENT_TOKENS: AgentTokens = parseAgentTokens(process.env.AGENT_TOKENS);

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

export const SESSION_TTL_MS = Number(process.env.SESSION_TTL_MS ?? 1_800_000);
export const DB_PATH = process.env.DB_PATH ?? './data/app.db';
export const AGENT_TOKENS: AgentTokens = parseAgentTokens(process.env.AGENT_TOKENS);

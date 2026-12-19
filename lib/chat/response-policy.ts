/** Shared response budgets, independent of the selected AI provider. */
export const CHAT_RESPONSE_POLICIES = {
  // Prefer a reply within seconds; move away from a silent provider quickly.
  short: {totalMs: 45_000, firstTextMs: 8_000, maxTokens: 4096},
  // A single free-plan Vercel invocation cannot run for 10–15 minutes.
  // Leave twenty seconds for persistence before its five-minute hard limit.
  detailed: {totalMs: 280_000, firstTextMs: 60_000, maxTokens: 8192},
} as const;

export type ChatResponseMode = keyof typeof CHAT_RESPONSE_POLICIES;

/** A heuristic, not a promise about task difficulty or completion time. */
export function chatResponseMode(prompt: string): ChatResponseMode {
  return prompt.length >= 4000 || /\b(detailed|comprehensive|in.depth|in detail|step.by.step|full implementation|complete implementation|thorough)\b/i.test(prompt)
    ? 'detailed' : 'short';
}

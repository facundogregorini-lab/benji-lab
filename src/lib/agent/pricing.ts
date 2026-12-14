export interface Pricing {
  model: string;
  input: number; // USD / 1M tokens
  cachedInput: number;
  cacheWrite: number;
  output: number;
  source: string;
}

export interface Usage {
  input_tokens: number;
  cached_tokens: number;
  cache_write_tokens: number;
  output_tokens: number;
  reasoning_tokens: number;
}

/** Estimated token cost. Cached reads, writes and uncached input are mutually exclusive.
 * https://developers.openai.com/api/docs/guides/prompt-caching
 * Reasoning tokens are already included in output_tokens.
 */
export function costUsd(u: Usage, p: Pricing): number {
  const input = Math.max(0, u.input_tokens);
  const cached = Math.min(input, Math.max(0, u.cached_tokens));
  const written = Math.min(input - cached, Math.max(0, u.cache_write_tokens));
  const uncached = input - cached - written;
  return (uncached * p.input + cached * p.cachedInput + written * p.cacheWrite + u.output_tokens * p.output) / 1e6;
}

/** Conservative bound: every input token may be billed at the highest applicable input rate. */
export function worstCaseCallCost(estimatedInputTokens: number, maxOutputTokens: number, p: Pricing): number {
  return (estimatedInputTokens * Math.max(p.input, p.cachedInput, p.cacheWrite) + maxOutputTokens * p.output) / 1e6;
}

export const addUsage = (a: Usage, b: Usage): Usage => ({
  input_tokens: a.input_tokens + b.input_tokens,
  cached_tokens: a.cached_tokens + b.cached_tokens,
  cache_write_tokens: a.cache_write_tokens + b.cache_write_tokens,
  output_tokens: a.output_tokens + b.output_tokens,
  reasoning_tokens: a.reasoning_tokens + b.reasoning_tokens,
});

export const zeroUsage = (): Usage => ({ input_tokens: 0, cached_tokens: 0, cache_write_tokens: 0, output_tokens: 0, reasoning_tokens: 0 });


/** Conservative per-request ceiling: never spend more than the remaining run budget. */
export function affordableOutputTokens(inputCostUsd:number,remainingUsd:number,preferred:number,p:Pricing):number {
  if(!Number.isFinite(inputCostUsd)||!Number.isFinite(remainingUsd)||!Number.isFinite(p.output)||p.output<=0||remainingUsd<=inputCostUsd)return 0;
  const tokens=Math.min(preferred,Math.floor((remainingUsd-inputCostUsd)*1e6/p.output));
  return tokens>=1000?tokens:0;
}

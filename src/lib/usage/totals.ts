export interface UsageEventRow {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cost_usd?: number | string | null;
}

export interface ConversationTotals {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

/**
 * Sum input tokens, output tokens, and USD cost across all usage_events for a conversation.
 */
export function sumUsageEvents(
  events: UsageEventRow[] | null | undefined
): ConversationTotals {
  return (events ?? []).reduce(
    (acc, ev) => ({
      inputTokens: acc.inputTokens + Number(ev.input_tokens ?? 0),
      outputTokens: acc.outputTokens + Number(ev.output_tokens ?? 0),
      costUsd: Number((acc.costUsd + Number(ev.cost_usd ?? 0)).toFixed(8)),
    }),
    { inputTokens: 0, outputTokens: 0, costUsd: 0 }
  );
}

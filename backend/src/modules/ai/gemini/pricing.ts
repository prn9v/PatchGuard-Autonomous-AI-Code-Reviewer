import type { GeminiConfig } from '../../../config/configuration';

/** US dollars for a million tokens. */
interface Price {
  input: number;
  output: number;
}

interface ListPrice extends Price {
  /** The price applies from this day on (UTC). */
  from?: string;
  /** Other prices for prompts with more input tokens than this. */
  long?: Price & { above: number };
}

/**
 * Standard list prices of the paid tier, from https://ai.google.dev/gemini-api/docs/pricing,
 * read on 2026-12-27. Output includes thinking tokens. Update this table when Google changes
 * its prices, or set GEMINI_INPUT_PRICE and GEMINI_OUTPUT_PRICE.
 */
const LIST_PRICES: Record<string, ListPrice[]> = {
  'gemini-4-carbon': [{ input: 4, output: 20 }],
  'gemini-4-neon': [{ input: 3, output: 15 }],
  'gemini-4-hydrogen': [{ input: 1.5, output: 7.5 }],
  'gemini-3.8-flash': [
    { input: 0.75, output: 3.75 },
    { from: '2027-01-01', input: 1.5, output: 7.5 },
  ],
  'gemini-3.6-flash': [
    { input: 0.75, output: 3.75 },
    { from: '2027-01-01', input: 1.5, output: 7.5 },
  ],
  'gemini-3.5-flash-lite': [{ input: 0.3, output: 2.5 }],
  'gemini-3.1-pro-preview': [{ input: 2, output: 12, long: { above: 200_000, input: 4, output: 18 } }],
  'gemini-3.1-flash-lite': [{ input: 0.25, output: 1.5 }],
  'gemini-3-flash-preview': [{ input: 0.5, output: 3 }],
  'gemini-2.5-flash-lite': [{ input: 0.1, output: 0.4 }],
};

function priceOf(model: string, inputTokens: number, at: Date): Price | null {
  const day = at.toISOString().slice(0, 10);
  const price = LIST_PRICES[model.replace(/^models\//, '')]?.findLast(({ from }) => !from || from <= day);
  if (!price) return null;
  return price.long && inputTokens > price.long.above ? price.long : price;
}

/** What a request costs at list price. Null for a model whose price is not known: a guess would look like a fact. */
export function estimateCost(
  { inputTokens, outputTokens }: { inputTokens: number; outputTokens: number },
  { model, inputPrice, outputPrice }: Pick<GeminiConfig, 'model' | 'inputPrice' | 'outputPrice'>,
  at = new Date(),
): number | null {
  const price =
    inputPrice !== undefined && outputPrice !== undefined
      ? { input: inputPrice, output: outputPrice }
      : priceOf(model ?? '', inputTokens, at);
  return price && (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}

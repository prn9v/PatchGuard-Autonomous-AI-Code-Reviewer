import { estimateCost } from './pricing';

const million = { inputTokens: 1_000_000, outputTokens: 1_000_000 };

describe('estimateCost', () => {
  it('uses the list price of the day', () => {
    const cost = (day: string) => estimateCost(million, { model: 'gemini-3.8-flash' }, new Date(day));
    expect(cost('2026-12-31T23:59:59Z')).toBe(4.5);
    expect(cost('2027-01-01T00:00:00Z')).toBe(9);
  });

  it('uses the price for long prompts', () => {
    const cost = (inputTokens: number) => estimateCost({ inputTokens, outputTokens: 0 }, { model: 'models/gemini-3.1-pro-preview' });
    expect(cost(200_000)).toBeCloseTo(0.4);
    expect(cost(300_000)).toBeCloseTo(1.2);
  });

  it('prefers configured prices and never guesses', () => {
    expect(estimateCost(million, { model: 'new-model', inputPrice: 1, outputPrice: 2 })).toBe(3);
    expect(estimateCost(million, { model: 'new-model' })).toBeNull();
    expect(estimateCost(million, { model: 'new-model', inputPrice: 1 })).toBeNull();
  });
});

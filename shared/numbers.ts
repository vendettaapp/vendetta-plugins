export const formatCompact = (n: number): string =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M`
    : n >= 1e4 ? `${Math.round(n / 1e3)}k`
    : n >= 1e3 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}k`
    : String(n);

export const sum = (numbers: readonly number[]): number => numbers.reduce((total, n) => total + n, 0);

/** The number of votes for each score, from 10 to 1. */
export const scoreCounts = (getCount: (score: number) => unknown): { label: string; count: number }[] =>
  [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((score) => ({ label: String(score), count: Number(getCount(score) ?? 0) }));

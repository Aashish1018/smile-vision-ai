/** Rounds points to whole numbers that still add up to `total`, so what the page lists matches the score it shows. */
export function shares(points: number[], total: number): number[] {
  const sum = points.reduce((a, b) => a + b, 0);
  if (sum === 0) return points.map(() => 0);
  const exact = points.map((p) => (p / sum) * total);
  const whole = exact.map(Math.floor);
  const spare = total - whole.reduce((a, b) => a + b, 0);
  const next = exact.map((p, i) => ({ i, rest: p - whole[i] })).sort((a, b) => b.rest - a.rest);
  for (const { i } of next.slice(0, spare)) whole[i]++;
  return whole;
}

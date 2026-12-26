/** What an hour in the chair earns, for the sum below. */
export const HOUR = 3000;

/** What joining could bring a clinic: new patients, what they spend, and the hours it saves. */
export function growth(asking: number, percentComing: number, spend: number, hours: number) {
  const patients = Math.round((asking * percentComing) / 100);
  return { patients, year: (patients * spend + hours * HOUR) * 12 };
}

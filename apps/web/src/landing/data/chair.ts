/** What a clinic gets back when small visits are sorted from a scan: how many, the hours they took, and what those earn. */
export function freed(visits: number, percentSmall: number, minutes: number, hourEarns: number) {
  const sorted = (visits * percentSmall) / 100;
  const hours = (sorted * minutes) / 60;
  const month = hours * hourEarns;
  return { sorted, hours, month, year: month * 12 };
}

/** 12, or 12.5: never more than one decimal, and none that's zero. */
export const plain = (n: number) => String(Math.round(n * 10) / 10);

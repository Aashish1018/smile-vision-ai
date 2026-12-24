/** A bar chart made of the jaw's own teeth: they leave the gums and land on columns. In the jaw's millimetres. */
export interface ToothChart {
  /** The teeth that become columns, from left to right. All from the upper arch. */
  teeth: number[];
  /** Distance between columns, and how thick they are. */
  step: number;
  radius: number;
  /** Width of the crown on top. */
  crown: number;
  /** Where the columns start, and how much a full one adds. */
  floor: number;
  tall: number;
}

/** How far in front of the jaw the columns stand. */
export const CHART_Z = 13;

/** Twelve months, for the landing page's clinic view. */
export const MONTHS: ToothChart = {
  teeth: [16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26],
  step: 6.6, radius: 2.75, crown: 5.8, floor: -26, tall: 40,
};

/** The most columns that fit on a patient's stage. */
export const MOST_COLUMNS = 8;
/** One to eight columns, from the front teeth. `fitColumns` gives them their size. */
export const columnChart = (n: number): ToothChart => ({ teeth: frontTeeth(n), step: 15, radius: 5, crown: 10.6, floor: -26, tall: 36 });

/** The middle `n` upper teeth, from left to right. An odd number has one tooth in the middle. */
export function frontTeeth(n: number) {
  const row = [14, 13, 12, 11, 21, 22, 23, 24];
  const even = n + (n % 2);
  const middle = row.slice((row.length - even) / 2, (row.length + even) / 2);
  return n % 2 ? middle.filter((fdi) => fdi !== 21) : middle;
}

/** Shorter columns, further apart, where the room is wide and low, as on a phone. Room for the words is included. */
export function fitColumns(aspect: number, n: number) {
  const within = (value: number, least: number, most: number) => Math.max(least, Math.min(most, value));
  const slots = Math.max(5, n);
  const tall = within((15 * slots + 11) / aspect - 50, 12, 36 + (slots - 5) * 12);
  const height = tall + 50;
  const step = within((height * aspect - 11) / slots, 15, 26);
  return { tall, step, floor: -8 - tall / 2, width: step * slots + 11, height };
}

/** How far column `i` stands to the right of the middle. */
export const columnX = (chart: ToothChart, i: number) => (i - (chart.teeth.length - 1) / 2) * chart.step;

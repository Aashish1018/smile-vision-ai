/**
 * Mumbai prices in rupees, copied from the first demo clinic in services/api/knowledge/catalog.yaml: the
 * least expensive kind of each. prices.test.ts fails if the two ever differ.
 */
export type TreatmentId = "BONDING" | "ALIGNERS" | "VENEER";

export const MUMBAI: Record<TreatmentId, readonly [low: number, high: number]> = {
  BONDING: [5000, 5800],
  ALIGNERS: [60000, 70000],
  VENEER: [11600, 13500],
};

export const rupees = (amount: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);

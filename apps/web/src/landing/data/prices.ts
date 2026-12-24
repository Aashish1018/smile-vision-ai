/**
 * Mumbai prices in rupees, copied from the demo clinics in services/api/knowledge/catalog.yaml: the
 * lowest and highest across them. prices.test.ts fails if the two ever differ.
 */
export type TreatmentId = "BONDING" | "ALIGNERS" | "VENEER";

export const MUMBAI: Record<TreatmentId, readonly [low: number, high: number]> = {
  BONDING: [5000, 15000],
  ALIGNERS: [60000, 250000],
  VENEER: [11600, 30000],
};

export const rupees = (amount: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);

import { z } from "zod";

const quantity = z.number().int().min(0).max(10000000);
const cents = z.number().int().min(0).max(1000000000);
export const pricingTier = z.object({ through: quantity.nullable(), cents });
export const DEFAULT_TIERS = [
  { through: 50, cents: 400 }, { through: 80, cents: 350 },
  { through: 100, cents: 320 }, { through: 150, cents: 270 },
  { through: 200, cents: 250 }, { through: 500, cents: 220 },
  { through: 800, cents: 200 }, { through: null, cents: 170 },
];
export const tiersSchema = z.array(pricingTier).min(1).max(100).superRefine((rows, ctx) => {
  let previous = 0;
  rows.forEach((row, i) => {
    if (row.through === null ? i !== rows.length - 1 : row.through <= previous || i === rows.length - 1) {
      ctx.addIssue({ code: "custom", message: "Faixas crescentes, sem sobreposição; última faixa sem limite.", path: [i] });
    }
    if (row.through !== null) previous = row.through;
  });
});
export const contractSchema = z.object({
  mode: z.enum(["base_extras", "tier_all", "progressive", "fixed_unit", "fixed_monthly"]),
  baseVehicles: quantity, baseCents: cents, minimumCents: cents, unitCents: cents,
  chipMode: z.enum(["linked", "manual"]), chipCents: cents, manualChipCount: quantity,
  tiers: tiersSchema,
});
export type Contract = z.infer<typeof contractSchema>;
export function defaultContract(): Contract {
  return { mode: "base_extras", baseVehicles: 50, baseCents: 20000, minimumCents: 20000,
    unitCents: 400, chipMode: "linked", chipCents: 0, manualChipCount: 0,
    tiers: DEFAULT_TIERS.map(t => ({ ...t })) };
}
export const billingInputSchema = z.object({
  contract: contractSchema, vehicles: quantity, linkedBillableChips: quantity,
  recurring: z.array(z.object({ quantity, cents })).max(1000),
  extrasCents: cents, discountCents: cents,
});
export type BillingInput = z.infer<typeof billingInputSchema>;
export function calculateBilling(raw: BillingInput) {
  const { contract: c, vehicles, linkedBillableChips, recurring, extrasCents, discountCents } = billingInputSchema.parse(raw);
  let vehicleSubtotal = 0;
  switch (c.mode) {
    case "base_extras": vehicleSubtotal = c.baseCents + Math.max(0, vehicles - c.baseVehicles) * c.unitCents; break;
    case "fixed_monthly": vehicleSubtotal = c.baseCents; break;
    case "fixed_unit": vehicleSubtotal = vehicles * c.unitCents; break;
    case "tier_all": vehicleSubtotal = vehicles * c.tiers.find(t => t.through === null || vehicles <= t.through)!.cents; break;
    case "progressive": {
      let previous = 0;
      for (const tier of c.tiers) {
        const end = Math.min(vehicles, tier.through ?? vehicles);
        vehicleSubtotal += Math.max(0, end - previous) * tier.cents;
        if (end === vehicles) break;
        previous = end;
      }
      break;
    }
  }
  const vehicleCents = Math.max(c.minimumCents, vehicleSubtotal);
  const chipCount = c.chipMode === "linked" ? linkedBillableChips : c.manualChipCount;
  const chipTotalCents = chipCount * c.chipCents;
  const serviceCents = recurring.reduce((sum, item) => sum + item.quantity * item.cents, 0);
  const grossCents = vehicleCents + chipTotalCents + serviceCents + extrasCents;
  if (!Number.isSafeInteger(grossCents)) throw new Error("Valor excede limite de cálculo.");
  return { vehicles, chipCount, vehicleCents, chipTotalCents, serviceCents, extrasCents,
    discountCents, grossCents, totalCents: Math.max(0, grossCents - discountCents),
    excessCreditCents: Math.max(0, discountCents - grossCents) };
}

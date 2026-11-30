import { describe, expect, it } from "vitest";
import { calculateBilling, defaultContract, contractSchema, type BillingInput } from "@/lib/reseller-rules";
const input = (): BillingInput => ({ contract: defaultContract(), vehicles: 50, linkedBillableChips: 0, recurring: [], extrasCents: 0, discountCents: 0 });
describe("revendedores — cobrança em centavos", () => {
  it("preserva base de 400 e soma 20 excedentes, chips e módulos", () => {
    const x = input(); Object.assign(x.contract, { baseVehicles:400, baseCents:88000, unitCents:220, chipCents:500 });
    Object.assign(x, { vehicles:420, linkedBillableChips:20, recurring:[{ quantity:1,cents:5000 }] });
    expect(calculateBilling(x).totalCents).toBe(107400);
  });
  it("mínimo cobre apenas veículos", () => {
    const x=input(); Object.assign(x.contract,{mode:"tier_all",chipCents:500}); x.vehicles=0; x.linkedBillableChips=2;
    expect(calculateBilling(x).totalCents).toBe(21000);
  });
  it("faixas não se sobrepõem e 500/501 têm preços definidos", () => {
    const x=input(); x.contract.mode="tier_all"; x.vehicles=500;
    expect(calculateBilling(x).vehicleCents).toBe(110000);
    x.vehicles=501; expect(calculateBilling(x).vehicleCents).toBe(100200);
  });
  it("progressivo não diminui valor ao aumentar quantidade", () => {
    const x=input(); x.contract.mode="progressive"; x.vehicles=200;
    const before=calculateBilling(x).vehicleCents; x.vehicles=201;
    expect(calculateBilling(x).vehicleCents-before).toBe(220);
  });
  it("preço personalizado não altera outro contrato", () => {
    const a=defaultContract(), b=defaultContract(); a.tiers[0]!.cents=900;
    expect(b.tiers[0]!.cents).toBe(400);
  });
  it("aceita quantidade manual e preço de chip independente", () => {
    const x=input(); Object.assign(x.contract,{chipMode:"manual",manualChipCount:7,chipCents:650}); x.linkedBillableChips=99;
    expect(calculateBilling(x).chipTotalCents).toBe(4550);
  });
  it("rejeita faixas inválidas e quantidades negativas", () => {
    const x=input(); x.contract.tiers=[{through:50,cents:400},{through:40,cents:350},{through:null,cents:100}];
    expect(contractSchema.safeParse(x.contract).success).toBe(false);
    expect(()=>calculateBilling({...input(),vehicles:-1})).toThrow();
  });
  it("desconto acima da cobrança preserva crédito excedente", () => {
    const x=input(); x.discountCents=25000;
    expect(calculateBilling(x)).toMatchObject({totalCents:0,excessCreditCents:5000});
  });
  it("mensalidade fixa e preço unitário fixo", () => {
    const x=input(); Object.assign(x.contract,{mode:"fixed_monthly",baseCents:65000}); x.vehicles=400;
    expect(calculateBilling(x).vehicleCents).toBe(65000);
    Object.assign(x.contract,{mode:"fixed_unit",unitCents:225});
    expect(calculateBilling(x).vehicleCents).toBe(90000);
  });
});

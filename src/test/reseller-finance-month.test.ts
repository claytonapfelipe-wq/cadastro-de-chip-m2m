import {expect,it} from "vitest";
import {chargeBalance,monthEnd} from "@/lib/reseller-finance-rules";

it("separa atrasos, vencimentos de hoje, baixas parciais e cancelamentos",()=>{
 expect(chargeBalance([
   {total_cents:1000,paid_cents:350,due_date:"2026-12-01"},
   {amount_cents:500,paid_cents:null,due_date:"2026-12-02"},
   {total_cents:700,paid_cents:0,due_date:"2026-11-30",status:"cancelada"},
   {amount_cents:200,paid_cents:250,due_date:"2026-12-01"},
 ],"2026-12-02")).toEqual({total:1700,paid:550,overdue:650,lateCount:1});
});
it("limita as parcelas à competência, inclusive ano bissexto",()=>{
 expect(monthEnd("2028-02")).toBe("2028-02-29");
 expect(monthEnd("2026-02")).toBe("2026-02-28");
 expect(monthEnd("2026-12")).toBe("2026-12-31");
 expect(monthEnd("2026-04")).toBe("2026-04-30");
});

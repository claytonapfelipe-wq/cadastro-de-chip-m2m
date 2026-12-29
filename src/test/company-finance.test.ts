import {it,expect} from "vitest";
import {consolidate,companyFinanceSchema} from "@/lib/company-finance";

const base=companyFinanceSchema.parse({
  customers:2,chips:2,tags:1,trackers:2,active:5,cost:5000,free:1,freeCost:1000,
  freeWithTracker:1,missingCost:0,missingPrice:0,chipRevenue:3500,tagRevenue:990,
  cancel:1500,resume:1000,missingFees:0,pendingCancel:1,pendingResume:1,
  issued:2000,manual:300,installments:200,received:500,forecast:2000,
});
it("inclui estoque e recebimentos uma única vez e separa pendências",()=>{
 const t=consolidate(base);
 expect(t).toMatchObject({registered:2500,revenue:8990,expenses:7500,balance:1490,incomplete:true});
 expect(consolidate({...base,received:2500,pendingCancel:10})).toEqual(t);
 expect(consolidate({...base,forecast:0,issued:4000}).revenue).toBe(t.revenue);
});
it("sinaliza base incompleta e não divide por receita zero",()=>{
 const t=consolidate({...base,free:0,missingCost:1,chipRevenue:0,tagRevenue:0,forecast:0,issued:0,manual:0,installments:0,received:0});
 expect(t.margin).toBeNull();
 expect(t.incomplete).toBe(true);
 expect(companyFinanceSchema.safeParse({...base,tagRevenue:undefined}).success).toBe(false);
});

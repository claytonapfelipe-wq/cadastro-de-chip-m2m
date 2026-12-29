import { expect,it } from "vitest";
import {confirmedMovementSchema,fleetComparison} from "@/lib/reseller-contracts";

it("separa o saldo calculado da fatura anterior",()=>{
  expect(fleetComparison(147,5,0,142)).toEqual({opening:142,previous:142,change:5,mismatch:false});
  expect(fleetComparison(147,5,0,140)).toEqual({opening:142,previous:140,change:7,mismatch:true});
});
it("preserva a fatura zerada e calcula o saldo sem fatura",()=>{
  expect(fleetComparison(4,1,2,0)).toEqual({opening:5,previous:0,change:4,mismatch:true});
  expect(fleetComparison(4,1,2,null)).toEqual({opening:5,previous:5,change:-1,mismatch:false});
});
it("exige o saldo revisado e uma quantidade inteira positiva",()=>{
  const data={reseller:"22222222-2222-4222-8222-222222222222",kind:"entrada",competence:"2030-12",quantity:1,expected:0};
  expect(confirmedMovementSchema.safeParse(data).success).toBe(true);
  for(const patch of [{expected:undefined},{expected:-1},{quantity:1.5},{quantity:0}]){
    expect(confirmedMovementSchema.safeParse({...data,...patch}).success).toBe(false);
  }
});

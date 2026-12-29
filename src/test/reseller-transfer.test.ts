import {expect,it} from "vitest";
import {matchesLine,transferLineSchema} from "@/lib/reseller-contracts";

const chip={id:"11111111-1111-4111-8111-111111111111",iccid:"00001234567890000000",msisdn:"5541999991234",status:"ativo",imei:"867888001234567",vehicle_plate:"ABC1D23",vehicle_model:"S10"};
it("busca por linha formatada, placa, IMEI, modelo e ICCID sem perder zeros",()=>{
 for(const term of ["(41) 99999-1234","abc-1d23","867888","s10","00001234"]) expect(matchesLine(chip,term)).toBe(true);
 expect(matchesLine(chip,"---")).toBe(false);
 expect(matchesLine(chip,"555555")).toBe(false);
});
it("exige origem e destino distintos, revisão válida e preço explícito",()=>{
 const data={chip:chip.id,source:"22222222-2222-4222-8222-222222222222",target:"33333333-3333-4333-8333-333333333333",rate:1390,revision:4};
 expect(transferLineSchema.safeParse(data).success).toBe(true);
 for(const change of [{target:data.source},{revision:0},{rate:undefined},{rate:-1}]){
   expect(transferLineSchema.safeParse({...data,...change}).success).toBe(false);
 }
});

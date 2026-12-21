import { describe,expect,it } from "vitest";
import {
 registrarCobrancaInternaSchema,quitarCobrancaInternaSchema
} from "@/lib/reseller-manual-charges-rules";
const reseller="550e8400-e29b-41d4-a716-446655440000";
describe("registro interno e baixa de cobrança de revendedor",()=>{
 it("valida o lançamento de cobrança manual",()=>{
  const d={reseller,competence:"2026-12",description:"Mensalidade rastreamento 15 veículos",
   amount_cents:52500,due_date:"2026-12-25",reference:"FAT-025",notes:""};
  expect(registrarCobrancaInternaSchema.safeParse(d).success).toBe(true);
  expect(registrarCobrancaInternaSchema.safeParse({...d,amount_cents:0}).success).toBe(false);
  expect(registrarCobrancaInternaSchema.safeParse({...d,description:"  "}).success).toBe(false);
 });
 it("exige ID para confirmar pagamento",()=>{
  expect(quitarCobrancaInternaSchema.safeParse({charge:reseller,notes:""}).success).toBe(true);
  expect(quitarCobrancaInternaSchema.safeParse({charge:"",notes:""}).success).toBe(false);
 });
});

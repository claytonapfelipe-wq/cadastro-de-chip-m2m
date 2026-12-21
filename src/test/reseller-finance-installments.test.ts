import { describe,expect,it } from "vitest";
import { novoCarneSchema,pagarParcelaSchema } from "@/lib/reseller-finance-rules";
import { novaOrdemSchema } from "@/lib/reseller-order-rules";
const id="550e8400-e29b-41d4-a716-446655440000";
describe("financeiro revendedores",()=>{
 it("aceita periodicidades semanal, quinzenal e mensal",()=>{
  for(const cadence of ["semanal","quinzenal","mensal"] as const)
    expect(novoCarneSchema.safeParse({reseller:id,kind:"servico",description:"Instalação de rastreador",
      notes:"",cadence,total_cents:25000,installments_count:5,first_due_date:"2027-01-10"}).success).toBe(true);
 });
 it("rejeita quantidade de parcelas ou valor inválidos",()=>{
  expect(novoCarneSchema.safeParse({reseller:id,kind:"produto",description:"Kit",
    cadence:"mensal",total_cents:-100,installments_count:0,first_due_date:"2027-01-10"}).success).toBe(false);
 });
 it("exige valor positivo ao baixar uma parcela",()=>{
  expect(pagarParcelaSchema.safeParse({installment:id,amount_cents:0}).success).toBe(false);
 });
 it("ordem de serviço exige descrição e itens discriminados",()=>{
  expect(novaOrdemSchema.safeParse({reseller:id,date:"2027-01-05",title:"Instalação e programação",
    location:"Araucária",technician:"",notes:"",items:[{description:"Programação do J16 4G",quantity:2,unit_cents:4500}]}).success).toBe(true);
  expect(novaOrdemSchema.safeParse({reseller:id,date:"2027-01-05",title:"Instalação e programação",
    location:"",technician:"",notes:"",items:[]}).success).toBe(false);
 });
});

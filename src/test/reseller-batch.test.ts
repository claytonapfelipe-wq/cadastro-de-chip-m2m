import {expect,it} from "vitest";
import {invoiceBalances} from "@/lib/reseller-contracts";

it("exclui canceladas e desconta valores já recebidos do saldo aberto",()=>{
  expect(invoiceBalances([
    {status:"cancelada",total_cents:20000,paid_cents:null},
    {status:"aberta",total_cents:11000,paid_cents:3000},
    {status:"paga",total_cents:2300,paid_cents:2300},
  ])).toEqual({total:13300,aberto:8000});
});

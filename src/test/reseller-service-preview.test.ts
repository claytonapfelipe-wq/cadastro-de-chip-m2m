import {expect,it} from "vitest";
import {installmentPreview} from "@/lib/reseller-finance-rules";

it("conserva os centavos na última parcela",()=>{
  expect(installmentPreview("100,00",3)).toEqual({cents:10000,regular:3333,last:3334});
  expect(installmentPreview("0.59",1)).toEqual({cents:59,regular:59,last:59});
  for(let n=1;n<=60;n++){
    const result=installmentPreview("123,45",n)!;
    expect(result.regular*(n-1)+result.last).toBe(12345);
  }
});
it("recusa parcelas zeradas, fracionadas e formatos inválidos",()=>{
  expect(installmentPreview("0,02",3)).toBeNull();
  expect(installmentPreview("1,111",1)).toBeNull();
  expect(installmentPreview("5",2.5)).toBeNull();
  expect(installmentPreview("1e3",1)).toBeNull();
});

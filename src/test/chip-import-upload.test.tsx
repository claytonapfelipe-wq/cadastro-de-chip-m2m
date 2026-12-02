import {describe,it,expect,vi} from "vitest";
import {render,screen,fireEvent,waitFor} from "@testing-library/react";
import {ChipImportUpload,validateChipUpload,formatChipFileSize} from "@/components/app/ChipImportUpload";
import {IMPORT_LIMITS} from "@/lib/import-rules";
vi.mock("@/lib/spreadsheet-import",()=>({readImportFile:vi.fn(async()=>({sheets:[{name:"CSV",grid:[[{kind:"text",value:"ICCID"}],[{kind:"text",value:"00123"}]]}]}))}));
function csv(name="estoque.csv"){
 const f=new File(["ICCID\n00123"],name,{type:"text/csv"});
 Object.defineProperty(f,"arrayBuffer",{value:async()=>new TextEncoder().encode("ICCID\n00123").buffer});
 return f;
}
describe("Upload de chips",()=>{
 it("aceita XLSX e CSV e o limite exato",()=>{
  expect(()=>validateChipUpload({name:"ESTOQUE.XLSX",size:IMPORT_LIMITS.bytes,type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"})).not.toThrow();
  expect(()=>validateChipUpload({name:"estoque.csv",size:1,type:""})).not.toThrow();
 });
 it("rejeita extensão, MIME, vazio e excesso de tamanho",()=>{
  expect(()=>validateChipUpload({name:"estoque.xls",size:1,type:""})).toThrow("Formato inválido");
  expect(()=>validateChipUpload({name:"estoque.csv",size:1,type:"image/png"})).toThrow("tipo do arquivo");
  expect(()=>validateChipUpload({name:"estoque.csv",size:0,type:""})).toThrow("vazio");
  expect(()=>validateChipUpload({name:"estoque.csv",size:IMPORT_LIMITS.bytes+1,type:""})).toThrow("10 MB");
 });
 it("formata tamanho",()=>expect(formatChipFileSize(1024)).toBe("1 KB"));
 it("seleciona, mostra metadados e remove o arquivo",async()=>{
  const onSelection=vi.fn();
  render(<ChipImportUpload onSelection={onSelection}/>);
  fireEvent.change(screen.getByLabelText("Arquivo para importação de chips"),{target:{files:[csv()]}});
  await screen.findByText("estoque.csv");
  expect(screen.getByText(/Tamanho:/)).toBeTruthy();
  expect(screen.getByText(/Selecionado em:/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Remover arquivo"}));
  expect(screen.queryByText("estoque.csv")).toBeNull();
  expect(onSelection).toHaveBeenLastCalledWith(null);
 });
 it("aceita arrastar e soltar",async()=>{
  const onSelection=vi.fn();
  render(<ChipImportUpload onSelection={onSelection}/>);
  const zone=screen.getByText("Arraste e solte seu arquivo aqui").parentElement!;
  fireEvent.drop(zone,{dataTransfer:{files:[csv("arrastado.csv")]}});
  await screen.findByText("arrastado.csv");
  expect(onSelection).toHaveBeenLastCalledWith(expect.objectContaining({file:expect.objectContaining({name:"arrastado.csv"})}));
 });
 it("exibe erro e não mantém seleção inválida",async()=>{
  const onSelection=vi.fn();
  render(<ChipImportUpload onSelection={onSelection}/>);
  fireEvent.change(screen.getByLabelText("Arquivo para importação de chips"),{target:{files:[new File(["x"],"arquivo.pdf",{type:"application/pdf"})]}});
  await waitFor(()=>expect(screen.getByText(/Formato inválido/)).toBeTruthy());
  expect(onSelection).toHaveBeenLastCalledWith(null);
 });
});

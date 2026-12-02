import {useState} from "react";
import {ArrowLeft,ArrowRight,Columns3,RefreshCw} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Alert,AlertDescription} from "@/components/ui/alert";
import {Select,SelectTrigger,SelectValue,SelectContent,SelectItem} from "@/components/ui/select";
import type {ImportGrid} from "@/lib/import-rules";
import {CHIP_MAPPING_FIELDS,detectChipMapping,mapChipColumn,validateChipMapping,chipColumnLabel,chipMappingSamples,type ChipColumnMapping,type ChipMappingField} from "@/lib/chip-import-mapping";

export function ChipImportMapping({book,disabled=false}:{book:ImportGrid;disabled?:boolean}){
 const [sheet,setSheet]=useState(0),[headerRow,setHeaderRow]=useState(1);
 const [mapping,setMapping]=useState<ChipColumnMapping>(()=>detectChipMapping(book.sheets[0]?.grid[0]??[]));
 const [preview,setPreview]=useState(false);
 const grid=book.sheets[sheet]?.grid??[],header=grid[headerRow-1]??[];
 const errors=validateChipMapping(header,mapping);
 const samples=preview?chipMappingSamples(grid,headerRow,mapping):[];
 const mapped=CHIP_MAPPING_FIELDS.filter(([key])=>mapping[key]!==undefined);
 function changeSource(s:number,h:number){
  setSheet(s);setHeaderRow(h);setMapping(detectChipMapping(book.sheets[s]?.grid[h-1]??[]));setPreview(false);
 }
 return <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6" aria-labelledby="mapping-title">
  <div className="flex items-start gap-3"><Columns3 aria-hidden="true" className="mt-1 h-5 w-5 text-primary"/><div>
   <h3 id="mapping-title" className="font-semibold">Etapa 2 — Mapeamento de colunas</h3>
   <p className="text-sm text-muted-foreground">Associe cada coluna da planilha a um campo do sistema. Os campos com * são obrigatórios.</p>
  </div></div>
  {preview?<div className="space-y-4">
   <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">Prévia do mapeamento</h4><Button type="button" variant="outline" disabled={disabled} onClick={()=>setPreview(false)}><ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true"/>Voltar ao mapeamento</Button></div>
   <p className="text-sm text-muted-foreground">Amostra das primeiras cinco linhas não vazias. Os valores ainda não foram validados pelo sistema.</p>
   <div className="overflow-x-auto rounded-lg border"><table className="w-full text-left text-sm"><thead className="bg-muted"><tr><th scope="col" className="p-3">Linha</th>{mapped.map(([field,label])=><th key={field} scope="col" className="whitespace-nowrap p-3">{label}</th>)}</tr></thead><tbody>
    {samples.map(row=><tr key={row.row} className="border-t"><td className="p-3">{row.row}</td>{row.values.map(v=><td key={v.key} className="max-w-64 break-all p-3">{v.value||"—"}</td>)}</tr>)}
   </tbody></table></div>
   {!samples.length&&<p className="text-sm text-muted-foreground">Nenhuma linha de dados encontrada.</p>}
   <Alert><AlertDescription>Prévia local de conferência. A validação e a gravação com as novas RPCs serão integradas na próxima etapa. Nenhum chip foi cadastrado.</AlertDescription></Alert>
  </div>:<>
   <div className="grid gap-4 sm:grid-cols-2">
    <div className="space-y-1"><Label>Aba da planilha</Label><Select value={String(sheet)} disabled={disabled} onValueChange={v=>changeSource(Number(v),1)}><SelectTrigger aria-label="Aba da planilha"><SelectValue/></SelectTrigger><SelectContent>{book.sheets.map((s,i)=><SelectItem value={String(i)} key={i}>{s.name}</SelectItem>)}</SelectContent></Select></div>
    <div className="space-y-1"><Label htmlFor="chip-mapping-header">Linha do cabeçalho</Label><Input id="chip-mapping-header" type="number" min={1} max={Math.max(1,grid.length)} value={headerRow} disabled={disabled} onChange={e=>changeSource(sheet,Math.min(Math.max(1,grid.length),Math.max(1,Math.trunc(Number(e.target.value)||1))))}/></div>
   </div>
   <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-medium">{header.length} colunas detectadas · {mapped.length} mapeadas · {header.length-mapped.length} ignoradas</p><Button type="button" variant="outline" size="sm" disabled={disabled} onClick={()=>setMapping(detectChipMapping(header))}><RefreshCw className="mr-2 h-4 w-4" aria-hidden="true"/>Detectar automaticamente</Button></div>
   <div className="divide-y rounded-lg border">
    {header.map((cell,index)=>{
     const field=CHIP_MAPPING_FIELDS.find(([key])=>mapping[key]===index)?.[0]??"ignore";
     const sample=grid.slice(headerRow,headerRow+5).map(row=>row[index]).find(c=>c&&String(c.value??"").trim());
     const label=chipColumnLabel(cell,index);
     return <div key={index} className="grid items-center gap-2 p-3 sm:grid-cols-2">
      <div className="min-w-0"><p className="break-all text-sm font-medium">{index+1}. {label}</p><p className="truncate text-xs text-muted-foreground">Exemplo: {sample?.kind==="formula"?"[Fórmula]":sample?.kind==="error"?"[Erro]":String(sample?.formatted??sample?.value??"—")}</p></div>
      <Select value={field} disabled={disabled} onValueChange={v=>setMapping(old=>mapChipColumn(old,index,v as ChipMappingField|"ignore"))}>
       <SelectTrigger aria-label={"Mapear coluna "+(index+1)+": "+label}><SelectValue/></SelectTrigger>
       <SelectContent><SelectItem value="ignore">Ignorar coluna</SelectItem>{CHIP_MAPPING_FIELDS.map(([key,name,required])=><SelectItem key={key} value={key} disabled={mapping[key]!==undefined&&mapping[key]!==index}>{name}{required?" *":""}</SelectItem>)}</SelectContent>
      </Select>
     </div>;
    })}
   </div>
   {errors.length>0&&<Alert variant="destructive"><AlertDescription><p className="font-medium">Complete o mapeamento obrigatório:</p><ul className="list-disc pl-5">{errors.map(error=><li key={error}>{error}</li>)}</ul></AlertDescription></Alert>}
   <div className="flex justify-end"><Button type="button" disabled={disabled||errors.length>0} onClick={()=>{if(!validateChipMapping(header,mapping).length)setPreview(true);}}>Avançar para Prévia<ArrowRight className="ml-2 h-4 w-4" aria-hidden="true"/></Button></div>
  </>}
 </section>;
}

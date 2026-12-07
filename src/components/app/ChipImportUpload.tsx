import {useRef,useState,type DragEvent} from "react";
import {FileSpreadsheet,UploadCloud,Trash2,Loader2} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Alert,AlertDescription} from "@/components/ui/alert";
import {IMPORT_LIMITS,type ImportGrid} from "@/lib/import-rules";
import {readImportFile} from "@/lib/spreadsheet-import";

export const ACCEPT_CHIP_FILES=".xlsx,.csv";
const xlsxMime=["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","application/zip","application/x-zip-compressed"];
const csvMime=["text/csv","text/plain","application/csv","text/x-csv","application/vnd.ms-excel","text/comma-separated-values"];
export function validateChipUpload(file:Pick<File,"name"|"size"|"type">):void {
 const ext=file.name.split(".").pop()?.toLowerCase();
 if(!/\.(xlsx|csv)$/i.test(file.name))throw new Error("Formato inválido. Selecione um arquivo XLSX ou CSV.");
 if(file.size===0)throw new Error("O arquivo está vazio. Selecione uma planilha com dados.");
 if(file.size>IMPORT_LIMITS.bytes)throw new Error("O arquivo excede o limite de 10 MB.");
 const mime=file.type.toLowerCase();
 if(mime&&mime!=="application/octet-stream"&&!(ext==="xlsx"?xlsxMime:csvMime).includes(mime))throw new Error("O tipo do arquivo não corresponde à extensão XLSX ou CSV.");
}
export function formatChipFileSize(bytes:number):string {
 const n=new Intl.NumberFormat("pt-BR",{maximumFractionDigits:2});
 return bytes<1024?n.format(bytes)+" B":bytes<1024*1024?n.format(bytes/1024)+" KB":n.format(bytes/(1024*1024))+" MB";
}
export async function parseChipUpload(file:File):Promise<ImportGrid>{
 validateChipUpload(file);
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(/\.xlsx$/i.test(file.name)){
  if(bytes[0]!==0x50||bytes[1]!==0x4b||bytes[2]!==3||bytes[3]!==4)throw new Error("O conteúdo não corresponde a uma planilha XLSX válida.");
 }else{
  // CSV não tem assinatura fixa. Recusar binários e texto UTF-8 inválido.
  if(bytes.includes(0))throw new Error("O conteúdo não corresponde a um CSV de texto válido.");
  try{new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{throw new Error("CSV inválido. Salve o arquivo com codificação UTF-8.");}
 }
 const book=await readImportFile(file);
 if(!book.sheets.some(s=>s.grid.some(row=>row.some(c=>c.value!=null&&String(c.value).trim()!==""))))throw new Error("A planilha está vazia. Inclua um cabeçalho e os dados.");
 return book;
}
export type ChipUploadSelection={file:File;uploadedAt:Date;book:ImportGrid};
type Props={disabled?:boolean;onSelection:(selection:ChipUploadSelection|null)=>void;onReadingChange?:(reading:boolean)=>void};
export function ChipImportUpload({disabled=false,onSelection,onReadingChange}:Props){
 const input=useRef<HTMLInputElement>(null),lock=useRef(false),depth=useRef(0);
 const [selection,setSelection]=useState<ChipUploadSelection|null>(null),[reading,setReading]=useState(false),[dragging,setDragging]=useState(false),[error,setError]=useState("");
 const blocked=disabled||reading;
 function clear(){
  setSelection(null);setError("");onSelection(null);
  if(input.current)input.current.value="";
 }
 async function choose(files:FileList|File[]){
  if(disabled||lock.current||!files.length)return;
  clear();
  if(files.length!==1){setError("Selecione apenas um arquivo por vez.");return;}
  const file=files[0]!;
  lock.current=true;setReading(true);onReadingChange?.(true);
  try{
   const book=await parseChipUpload(file);
   const next={file,uploadedAt:new Date(),book};
   setSelection(next);onSelection(next);
  }catch(e){setError(e instanceof Error?e.message:"Não foi possível ler o arquivo. Verifique o formato e tente novamente.");}
  finally{lock.current=false;setReading(false);onReadingChange?.(false);}
 }
 function drop(e:DragEvent<HTMLDivElement>){
  e.preventDefault();depth.current=0;setDragging(false);
  if(!blocked)void choose(e.dataTransfer.files);
 }
 return <div className="space-y-3">
  <div className={"rounded-xl border-2 border-dashed p-5 text-center transition-colors sm:p-8 "+(dragging?"border-primary bg-primary/5":"border-border bg-muted/20")+(blocked?" opacity-70":"")}
   onDragEnter={e=>{e.preventDefault();if(!blocked){depth.current++;setDragging(true);}}}
   onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect=blocked?"none":"copy";}}
   onDragLeave={e=>{e.preventDefault();depth.current=Math.max(0,depth.current-1);if(!depth.current)setDragging(false);}}
   onDrop={drop} aria-busy={reading}>
   <input ref={input} id="import-file" type="file" accept={ACCEPT_CHIP_FILES} className="sr-only" tabIndex={-1} aria-label="Arquivo para importação de chips" disabled={blocked} onChange={e=>{const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value="";void choose(files);}}/>
   {reading?<Loader2 aria-hidden="true" className="mx-auto mb-3 h-9 w-9 animate-spin text-primary"/>:<UploadCloud aria-hidden="true" className="mx-auto mb-3 h-9 w-9 text-primary"/>}
   <p className="font-semibold">{reading?"Lendo arquivo…":"Arraste e solte seu arquivo aqui"}</p>
   <p className="mt-1 text-sm text-muted-foreground">XLSX ou CSV · até 10 MB</p>
   <Button type="button" variant="outline" className="mt-4" disabled={blocked} onClick={()=>input.current?.click()}>{selection?"Trocar arquivo":"Selecionar arquivo"}</Button>
  </div>
  {error&&<Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
  {selection&&<div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4" aria-live="polite">
   <FileSpreadsheet aria-hidden="true" className="h-8 w-8 shrink-0 text-primary"/>
   <div className="min-w-0 flex-1">
    <p className="break-all text-sm font-semibold">{selection.file.name}</p>
    <p className="text-xs text-muted-foreground">Tamanho: {formatChipFileSize(selection.file.size)}</p>
    <p className="text-xs text-muted-foreground">Selecionado em: <time dateTime={selection.uploadedAt.toISOString()}>{new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"short",timeZone:"America/Sao_Paulo"}).format(selection.uploadedAt)}</time></p>
   </div>
   <Button type="button" variant="outline" size="sm" disabled={blocked} onClick={clear}><Trash2 aria-hidden="true" className="mr-1 h-4 w-4"/>Remover arquivo</Button>
  </div>}
  <p className="text-xs text-muted-foreground">O arquivo é lido no navegador. Nenhum chip é cadastrado ao selecionar um arquivo.</p>
 </div>;
}

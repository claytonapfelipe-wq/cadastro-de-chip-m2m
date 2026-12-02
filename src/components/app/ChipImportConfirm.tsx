import {useState,useEffect,useId} from "react";
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Label} from "@/components/ui/label";
import {Alert,AlertDescription} from "@/components/ui/alert";
import {IMPORT_BATCH_SIZE} from "@/lib/chip-import-preview";

export type ImportConfirmationSummary={total:number;valido:number;invalido:number;duplicado:number};
export function estimateImportDuration(total:number){
 const batches=Math.ceil(total/IMPORT_BATCH_SIZE);
 // Planning estimate only; not an SLA or measured production performance.
 return {batches,minSeconds:batches*2+2,maxSeconds:batches*10+5};
}
function duration(seconds:number){return seconds<60?seconds+" s":Math.ceil(seconds/60)+" min";}
export function ChipImportConfirm({open,onClose,onStart,summary,fileName,busy,error,preventClose=false}:{open:boolean;onClose:()=>void;onStart:()=>void;summary:ImportConfirmationSummary;fileName:string;busy:boolean;error?:string;preventClose?:boolean}){
 const [accepted,setAccepted]=useState(false);
 const checkId=useId();
 useEffect(()=>{if(!open)setAccepted(false);},[open]);
 const estimate=estimateImportDuration(summary.total);
 return <Dialog open={open} onOpenChange={value=>{if(!value&&!busy&&!preventClose){setAccepted(false);onClose();}}}>
  <DialogContent onEscapeKeyDown={e=>{if(busy||preventClose)e.preventDefault();}} onInteractOutside={e=>{if(busy||preventClose)e.preventDefault();}}>
   <DialogHeader><DialogTitle>Confirmar importação de chips</DialogTitle><DialogDescription>Revise os dados antes de iniciar a operação definitiva.</DialogDescription></DialogHeader>
   <p className="break-all text-sm font-medium">{fileName}</p>
   <div className="grid grid-cols-2 gap-3">{([["Total de registros",summary.total],["Válidos",summary.valido],["Inválidos",summary.invalido],["Duplicados",summary.duplicado]] as const).map(([label,count])=><div key={label} className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-xl font-bold">{count.toLocaleString("pt-BR")}</p></div>)}</div>
   <dl className="space-y-2 rounded-lg border p-3 text-sm"><div className="flex justify-between gap-3"><dt>Lotes de até 200 registros</dt><dd className="font-semibold">{estimate.batches}</dd></div><div className="flex justify-between gap-3"><dt>Tempo estimado</dt><dd className="font-semibold">{duration(estimate.minSeconds)} a {duration(estimate.maxSeconds)}</dd></div></dl>
   <p className="text-xs text-muted-foreground">Estimativa de planejamento, não garantia. O tempo varia conforme a rede, os dados e o servidor.</p>
   <Alert><AlertDescription>Após confirmar, não será possível editar ou cancelar esta importação. Registros inválidos não serão cadastrados; duplicidades serão reavaliadas durante o processamento.</AlertDescription></Alert>
   <div className="flex items-start gap-3 rounded-lg border p-3"><Checkbox id={checkId} checked={accepted} disabled={busy} onCheckedChange={v=>setAccepted(v===true)}/><Label htmlFor={checkId} className="leading-relaxed">Entendo que esta ação irá importar os chips.</Label></div>
   {error&&<Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
   <DialogFooter><Button type="button" variant="outline" disabled={busy||preventClose} onClick={()=>{setAccepted(false);onClose();}}>Voltar</Button><Button type="button" disabled={!accepted||busy||summary.valido===0} onClick={()=>{if(accepted&&!busy&&summary.valido>0)onStart();}}>{busy?"Confirmando…":"Iniciar Importação"}</Button></DialogFooter>
  </DialogContent>
 </Dialog>;
}

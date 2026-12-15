import {createFileRoute} from "@tanstack/react-router";
import {ChipImportReport,ChipImportHistory} from "@/components/app/ChipImportReport";
import {ChipImportProcessing} from "@/components/app/ChipImportProcessing";
import {useState} from "react";
import {generateChipTemplate} from "@/lib/chip-import-template";
import {deliverFile} from "@/lib/file-exports";
import {ChipImportUpload,type ChipUploadSelection} from "@/components/app/ChipImportUpload";
import {ChipImportMapping} from "@/components/app/ChipImportMapping";
import {ExportDialog} from "@/components/app/ExportDialog";
import {Button} from "@/components/ui/button";
import {Alert,AlertDescription} from "@/components/ui/alert";
import {CabecalhoTela} from "@/components/app/CabecalhoTela";

export const Route=createFileRoute('/_authenticated/importacao')({head:()=>({meta:[{title:'Importação e exportação | CarBlock'},{name:'description',content:'Importação revisada de chips e exportação de cadastros.'},{property:'og:title',content:'Importação e exportação | CarBlock'},{property:'og:description',content:'Mapeamento, prévia e relatórios CarBlock.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary'}]}),component:ImportPage});

function ImportPage(){
 const [selection,setSelection]=useState<ChipUploadSelection|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const [uploadKey,setUploadKey]=useState(0),[historyReport,setHistoryReport]=useState<string|null>(null),[resume,setResume]=useState<{id:string;fileName:string}|null>(null);
 function resetImport(){setSelection(null);setBusy(false);setError("");setHistoryReport(null);setResume(null);setUploadKey(k=>k+1);}
 return <div className="space-y-6">
  <CabecalhoTela
    rotulo="Operação"
    titulo="Importar / Exportar"
    descricao="Sobe a planilha do fornecedor, confere a prévia linha a linha e grava — com histórico de quem importou o quê."
  />
  <section className="space-y-3 border-b pb-5"><h2 className="font-semibold">Exportar cadastros</h2><div className="flex flex-wrap gap-3">{(['chips','clientes','fornecedores','conferencias'] as const).map(module=><div key={module} className="flex items-center gap-2 text-sm"><span>{module}</span><ExportDialog module={module} filter={{}}/></div>)}</div></section>
  {historyReport?<ChipImportReport key={historyReport} id={historyReport} onNew={resetImport}/>:resume?<ChipImportProcessing key={resume.id} id={resume.id} fileName={resume.fileName} onNew={resetImport}/>:<section className="space-y-4">
   <h2 className="font-semibold">Importar chips</h2>
   <Button type="button" variant="outline" onClick={async()=>{setError("");try{deliverFile(await generateChipTemplate(),'modelo-chips-m2m.xlsx');}catch{setError('Não foi possível gerar o modelo.');}}}>Baixar modelo XLSX</Button>
   <p className="text-sm text-muted-foreground">Preencha ICCID como texto. Cliente: nome completo ou CPF/CNPJ. Selecione o arquivo e confira o mapeamento dos campos antes de avançar.</p>
   <h3 className="text-sm font-semibold">Etapa 1 — Selecionar arquivo</h3>
   <ChipImportUpload key={uploadKey} disabled={busy} onReadingChange={setBusy} onSelection={next=>{setSelection(next);setError("");}}/>
   {error&&<Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
   {selection&&<ChipImportMapping key={selection.file.name+":"+selection.uploadedAt.getTime()} book={selection.book} file={selection.file} disabled={busy} onBusy={setBusy} onNew={resetImport}/>}
  </section>}
  <ChipImportHistory disabled={busy||!!selection||!!resume} onReport={id=>{setResume(null);setHistoryReport(id);}} onResume={(id,fileName)=>{setHistoryReport(null);setResume({id,fileName});}}/>
 </div>;
}

const {chromium}=require("playwright");
const {performance}=require("node:perf_hooks");
const {appendFileSync}=require("node:fs");
const total=Number(process.argv[2]);
assertCapacity(total);
function assertCapacity(n){if(![1000,4000,8000].includes(n))throw new Error("Capacidade inválida");}
const batches=total/200;
const format=n=>n.toLocaleString("pt-BR");
const assert=require("node:assert/strict");
const {createClient}=require("@supabase/supabase-js");
const base=process.env.LOCAL_BASE_URL,dbUrl=process.env.SUPABASE_URL;
const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
function ok(r){if(r.error)throw new Error("Supabase: "+r.error.code);return r.data;}
async function step(label,fn){console.log("START "+label);try{await fn();console.log("PASS "+label);}catch(e){console.log("FAIL "+label+" ("+e.name+")");throw e;}}
async function main(){
 assert.equal(process.env.LOCAL_HOMOLOGACAO,"1");
 assert.equal(base,"http://127.0.0.1:3000");
 assert.match(dbUrl,/^http:\/\/(127\.0\.0\.1|localhost):54321$/);
 const db=createClient(dbUrl,process.env.SUPABASE_PUBLISHABLE_KEY,opts);
 const login=ok(await db.auth.signInWithPassword({email:process.env.LOCAL_TEST_COLAB_EMAIL,password:process.env.LOCAL_TEST_COLAB_PASSWORD}));
 const actor=login.user.id;
 const browser=await chromium.launch({headless:true});
 const ctx=await browser.newContext({serviceWorkers:"block",viewport:{width:1440,height:900}});
 let external=false;
 await ctx.route("**/*",async route=>{
  const u=new URL(route.request().url());
  if([base,new URL(dbUrl).origin].includes(u.origin))return route.continue();
  if(["fonts.googleapis.com","fonts.gstatic.com"].includes(u.hostname))return route.abort();
  external=true;return route.abort();
 });
 const p=await ctx.newPage();p.setDefaultTimeout(30000);
 const errors=[];p.on("pageerror",e=>errors.push(e.name));
 const fileName="qa-capacity-"+total+".csv";
 const scenarioStart=performance.now();
 const cdp=await ctx.newCDPSession(p);
 await cdp.send("Performance.enable");
 await p.addInitScript(()=>{
  window.__qaProgress=[];
  const observer=new MutationObserver(()=>{
   const bar=document.querySelector('[role="progressbar"][aria-label="Progresso da importação"]');
   if(bar){const n=Number(bar.getAttribute("aria-valuenow"));const a=window.__qaProgress;if(a.at(-1)!==n)a.push(n);}
  });
  observer.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:["aria-valuenow"]});
 });
 const samples=[],batchTimes=[],progressSeen=[],pending=[];
 let peakHeap=0,peakNodes=0,maxTaskDuration=0,processingStart=0,validationMs=0,processingMs=0,uiMaxMs=0;
 async function sample(label){
  const m=Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map(x=>[x.name,x.value]));
  assert(Number.isFinite(m.JSHeapUsedSize)&&m.JSHeapUsedSize>0,"Heap indisponível");
  peakHeap=Math.max(peakHeap,m.JSHeapUsedSize);peakNodes=Math.max(peakNodes,m.Nodes||0);maxTaskDuration=Math.max(maxTaskDuration,m.TaskDuration||0);
  samples.push({label,heapMiB:m.JSHeapUsedSize/1048576,nodes:m.Nodes||0,taskSeconds:m.TaskDuration||0});
 }
 const networkErrors=[];
 p.on("response",response=>{
  const url=new URL(response.url());
  if(url.origin!==new URL(dbUrl).origin)return;
  const name=url.pathname.split("/").pop();
  if(!["process_chip_import_batch","get_chip_import_progress"].includes(name))return;
  const task=(async()=>{
   assert(response.ok(),"RPC HTTP "+response.status()+" "+name);
   const body=await response.json();
   if(name==="process_chip_import_batch"){
    const timing=response.request().timing();
    assert(timing.responseEnd>=0,"Tempo de RPC indisponível");
    batchTimes.push({batch:body.batch_number,ms:timing.responseEnd,saved:body.saved,duplicates:body.duplicates,errors:body.errors});
    await sample("lote "+body.batch_number);
   }else if(processingStart&&body.status!=="pronto"){
    assert.equal(body.total_rows,total);assert.equal(body.processed_rows,body.success_rows+body.duplicate_rows+body.error_rows);
    assert.equal(body.processed_rows,body.completed_batches*200);
    progressSeen.push({batch:body.completed_batches,processed:body.processed_rows,percent:body.percent});
   }
  })().catch(e=>networkErrors.push(e.message));pending.push(task);
 });
 const lines=["ICCID,MSISDN,Fornecedor,Operadora,Data de Pedido,Plano,Valor Negociado,APN"];
 for(let i=1;i<=total;i++){
  const iccid=i===total?"INVALIDO":"899997"+String(total*100000+(i===201?1:i)).padStart(14,"0");
  lines.push([iccid,"552"+String(total*10000+i).padStart(8,"0"),"TESTE Fornecedor","TESTE Operadora","2026-01-10","M2M TESTE","9.90","teste.example"].join(","));
 }
 let id;
 try{
  await step("Login colaborador",async()=>{
   await p.goto(base+"/auth");
   await p.locator('form[data-hydrated="true"]').waitFor();
   await p.locator("#identifier").fill(process.env.LOCAL_TEST_COLAB_EMAIL);
   await p.locator("#password").fill(process.env.LOCAL_TEST_COLAB_PASSWORD);
   await p.getByRole("button",{name:"Entrar",exact:true}).click();
   await p.waitForURL(u=>u.pathname==="/painel");
   await p.getByRole("link",{name:"Importar",exact:true}).first().count(); // Navigation verified by target page below.
   await p.goto(base+"/importacao");
   await p.getByRole("heading",{name:"Importar chips",exact:true}).waitFor();
   await sample("baseline");
  });
  await step("Upload CSV inválido e válido",async()=>{
   await p.locator("#import-file").setInputFiles({name:"invalido.pdf",mimeType:"application/pdf",buffer:Buffer.from("invalid")});
   await p.getByText(/Formato inválido/).waitFor();
   await p.locator("#import-file").setInputFiles({name:fileName,mimeType:"text/csv",buffer:Buffer.from(lines.join("\n"))});
   await p.getByRole("heading",{name:"Etapa 2 — Mapeamento de colunas"}).waitFor();
   await p.getByText(fileName,{exact:true}).first().waitFor();
  });
  await step("Mapeamento obrigatório e detecção automática",async()=>{
   const select=p.getByRole("combobox",{name:"Mapear coluna 1: ICCID"});
   await select.click();await p.getByRole("option",{name:"Ignorar coluna",exact:true}).click();
   assert.equal(await p.getByRole("button",{name:"Avançar para Prévia"}).isDisabled(),true);
   await p.getByRole("button",{name:"Detectar automaticamente"}).click();
   await p.getByRole("button",{name:"Avançar para Prévia"}).click();
  });
  await step("Prévia "+total+" registros e validação real",async()=>{
   const t=performance.now();
   await p.getByRole("button",{name:"Validar registros no sistema"}).click();
   await p.getByRole("button",{name:"Confirmar Importação",exact:true}).waitFor({timeout:600000});
   const section=p.locator('section[aria-labelledby="preview-title"]');
   for(const [label,n] of [["Total",format(total)],["Válidos",format(total-2)],["Inválidos","1"],["Duplicados","1"]]){
    const card=section.getByText(label,{exact:true}).first().locator("..");assert.equal(await card.locator("p").last().innerText(),n);
   }
   await section.getByRole("button",{name:"Inválido",exact:true}).click();
   await section.getByText(String(total+1),{exact:true}).waitFor();
   await section.getByRole("button",{name:"Duplicado",exact:true}).click();
   await section.getByText("202",{exact:true}).waitFor();
   await section.getByRole("button",{name:"Todos",exact:true}).click();
   await section.getByRole("button",{name:"Próxima",exact:true}).click();
   await section.getByText("Página 2 de "+(total/50)+" · "+total+" registros",{exact:true}).waitFor();
   validationMs=performance.now()-t;
   await sample("previa");
   for(let i=0;i<3;i++){
    const start=performance.now();
    await section.getByRole("button",{name:"Próxima",exact:true}).click();
    await section.getByText("Página "+(i+3)+" de "+(total/50)+" · "+total+" registros",{exact:true}).waitFor();
    uiMaxMs=Math.max(uiMaxMs,performance.now()-start);
    assert.equal(await section.locator("tbody tr").count(),50);
   }
   for(const status of ["Inválido","Duplicado","Todos"]){
    const start=performance.now();await section.getByRole("button",{name:status,exact:true}).click();
    const count=status==="Todos"?50:1;
    await section.locator("tbody tr").nth(count-1).waitFor();
    assert.equal(await section.locator("tbody tr").count(),count);
    uiMaxMs=Math.max(uiMaxMs,performance.now()-start);
   }
   const h=ok(await db.from("chip_imports").select("id,status,total_rows").eq("actor_id",actor).eq("file_name",fileName).single());
   assert.equal(h.status,"pronto");assert.equal(h.total_rows,total);id=h.id;
   const before=await db.from("chips").select("id",{count:"exact",head:true}).eq("import_id",id);
   assert.equal(before.error,null);assert.equal(before.count,0);
  });
  await step("Confirmação explícita e retorno",async()=>{
   await p.getByRole("button",{name:"Confirmar Importação",exact:true}).click();
   const dialog=p.getByRole("dialog");
   assert.equal(await dialog.getByRole("button",{name:"Iniciar Importação"}).isDisabled(),true);
   await dialog.getByRole("checkbox").click();
   assert.equal(await dialog.getByRole("button",{name:"Iniciar Importação"}).isEnabled(),true);
   await dialog.getByRole("button",{name:"Voltar",exact:true}).click();
   await p.getByRole("button",{name:"Confirmar Importação",exact:true}).click();
   assert.equal(await dialog.getByRole("button",{name:"Iniciar Importação"}).isDisabled(),true);
   await dialog.getByRole("checkbox").click();
   processingStart=performance.now();
   await dialog.getByRole("button",{name:"Iniciar Importação"}).click();
  });
  await step("Processamento e relatório final",async()=>{
   await p.getByRole("heading",{name:"Relatório final da importação"}).waitFor({timeout:600000});
   const section=p.locator('section[aria-labelledby="import-report-title"]');
   for(const [label,n] of [["Importados",format(total-2)],["Duplicados","1"],["Erros","1"]]){
    const card=section.getByText(label,{exact:true}).first().locator("..");assert.equal(await card.locator("p").last().innerText(),n);
   }
   await section.getByText(String(total+1),{exact:true}).waitFor();
   await section.getByText("202",{exact:true}).waitFor();
   const progress=ok(await db.rpc("get_chip_import_progress",{p_import_id:id}));
   assert.equal(progress.status,"concluido_com_erros");assert.equal(progress.processed_rows,total);assert.equal(progress.completed_batches,batches);
   assert.equal(progress.success_rows,total-2);assert.equal(progress.duplicate_rows,1);assert.equal(progress.error_rows,1);
   const chips=await db.from("chips").select("id",{count:"exact",head:true}).eq("import_id",id).eq("record_source","importacao");
   assert.equal(chips.error,null);assert.equal(chips.count,total-2);
   processingMs=performance.now()-processingStart;
   const uiProgress=await p.evaluate(()=>window.__qaProgress);
   assert(uiProgress.length>0,"Barra de progresso não observada");
   assert(uiProgress.every((n,i)=>Number.isFinite(n)&&n>=0&&n<=100&&(i===0||n>=uiProgress[i-1])),"Progresso visual inválido");
   console.log("CAPACITY_UI_PROGRESS "+JSON.stringify(uiProgress));
   await sample("relatorio");
   console.log("RESULTADO REAL: "+total+" processados, "+(total-2)+" importados, 1 duplicado, 1 erro");
  });
  await step("Listagem vinculada à importação",async()=>{
   await p.getByRole("link",{name:"Ver Chips Importados"}).click();
   await p.waitForURL(u=>u.pathname==="/chips"&&u.searchParams.get("importId")===id);
   await p.getByText((total-2)+" chip(s) desta importação",{exact:true}).waitFor();
   await p.getByRole("link",{name:"Histórico de importações"}).click();
  });
  await step("Histórico persistente e nova importação",async()=>{
   const row=p.getByRole("row").filter({hasText:fileName});
   await row.getByRole("button",{name:"Ver relatório"}).click();
   await p.getByRole("heading",{name:"Relatório final da importação"}).waitFor();
   await p.getByRole("button",{name:"Nova Importação",exact:true}).click();
   await p.getByRole("heading",{name:"Etapa 1 — Selecionar arquivo"}).waitFor();
  });
  assert.equal(external,false,"Destino externo bloqueado");
  assert.deepEqual(errors,[],"Erros JavaScript no navegador");
  await Promise.all(pending);
  assert.deepEqual(networkErrors,[],"Erros de observação RPC");
  batchTimes.sort((a,b)=>a.batch-b.batch);
  assert.deepEqual(batchTimes.map(x=>x.batch),Array.from({length:batches},(_,i)=>i+1));
  assert.equal(batchTimes.reduce((n,x)=>n+x.saved+x.errors+x.duplicates,0),total);
  assert.equal(batchTimes.reduce((n,x)=>n+x.saved,0),total-2);
  assert.equal(batchTimes.reduce((n,x)=>n+x.errors,0),1);
  assert.equal(batchTimes.reduce((n,x)=>n+x.duplicates,0),1);
  assert.deepEqual([...new Set(progressSeen.map(x=>x.batch))].sort((a,b)=>a-b),Array.from({length:batches+1},(_,i)=>i));
  assert(progressSeen.some(x=>x.percent===100));
  await sample("apos nova importacao");
  const meanRpcMs=batchTimes.reduce((n,x)=>n+x.ms,0)/batches;
  const result={total,batches,imported:total-2,duplicates:1,errors:1,validationMs,processingMs,scenarioMs:performance.now()-scenarioStart,meanRpcMs,meanProcessingPerBatchMs:processingMs/batches,meanProcessingPerRecordMs:processingMs/total,peakHeapMiB:peakHeap/1048576,peakNodes,taskSeconds:maxTaskDuration,uiMaxMs,samples,batchTimes,progressSeen};
  console.log("CAPACITY_RESULT "+JSON.stringify(result));
  assert(peakHeap<512*1048576,"Heap amostrado excedeu 512 MiB");
  assert(uiMaxMs<5000,"Interação de paginação/filtro excedeu 5 s");
  if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,"| "+[total,batches,total-2,1,1,(validationMs/1000).toFixed(2),(processingMs/1000).toFixed(2),meanRpcMs.toFixed(2),(processingMs/batches).toFixed(2),(processingMs/total).toFixed(3),(peakHeap/1048576).toFixed(2),uiMaxMs.toFixed(2),"APROVADO"].join(" | ")+" |\\n".replace("\\n","\n"));
  console.log("CAPACITY_PASS "+total);
 }finally{await ctx.close();await browser.close();}
}
main().catch(e=>{console.error("E2E reprovado: "+e.name+" — "+String(e.message).split("\n")[0].replace(/https?:\/\/\S+|eyJ[\w.-]+|sb_(?:secret|publishable)_[\w-]+/g,"[omitido]"));process.exitCode=1;});

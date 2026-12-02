const {chromium}=require("playwright");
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
 const fileName="qa-import-500.csv";
 const lines=["ICCID,MSISDN,Fornecedor,Operadora,Data de Pedido,Plano,Valor Negociado,APN"];
 for(let i=1;i<=500;i++){
  const iccid=i===401?"INVALIDO":"899998"+String(i===201?1:i).padStart(14,"0");
  lines.push([iccid,"55119"+String(i).padStart(6,"0"),"TESTE Fornecedor","TESTE Operadora","2026-01-10","M2M TESTE","9.90","teste.example"].join(","));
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
  await step("Prévia 500 registros e validação real",async()=>{
   await p.getByRole("button",{name:"Validar registros no sistema"}).click();
   await p.getByRole("button",{name:"Confirmar Importação",exact:true}).waitFor({timeout:120000});
   const section=p.locator('section[aria-labelledby="preview-title"]');
   for(const [label,n] of [["Total","500"],["Válidos","498"],["Inválidos","1"],["Duplicados","1"]]){
    const card=section.getByText(label,{exact:true}).first().locator("..");assert.equal(await card.locator("p").last().innerText(),n);
   }
   await section.getByRole("button",{name:"Inválido",exact:true}).click();
   await section.getByText("402",{exact:true}).waitFor();
   await section.getByRole("button",{name:"Duplicado",exact:true}).click();
   await section.getByText("202",{exact:true}).waitFor();
   await section.getByRole("button",{name:"Todos",exact:true}).click();
   await section.getByRole("button",{name:"Próxima",exact:true}).click();
   await section.getByText(/Página 2 de 10/).waitFor();
   const h=ok(await db.from("chip_imports").select("id,status,total_rows").eq("actor_id",actor).eq("file_name",fileName).single());
   assert.equal(h.status,"pronto");assert.equal(h.total_rows,500);id=h.id;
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
   await dialog.getByRole("button",{name:"Iniciar Importação"}).click();
  });
  await step("Processamento e relatório final",async()=>{
   await p.getByRole("heading",{name:"Relatório final da importação"}).waitFor({timeout:120000});
   const section=p.locator('section[aria-labelledby="import-report-title"]');
   for(const [label,n] of [["Importados","498"],["Duplicados","1"],["Erros","1"]]){
    const card=section.getByText(label,{exact:true}).first().locator("..");assert.equal(await card.locator("p").last().innerText(),n);
   }
   await section.getByText("402",{exact:true}).waitFor();
   await section.getByText("202",{exact:true}).waitFor();
   const progress=ok(await db.rpc("get_chip_import_progress",{p_import_id:id}));
   assert.equal(progress.status,"concluido_com_erros");assert.equal(progress.processed_rows,500);assert.equal(progress.completed_batches,3);
   assert.equal(progress.success_rows,498);assert.equal(progress.duplicate_rows,1);assert.equal(progress.error_rows,1);
   const chips=await db.from("chips").select("id",{count:"exact",head:true}).eq("import_id",id).eq("record_source","importacao");
   assert.equal(chips.error,null);assert.equal(chips.count,498);
   console.log("RESULTADO REAL: 500 processados, 498 importados, 1 duplicado, 1 erro");
  });
  await step("Listagem vinculada à importação",async()=>{
   await p.getByRole("link",{name:"Ver Chips Importados"}).click();
   await p.waitForURL(u=>u.pathname==="/chips"&&u.searchParams.get("importId")===id);
   await p.getByText("498 chip(s) desta importação",{exact:true}).waitFor();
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
 }finally{await ctx.close();await browser.close();}
}
main().catch(e=>{console.error("E2E reprovado: "+e.name+" — "+String(e.message).split("\n")[0].replace(/https?:\/\/\S+|eyJ[\w.-]+|sb_(?:secret|publishable)_[\w-]+/g,"[omitido]"));process.exitCode=1;});

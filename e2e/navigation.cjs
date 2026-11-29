const {chromium}=require("playwright");
const fs=require("node:fs");
const base=process.env.E2E_BASE_URL;
const names=["TEST_ADMIN_EMAIL","TEST_ADMIN_PASSWORD","TEST_COLAB_EMAIL","TEST_COLAB_PASSWORD"];
const results=[];
const check=(v,code)=>{if(!v)throw new Error(code)};
let stage="preflight";
const routes=[["/painel",/Olá/],["/chips",/^Chips M2M$/],["/clientes",/^Clientes$/],["/fornecedores",/^Fornecedores$/],["/conferencias",/^Conferências$/]];
const adminRoutes=[["/auditoria",/^Auditoria$/],["/usuarios",/^Usuários$/],["/feriados",/Feriados/]];
async function login(p,role){
 await p.goto(base+"/auth",{waitUntil:"domcontentloaded"});
 await p.locator("#identifier").fill(process.env["TEST_"+role+"_EMAIL"]);
 await p.locator("#password").fill(process.env["TEST_"+role+"_PASSWORD"]);
 await p.getByRole("button",{name:"Entrar",exact:true}).click();
 await p.waitForURL(u=>u.pathname==="/painel",{timeout:35000});
 await p.getByText(role==="ADMIN"?"Administrador":"Colaborador",{exact:true}).first().waitFor({timeout:15000});
}
async function visit(p,path,heading,errors){
 stage="rota "+path;
 await p.goto(base+path,{waitUntil:"domcontentloaded"});
 await p.getByRole("heading",{name:heading,level:1}).waitFor({timeout:25000});
 check(new URL(p.url()).pathname===path,"rota");
 check(await p.locator("main").innerText()!=="","vazio");
 check(!errors.length,"console");
 console.log("Tela "+path+": passou");
}
async function walk(p,role,errors){
 await login(p,role);
 for(const [path,heading] of [...routes,...(role==="ADMIN"?adminRoutes:[])]){
  await visit(p,path,heading,errors);
  if(path==="/chips"){
   for(const [label,value] of [["Todos","todos"],["Aguardando ativação","aguardando_ativacao"],["Ativo","ativo"],["Em cancelamento","em_cancelamento"],["Cancelado","cancelado"]]){
    stage="aba "+value;
    const tab=p.getByRole("tab",{name:new RegExp("^"+label+"s?$","i")});
    await tab.click();await tab.and(p.locator('[aria-selected="true"]')).waitFor();
    await p.waitForURL(u=> (u.searchParams.get("status")||"todos")===value);
    check(!errors.length,"console");console.log("Aba "+value+": passou");
   }
  }
  if(path==="/clientes"){
   const links=p.locator('[title="Vínculos e histórico"]');
   if(await links.count()){await links.first().click();await p.getByRole("dialog").waitFor();await p.keyboard.press("Escape");console.log("Vinculos: passou");}
   else{console.log("Vinculos: nao executado (nenhum cliente disponivel)");throw new Error("dados de vinculos");}
  }
  if(role==="COLAB")check(await p.getByRole("button",{name:/^Excluir/}).count()===0,"excluir visivel");
 }
 if(role==="COLAB")for(const name of ["Colaboradores","Histórico","Feriados"])check(await p.getByRole("link",{name,exact:true}).count()===0,"menu administrativo");
}
async function main(){
 for(const n of names)check(Boolean(process.env[n]),"secret ausente");
 stage="launch";
 const browser=await chromium.launch({headless:true});
 async function run(n,fn){
  const ctx=await browser.newContext({viewport:{width:1440,height:900}});
  const p=await ctx.newPage();const errors=[];
  p.on("pageerror",()=>errors.push("pageerror"));p.on("console",m=>{if(m.type()==="error")errors.push("console")});
  stage="inicio";
  try{await fn(p,errors);check(!errors.length,"console");results.push(true);console.log("Cenario "+n+": passou");}
  catch(e){results.push(false);console.log("Cenario "+n+": falhou; ponto: "+stage);}
  finally{await ctx.close();}
 }
 try{
 await run(1,(p,e)=>walk(p,"ADMIN",e));
 await run(2,(p,e)=>walk(p,"COLAB",e));
 await run(3,async p=>{
  stage="login colaborador";await login(p,"COLAB");
  for(const path of ["/usuarios","/feriados","/auditoria"]){stage="restricao "+path;await p.goto(base+path);await p.waitForURL(u=>u.pathname==="/painel");}
  stage="permissoes API";
  const session=await p.evaluate(()=>{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k&&k.startsWith("sb-")&&k.endsWith("-auth-token")){try{const s=JSON.parse(localStorage.getItem(k));if(s.access_token)return {token:s.access_token,id:s.user.id};}catch{}}}return null;});
  check(session,"session");
  const source=fs.readFileSync("src/integrations/supabase/client.ts","utf8");
  const url=source.match(/const SUPABASE_URL = "([^"]+)"/)?.[1],key=source.match(/const SUPABASE_PUBLISHABLE_KEY = "([^"]+)"/)?.[1];
  check(url&&key,"config");
  const headers={apikey:key,Authorization:"Bearer "+session.token,"Content-Type":"application/json"};
  const r=await fetch(url+"/rest/v1/rpc/is_active_admin",{method:"POST",headers,body:JSON.stringify({_user_id:session.id})});check(r.ok&&(await r.json())===false,"role");
  // No existing record is targeted. Negative authorization probes only.
  for(const table of ["chips","customers","suppliers","profiles"]){const x=await fetch(url+"/rest/v1/"+table+"?id=eq.00000000-0000-0000-0000-000000000000",{method:"DELETE",headers:{...headers,Prefer:"return=representation"}});check(x.status===403,"delete denied");}
  const y=await fetch(url+"/rest/v1/user_roles?user_id=eq.00000000-0000-0000-0000-000000000000",{method:"PATCH",headers,body:JSON.stringify({role:"administrador"})});check(y.status===403,"role denied");
  const h=await fetch(url+"/rest/v1/rpc/save_holiday",{method:"POST",headers,body:JSON.stringify({p_day:"2099-01-01",p_name:"QA",p_active:false,p_revision:-1,p_calendar_revision:-1})});check(!h.ok,"holiday denied");check(/admin|permiss|acesso/i.test(String((await h.json()).message)),"holiday authorization");
 });
 await run(4,async p=>{stage="rota anonima";await p.goto(base+"/chips");await p.waitForURL(u=>u.pathname==="/auth");await p.locator("#identifier").waitFor();});
 await run(5,async p=>{stage="login";await login(p,"COLAB");stage="logout";await p.getByRole("button",{name:"Sair",exact:true}).first().click();await p.waitForURL(u=>u.pathname==="/auth");await p.goto(base+"/chips");await p.waitForURL(u=>u.pathname==="/auth");await p.locator("#identifier").waitFor();});
 }finally{await browser.close();console.log("Total: "+results.filter(Boolean).length+" passaram; "+results.filter(x=>!x).length+" falharam; "+(5-results.length)+" nao executados.");if(results.length!==5||results.includes(false))process.exitCode=1;}
}
main().catch(()=>{console.log("Falha na preparacao: "+stage+"; detalhes suprimidos.");process.exitCode=1;});

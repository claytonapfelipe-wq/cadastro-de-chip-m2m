const { chromium } = require("playwright");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const base = process.env.E2E_BASE_URL;
const admin = {email:process.env.TEST_ADMIN_EMAIL,password:process.env.TEST_ADMIN_PASSWORD};
const colab = {email:process.env.TEST_COLAB_EMAIL,password:process.env.TEST_COLAB_PASSWORD};
const results = [];
const names = ["Login administrador","Login colaborador","Login por usuario","Senha incorreta","Rota protegida","Permissoes colaborador","Criacao usuario","Troca propria senha","Desativacao","Logout"];
function check(ok, code){if(!ok)throw new Error(code);}
async function login(page, account){
 await page.goto(base+"/auth",{waitUntil:"domcontentloaded"});
 await page.locator("#identifier").fill(account.email);
 await page.locator("#password").fill(account.password);
 await page.getByRole("button",{name:"Entrar",exact:true}).click();
 await page.waitForURL("**/painel",{timeout:30000});
}
async function run(browser,index,fn){
 const ctx=await browser.newContext({viewport:{width:1440,height:900}});
 try{await fn(await ctx.newPage());results[index]="passou";console.log(names[index]+": passou");}
 catch{results[index]="falhou";console.log(names[index]+": falhou");}
 finally{await ctx.close();}
}
async function role(page,name){await page.getByText(name,{exact:true}).first().waitFor({timeout:15000});}
async function main(){
 check(admin.email&&admin.password&&colab.email&&colab.password,"missing");
 check(admin.email!==colab.email,"same-account");
 const browser=await chromium.launch({headless:true});
 try{
 // Preflight uses the actual app and confirms each role before the remaining tests.
 await run(browser,0,async p=>{await login(p,admin);await role(p,"Administrador");await p.getByRole("link",{name:"Colaboradores",exact:true}).waitFor();});
 await run(browser,1,async p=>{await login(p,colab);await role(p,"Colaborador");});
 if(results.includes("falhou")){console.log("Preflight de contas falhou; demais cenarios nao executados.");process.exitCode=1;return;}
 await run(browser,4,async p=>{await p.goto(base+"/auth");await p.locator("#identifier").fill(colab.email);await p.locator("#password").fill(randomUUID());await p.getByRole("button",{name:"Entrar",exact:true}).click();await p.getByRole("alert").filter({hasText:/usuário\/e-mail ou senha inválidos/i}).waitFor({timeout:20000});check(new URL(p.url()).pathname==="/auth","stayed login");});
 await run(browser,3,async p=>{await p.goto(base+"/chips");await p.waitForURL("**/auth*");await p.locator("#identifier").waitFor();});
 await run(browser,5,async p=>{
  await login(p,colab);await role(p,"Colaborador");
  for(const name of ["Colaboradores","Histórico","Feriados"])check(await p.getByRole("link",{name,exact:true}).count()===0,"menu");
  for(const path of ["/usuarios","/feriados","/auditoria"]){await p.goto(base+path);await p.waitForURL("**/painel");}
  // Read-only permission probes using caller JWT, never privileged credentials.
  const session=await p.evaluate(()=>{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k&&k.startsWith("sb-")&&k.endsWith("-auth-token")){try{const s=JSON.parse(localStorage.getItem(k));if(s.access_token)return {token:s.access_token,id:s.user.id};}catch{}}}return null;});
  check(session,"session");
  const source=fs.readFileSync("src/integrations/supabase/client.ts","utf8");
  const url=source.match(/const SUPABASE_URL = "([^"]+)"/)?.[1];
  const key=source.match(/const SUPABASE_PUBLISHABLE_KEY = "([^"]+)"/)?.[1];
  check(url&&key,"config");
  const headers={apikey:key,Authorization:"Bearer "+session.token,"Content-Type":"application/json"};
  const res=await fetch(url+"/rest/v1/rpc/is_active_admin",{method:"POST",headers,body:JSON.stringify({_user_id:session.id})});
  check(res.ok&&(await res.json())===false,"role");
  // Impossible UUID filters: no real row can be modified even if privileges regress.
  for(const table of ["chips","customers","suppliers","profiles"]){
   const r=await fetch(url+"/rest/v1/"+table+"?id=eq.00000000-0000-0000-0000-000000000000",{method:"DELETE",headers:{...headers,Prefer:"return=representation"}});
   check(r.status===403,"delete denied");
  }
  const r=await fetch(url+"/rest/v1/user_roles?user_id=eq.00000000-0000-0000-0000-000000000000",{method:"PATCH",headers,body:JSON.stringify({role:"administrador"})});
  check(r.status===403,"role update denied");
  const h=await fetch(url+"/rest/v1/rpc/save_holiday",{method:"POST",headers,body:JSON.stringify({p_day:"2099-01-01",p_name:"QA",p_active:false,p_revision:-1,p_calendar_revision:-1})});
  check(!h.ok,"holiday denied");
  const error=await h.json();check(/admin|permiss|acesso/i.test(String(error.message)),"holiday authorization");
 });
 const tag="e2e_"+Date.now()+"_"+randomUUID().slice(0,6);
 const email=tag+"@example.com", password=randomUUID()+"!Aa9";
 const ctx=await browser.newContext({viewport:{width:1440,height:900}});
 const a=await ctx.newPage();
 let created=false;
 const row=()=>a.locator("div.rounded-2xl").filter({has:a.getByText("@"+tag+" · "+email,{exact:true})});
 async function deactivate(){
  await a.goto(base+"/usuarios");await row().waitFor({timeout:20000});
  if(await row().getByRole("button",{name:"Desativar",exact:true}).count()){
   await row().getByRole("button",{name:"Desativar",exact:true}).click();
   await a.getByRole("alertdialog").getByRole("button",{name:"Confirmar",exact:true}).click();
  }
  await row().getByText("Inativo",{exact:true}).waitFor({timeout:20000});
 }
 try{
  await run(browser,6,async p=>{await login(a,admin);await a.goto(base+"/usuarios");await a.getByRole("button",{name:"Novo usuário",exact:true}).click();await a.locator("#f-name").fill("Teste E2E "+tag);await a.locator("#f-user").fill(tag);await a.locator("#f-email").fill(email);await a.locator("#f-pwd").fill(password);await a.getByRole("button",{name:"Salvar",exact:true}).click();await row().waitFor({timeout:20000});created=true;await login(p,{email,password});await role(p,"Colaborador");});
  console.log("Troca propria senha: nao executado (interface de autoatendimento indisponivel)");
  if(created)await run(browser,8,async p=>{await deactivate();await p.goto(base+"/auth");await p.locator("#identifier").fill(email);await p.locator("#password").fill(password);await p.getByRole("button",{name:"Entrar",exact:true}).click();await p.getByRole("alert").filter({hasText:/inválidos|desativada|sem acesso/i}).waitFor({timeout:20000});check(new URL(p.url()).pathname==="/auth","stayed login");});
 }finally{
  if(created){try{await deactivate();console.log("Limpeza: conta temporaria inativa");}catch{console.log("Limpeza: falhou; revisar conta de teste "+tag);process.exitCode=1;}}
  await ctx.close();
 }
 await run(browser,9,async p=>{await login(p,colab);await p.getByRole("button",{name:"Sair",exact:true}).first().click();await p.waitForURL("**/auth*");await p.goto(base+"/chips");await p.waitForURL("**/auth*");});
 }finally{await browser.close();console.log("Total: "+results.filter(x=>x==="passou").length+" passaram; "+results.filter(x=>x==="falhou").length+" falharam; "+(10-results.filter(Boolean).length)+" nao executados.");if(results.filter(x=>x==="passou").length!==10||results.includes("falhou"))process.exitCode=1;}
}
main().catch(()=>{console.log("Falha na preparacao; detalhes suprimidos para proteger credenciais.");process.exitCode=1;});

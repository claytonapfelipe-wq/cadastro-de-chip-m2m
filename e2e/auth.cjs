const { chromium } = require("playwright");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const base = process.env.E2E_BASE_URL;
const admin = {email:process.env.TEST_ADMIN_EMAIL,password:process.env.TEST_ADMIN_PASSWORD};
const colab = {email:process.env.TEST_COLAB_EMAIL,password:process.env.TEST_COLAB_PASSWORD};
const results = [];
const names = ["Login administrador","Login colaborador","Senha incorreta","Rota protegida","Permissoes colaborador","Logout"];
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
 try{await fn(await ctx.newPage());results.push("passou");console.log(names[index]+": passou");}
 catch{results.push("falhou");console.log(names[index]+": falhou");}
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
 await run(browser,2,async p=>{await p.goto(base+"/auth");await p.locator("#identifier").fill(colab.email);await p.locator("#password").fill(randomUUID());await p.getByRole("button",{name:"Entrar",exact:true}).click();await p.getByRole("alert").filter({hasText:/usuário\/e-mail ou senha inválidos/i}).waitFor({timeout:20000});});
 await run(browser,3,async p=>{await p.goto(base+"/chips");await p.waitForURL("**/auth*");await p.locator("#identifier").waitFor();});
 await run(browser,4,async p=>{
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
 await run(browser,5,async p=>{await login(p,colab);await p.getByRole("button",{name:"Sair",exact:true}).filter({visible:true}).first().click();await p.waitForURL("**/auth*");await p.goto(base+"/chips");await p.waitForURL("**/auth*");});
 }finally{await browser.close();console.log("Total: "+results.filter(x=>x==="passou").length+" passaram; "+results.filter(x=>x==="falhou").length+" falharam; "+(6-results.length)+" nao executados.");if(results.length!==6||results.includes("falhou"))process.exitCode=1;}
}
main().catch(()=>{console.log("Falha na preparacao; detalhes suprimidos para proteger credenciais.");process.exitCode=1;});

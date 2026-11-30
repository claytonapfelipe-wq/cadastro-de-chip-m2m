const {chromium}=require("playwright");
const {randomUUID}=require("node:crypto");
const base=process.env.LOCAL_BASE_URL;
const hml=process.env.SUPABASE_URL;
const admin={email:process.env.LOCAL_TEST_ADMIN_EMAIL,password:process.env.LOCAL_TEST_ADMIN_PASSWORD};
const colab={email:process.env.LOCAL_TEST_COLAB_EMAIL,password:process.env.LOCAL_TEST_COLAB_PASSWORD};
const prod="nixzalsoybgnnasddwyw";
function check(ok){if(!ok)throw new Error("Verificação falhou");}
async function main(){
 check(process.env.LOCAL_HOMOLOGACAO==="1" && hml && !hml.includes(prod) && /^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):54321\/?$/.test(hml));
 check(base && !base.includes(prod) && base==="http://127.0.0.1:3000");
 check(admin.email&&admin.password&&colab.email&&colab.password&&admin.email!==colab.email);
 const browser=await chromium.launch({headless:true});
 let failures=0;
 async function login(p,a){await p.goto(base+"/auth");await p.locator("#identifier").fill(a.email);await p.locator("#password").fill(a.password);await p.getByRole("button",{name:"Entrar",exact:true}).click();await p.waitForURL("**/painel",{timeout:30000});}
 async function role(p,name){await p.getByText(name,{exact:true}).first().waitFor({timeout:15000});}
 async function run(name,fn){const ctx=await browser.newContext({serviceWorkers:"block",viewport:{width:1440,height:900}});let blocked=false;await ctx.route("**/*",async route=>{const u=new URL(route.request().url());if(!route.request().url().includes(prod)&&(u.origin===base||u.origin===new URL(hml).origin))return route.continue();// Fontes públicas não são necessárias à homologação; não realizar tráfego externo.
 if(["fonts.googleapis.com","fonts.gstatic.com"].includes(u.hostname)&&!route.request().url().includes(prod))return route.abort();blocked=true;return route.abort();});try{await fn(await ctx.newPage());check(!blocked);console.log(name+": Validado");}catch(err){failures++;console.log(name+": Falhou ("+(blocked?"requisição externa bloqueada":err?.name==="TimeoutError"?"tempo limite":"verificação funcional")+")");}finally{await ctx.close();}}
 try{
 await run("Login administrador",async p=>{await login(p,admin);await role(p,"Administrador");await p.getByRole("link",{name:"Colaboradores",exact:true}).waitFor();});
 await run("Login colaborador",async p=>{await login(p,colab);await role(p,"Colaborador");});
 await run("Senha incorreta",async p=>{await p.goto(base+"/auth");await p.locator("#identifier").fill(colab.email);await p.locator("#password").fill(randomUUID());await p.getByRole("button",{name:"Entrar",exact:true}).click();await p.getByRole("alert").filter({hasText:/usuário\/e-mail ou senha inválidos/i}).waitFor({timeout:20000});check(new URL(p.url()).pathname==="/auth");});
 await run("Rota protegida",async p=>{await p.goto(base+"/chips");await p.waitForURL("**/auth*");await p.locator("#identifier").waitFor();});
 await run("Colaborador sem ações administrativas",async p=>{await login(p,colab);await role(p,"Colaborador");for(const name of ["Colaboradores","Histórico","Feriados"])check(await p.getByRole("link",{name,exact:true}).count()===0);for(const path of ["/usuarios","/feriados","/auditoria"]){await p.goto(base+path);await p.waitForURL("**/painel");}});
 await run("Logout",async p=>{await login(p,colab);await p.getByRole("button",{name:"Sair",exact:true}).first().click();await p.waitForURL("**/auth*");await p.goto(base+"/chips");await p.waitForURL("**/auth*");});
 }finally{await browser.close();}
 if(failures)process.exitCode=1;
}
main().catch(()=>{console.log("Preparação bloqueada; seis cenários não executados.");process.exitCode=1;});

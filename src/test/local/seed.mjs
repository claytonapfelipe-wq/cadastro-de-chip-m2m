import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { appendFileSync, writeFileSync } from "node:fs";
import "./guard.mjs";
const url = process.env.SUPABASE_URL;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);
const pub = process.env.SUPABASE_PUBLISHABLE_KEY;
function result(r, label) {
  if (r.error) {
    const safe = [r.error.name, r.error.code, r.error.status].filter(v => typeof v === "number" || (typeof v === "string" && /^[a-zA-Z0-9_]{1,64}$/.test(v)));
    throw new Error(label + " (" + (safe.join(", ") || "erro") + ")");
  }
  return r.data;
}
async function account(role, suffix) {
  const username = "teste_local_" + suffix;
  const email = username + "@example.com";
  // Keep generated passwords below the bcrypt 72-byte limit.
  const password = "T!" + randomUUID();
  const user = result(await admin.auth.admin.createUser({email, password, email_confirm:true}), "Criar conta TESTE").user;
  if (!user) throw new Error("Conta TESTE sem identificador.");
  result(await admin.from("profiles").insert({ id:user.id, username, email, full_name:"TESTE " + suffix, active:true }), "Criar perfil TESTE");
  result(await admin.from("user_roles").insert({user_id:user.id,role}), "Criar papel TESTE");
  const c = createClient(url, pub, opts);
  result(await c.auth.signInWithPassword({email,password}), "Autenticar TESTE");
  const prefix = suffix === "adm" ? "LOCAL_TEST_ADMIN" : "LOCAL_TEST_COLAB";
  console.log("::add-mask::" + password);
  appendFileSync(process.env.GITHUB_ENV, prefix + "_EMAIL=" + email + "\n" + prefix + "_PASSWORD=" + password + "\n");
  return c;
}
const a = await account("administrador", "adm");
const c = await account("colaborador", "colab");
const expected = ["aguardando_ativacao","ativo","em_cancelamento","cancelado","reativacao_solicitada","inativo"];
const fixtures = { customers: [], chips: Object.fromEntries(expected.map(s=>[s,{id:null,error:"Não criado"}])), catalogError:null };
const day = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
function cpf(n) {
  let d=String(n).padStart(9,"0");
  for (let w=10;w<=11;w++) {
    const sum=[...d].reduce((s,v,i)=>s+Number(v)*(w-i),0);
    d+=String((sum*10%11)%10);
  }
  return d;
}
let carrier, supplier;
try {
  const created = result(await a.rpc("create_carrier",{p_name:"TESTE Operadora"}),"Criar operadora TESTE");
  carrier = Array.isArray(created) ? created[0].id : created.id;
  supplier = result(await a.rpc("save_supplier",{p_id:null,p_company_name:"TESTE Fornecedor",p_contact_name:"TESTE",p_phone:null,p_email:"fornecedor@example.com",p_notes:"TESTE",p_carrier_ids:[carrier]}),"Criar fornecedor TESTE");
  for (let i=1;i<=3;i++) {
    const name=i===3?"TESTE Cliente Inativo":"TESTE Cliente";
    const id=result(await c.rpc("save_customer",{p_data:{name,document:cpf(i),email:"teste"+i+"@example.com",phone:"55000000000"}}),"Criar cliente TESTE");
    if(i===3) {
      const row=result(await c.from("customers").select("revision").eq("id",id).single(),"Ler revisão cliente TESTE");
      result(await c.rpc("customer_active",{p_id:id,p_revision:row.revision,p_active:false}),"Inativar cliente TESTE");
    }
    fixtures.customers.push({id,active:i!==3});
  }
} catch(e) { fixtures.catalogError=e.message; }
const actions = {
  aguardando_ativacao: [],
  ativo:["chip_ativado"],
  em_cancelamento:["chip_ativado","chip_cancelamento_enviado"],
  cancelado:["chip_ativado","chip_cancelamento_enviado","chip_cancelado"],
  reativacao_solicitada:["chip_ativado","chip_cancelamento_enviado","chip_cancelado","chip_reativacao_solicitada"],
  inativo:["chip_inativado"],
};
for (const [index,status] of expected.entries()) {
  let id=null;
  try {
    if(!carrier || !supplier) throw new Error("Catálogo TESTE indisponível.");
    id=result(await c.rpc("save_chip",{p_data:{iccid:"890000"+String(index+1).padStart(14,"0"),msisdn:"55000000000"+String(index+1),imei:"",carrier_id:carrier,supplier_id:supplier,purchase_date:day,notes:"TESTE "+status},p_duplicate_ids:[]}),"Criar chip TESTE");
    for (const action of actions[status]) {
      const row=result(await c.from("chips").select("revision").eq("id",id).single(),"Ler revisão chip TESTE");
      result(await c.rpc("chip_action",{p_id:id,p_revision:row.revision,p_action:action,p_activation_date:action==="chip_ativado"?day:null}),"Transição "+action);
    }
    const actual=result(await c.from("chips").select("status").eq("id",id).single(),"Ler situação chip TESTE");
    if(actual.status!==status) throw new Error("Situação solicitada não foi atingida.");
    fixtures.chips[status]={id,error:null};
    console.log("Fixture "+status+": criada.");
  } catch(e) {
    fixtures.chips[status]={id,error:e.message};
    console.log("Fixture "+status+": Falhou ("+e.message+").");
  }
}
writeFileSync(process.env.LOCAL_FIXTURE_FILE, JSON.stringify(fixtures), {mode:0o600});
console.log("Preparação concluída; testes verificarão todas as situações sem contornar o esquema.");

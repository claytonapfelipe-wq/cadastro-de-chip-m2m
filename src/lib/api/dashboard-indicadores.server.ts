import {projected,type PlanRow} from "../service-plan";
import { analyzeMargins, type ActiveLine } from "@/lib/margins";
import { addMonths, addDays, format, parseISO } from "date-fns";
import { requireActiveAdmin } from "./core.server";
import { operationalSummary,type Classification, reviewActiveLines, reviewCutoff, type ReviewLine, pendingGroups, financialFilter, pageSize, type FinancialFilter } from "@/lib/financial-lines";
import { chipRowSchema, todayBR, ALERT_DAYS } from "@/lib/chip-rules";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireActiveUser } from "./suppliers.server";
import { AppError } from "./core.server";

type DB = SupabaseClient<Database>;
type UntypedDB = SupabaseClient;

function verificar<T extends { error: { message: string } | null }>(result: T): T {
  if (result.error) throw new AppError(result.error.message);
  return result;
}

/** Indicadores adicionais lidos do banco, sem alterar registros. */
export async function dashboardIndicadores(caller: DB, userId: string) {
  await requireActiveUser(caller, userId);
  const db = caller as unknown as UntypedDB;
  const agora = Date.now();
  const desde7 = new Date(agora - 7 * 86400000).toISOString();
  const desde30 = new Date(agora - 30 * 86400000).toISOString();

  const today = todayBR();
  const limit = format(addDays(parseISO(today), ALERT_DAYS), "yyyy-MM-dd");
  const counts = () => db.from("chips").select("id", { count: "exact", head: true });
  const contagens = await Promise.all([
    db.from("customers").select("id", { count: "exact", head: true }),
    db.from("customers").select("id", { count: "exact", head: true }).eq("active", true),
    db.from("customers").select("id", { count: "exact", head: true }).gte("created_at", desde7),
    db.from("customers").select("id", { count: "exact", head: true }).gte("created_at", desde30),
    db.from("suppliers").select("id", { count: "exact", head: true }),
    db.from("suppliers").select("id", { count: "exact", head: true }).eq("active", true),
    db.from("resellers").select("id", { count: "exact", head: true }),
    db.from("resellers").select("id", { count: "exact", head: true }).eq("active", true),
    counts().eq("status", "ativo").or("imei.is.null,imei.eq."),
    counts().eq("status", "aguardando_ativacao").lt("activation_deadline", today),
    counts().eq("status", "aguardando_ativacao").gte("activation_deadline", today).lte("activation_deadline", limit),
  ]);
  // Uma falha em um contador operacional não deve ocultar a previsão financeira.
  const totais = contagens.slice(0, 8).map((r) => verificar(r).count ?? 0);
  const [imei, vencida, proxima] = contagens.slice(8).map((r) =>
    r.error ? undefined : (r.count ?? undefined),
  );
  const clientes = totais[0] ?? 0;
  const clientesAtivos = totais[1] ?? 0;
  const clientes7 = totais[2] ?? 0;
  const clientes30 = totais[3] ?? 0;
  const fornecedores = totais[4] ?? 0;
  const fornecedoresAtivos = totais[5] ?? 0;
  const revendedores = totais[6] ?? 0;
  const revendedoresAtivos = totais[7] ?? 0;

  const base = {
    pendencias: { imei, vencida, proxima },
    clientes: { total: clientes, ativos: clientesAtivos, inativos: clientes - clientesAtivos, ultimos7: clientes7, ultimos30: clientes30 },
    fornecedores: { total: fornecedores, ativos: fornecedoresAtivos, inativos: fornecedores - fornecedoresAtivos },
    revendedores: { total: revendedores, ativos: revendedoresAtivos, inativos: revendedores - revendedoresAtivos },
    financeiro: null as null | {
      operational:ReturnType<typeof operationalSummary>;
      review: ReturnType<typeof reviewActiveLines>;
      clientes_cents: number;
      semPlano:number;
      inativosComLinha:number;
      custoInativos:number;
      meses:{month:string;amount:number}[];
      clientes_com_linhas: number;
      clientes_sem_preco: number;
      margins: ReturnType<typeof analyzeMargins>["summary"];
      clientes: (ReturnType<typeof analyzeMargins>["customers"][number] & {nome:string})[];
      revendedores_cents: number;
      competencia: string;
      revendedores: { id: string; nome: string; veiculos: number; chips: number; previsto_cents: number }[];
    },
  };

  const { data: administrador, error: adminError } = await caller.rpc("is_active_admin", { _user_id: userId });
  if (adminError) throw new AppError(adminError.message);
  if (!administrador) return base;

  // Receita projetada por cliente = valores de venda das linhas ativas vinculadas.
  // Não são recebimentos, faturas emitidas ou pagamentos conciliados.
  const linhas: (ActiveLine & PlanRow & ReviewLine & {operational_review:string|null})[] = [];
  let lastId: string | undefined;
  for (;;) {
    const query = caller.from("chips")
      .select("id,client_id,reseller_id,cost_cents,sale_cents,plan_due,plan_months,plan_start,plan_cents,msisdn,iccid,imei,vehicle_plate,last_connection_at,operational_review")
      .eq("status", "ativo").is("reseller_id", null)
      .order("id").limit(1000);
    if (lastId) query.gt("id", lastId);
    const page = verificar(await query).data ?? [];
    if (!page.length) break;
    linhas.push(...page);
    lastId = page[page.length - 1]!.id;
  }
  const ids = [...new Set(linhas.flatMap(l=>l.client_id?[l.client_id]:[]))];
  const inactive=new Set<string>();
  const nomes = new Map<string, string>();
  for (let inicio = 0; inicio < ids.length; inicio += 200) {
    const r = verificar(await db.from("customers").select("id,name,active").in("id", ids.slice(inicio, inicio + 200)));
    for (const item of r.data ?? []) { nomes.set(item.id, item.name); if(item.active===false) inactive.add(item.id); }
  }
  const stopped = linhas.filter(l=>l.client_id && inactive.has(l.client_id));
  const billed=linhas.filter(l=>l.client_id && !inactive.has(l.client_id));
  const {customers,summary}=analyzeMargins(linhas.map(l=>l.client_id && inactive.has(l.client_id)?{...l,client_id:null}:l));
  const listaClientes = customers
    .map((c) => ({ ...c, nome: nomes.get(c.id) ?? "Cliente sem cadastro acessível" }))
    .sort((a, b) => b.previsto_cents - a.previsto_cents || a.nome.localeCompare(b.nome, "pt-BR"));

  // Reutiliza a mesma regra de preços, veículos e serviços da aba Revendedores.
  const { data: apuracao, error: erroApuracao } = await caller.rpc("reseller_dashboard" as never, {} as never);
  if (erroApuracao) throw new AppError(erroApuracao.message);
  const r = apuracao as unknown as {
    competence: string;
    rows: { id: string; name: string; active: boolean; vehicles: number; chip_count: number; amount_cents: number }[];
  };
  const listaRevendedores = (r.rows ?? []).filter((item) => item.active)
    .map((item) => ({
      id: item.id, nome: item.name, veiculos: item.vehicles,
      chips: item.chip_count, previsto_cents: item.amount_cents,
    })).sort((a, b) => b.previsto_cents - a.previsto_cents || a.nome.localeCompare(b.nome, "pt-BR"));

  const meses=Array.from({length:12},(_,i)=>{
    const key=format(addMonths(parseISO(today),i),"yyyy-MM");
    return {month:key,amount:billed.reduce((sum,l)=>sum+projected(l,key),0)};
  });
  base.financeiro = {
    operational:operationalSummary(linhas),
    review:reviewActiveLines(linhas,agora),
    meses,
    semPlano:billed.filter(l=>!l.plan_months).length,
    inativosComLinha:stopped.length,
    custoInativos:stopped.reduce((sum,l)=>sum+(l.cost_cents??0),0),
    margins: summary,
    clientes_cents: meses[0]!.amount,
    clientes_com_linhas: listaClientes.length,
    clientes_sem_preco: listaClientes.reduce((n, c) => n + c.sem_preco, 0),
    clientes: listaClientes,
    revendedores_cents: listaRevendedores.reduce((n, r) => n + r.previsto_cents, 0),
    competencia: r.competence,
    revendedores: listaRevendedores,
  };
  return base;
}


export async function financialLines(db: DB, userId: string, input: FinancialFilter) {
  await requireActiveAdmin(db, userId);
  const { group, page, q } = financialFilter.parse(input);
  let query = lineQuery(db,group,false);
  if (["recentes","antigas","identificadas","inventario"].includes(group)) query=query.order("cost_cents",{ascending:false,nullsFirst:false});
  if (input.lineId) query = query.eq("id", input.lineId);
  if (q) query = query.or(`iccid.ilike.*${q}*,msisdn.ilike.*${q}*,imei.ilike.*${q}*,vehicle_plate.ilike.*${q}*`);
  const result = verificar(
    await query
      .order("iccid")
      .order("id")
      .range(page * pageSize, (page + 1) * pageSize - 1),
  );
  const rows = result.data ?? [];
  const ids = rows.flatMap((r) => (r.client_id ? [r.client_id] : []));
  const customers = ids.length
    ? verificar(await db.from("customers").select("id,name,active").in("id", ids)).data
    : [];
  const names = new Map(customers?.map((c) => [c.id, c.name]));
  return {
    total: result.count ?? 0,
    rows: rows.map((r) => ({
      ...chipRowSchema.parse({
        ...r,
        carrier_name: r.carriers?.name ?? "",
        supplier_name: r.suppliers?.company_name ?? "",
      }),
      destination:r.operational_review,
      lastConnection:r.last_connection_at,
      holder: r.client_id ? (names.get(r.client_id) ?? "Cliente") : (r.resellers?.name ?? null),
      fee:
        group === "cancelamento"
          ? r.cancellation_fee_cents
          : group === "reativacao"
            ? r.reactivation_fee_cents
            : null,
    })),
  };
}

export async function companyFinance(caller:DB,userId:string,month:string) {
  await requireActiveAdmin(caller,userId);
  const {companyFinanceSchema}=await import("../company-finance");
  const {data,error}=await caller.rpc("company_finance" as never,{p_month:month} as never);
  if(error) throw new AppError("Não foi possível consultar o consolidado financeiro.");
  return companyFinanceSchema.parse(data);
}

function lineQuery(db:DB,group:FinancialFilter["group"],head:boolean) {
  let query = db
    .from("chips")
    .select("*,carriers(name),suppliers(company_name),resellers(name)", { count: "exact", head });
  // Mesmos recortes de dashboard_geral e da previsão de clientes.
  switch (group) {
    case "estoque":
      query = query.in("status", ["ativo", "aguardando_ativacao"]);
      break;
    case "vinculadasSemImei":
      query = query.eq("status","ativo").or("client_id.not.is.null,reseller_id.not.is.null").or("imei.is.null,imei.eq.");
      break;
    case "semRevisao":
    case "emEstoque":
    case "interno":
    case "identificar":
    case "avaliarCancelamento":
      query=query.eq("status","ativo").is("client_id",null).is("reseller_id",null);
      query=group==="semRevisao"?query.is("operational_review",null):query.eq("operational_review",group);
      break;
    case "recentes":
    case "antigas":
    case "identificadas":
    case "inventario":
    case "livresComImei":
    case "livresSemImei":
    case "ociosas":
    case "livres":
      if (group==="recentes") query=query.gte("last_connection_at",reviewCutoff(Date.now()));
      if (group==="antigas") query=query.lt("last_connection_at",reviewCutoff(Date.now()));
      if (group==="identificadas") query=query.is("last_connection_at",null)
        .or("and(imei.not.is.null,imei.neq.),and(vehicle_plate.not.is.null,vehicle_plate.neq.)");
      if (group==="inventario") query=query.is("last_connection_at",null)
        .or("imei.is.null,imei.eq.").or("vehicle_plate.is.null,vehicle_plate.eq.");
      if (group==="livresComImei") query=query.not("imei","is",null).neq("imei","");
      if (group==="livresSemImei") query=query.or("imei.is.null,imei.eq.");
      if (group === "ociosas") query = query.gt("cost_cents", 0);
      query = query.eq("status", "ativo").is("client_id", null).is("reseller_id", null);
      break;
    case "uso":
    case "venda":
      query = query.eq("status", "ativo").or("client_id.not.is.null,reseller_id.not.is.null");
      if (group === "venda") query = query.or("sale_cents.is.null,sale_cents.eq.0");
      break;
    case "clientes":
    case "mensalidades":
      query = query.eq("status", "ativo").not("client_id", "is", null);
      if (group === "mensalidades") query = query.or("sale_cents.is.null,sale_cents.lte.0");
      break;
    case "custoAtivo":
      query = query.eq("status", "ativo").or("cost_cents.is.null,cost_cents.lte.0");
      break;
    case "custo":
      query = query.is("cost_cents", null);
      break;
    case "cancelamento":
      query = query.gt("cancellation_fee_cents", 0);
      break;
    case "reativacao":
      query = query.gt("reactivation_fee_cents", 0);
      break;
  }
  return query;
}

export async function financialPending(db:DB,userId:string) {
  await requireActiveAdmin(db,userId);
  return Promise.all(pendingGroups.map(async group=>{
    const result = verificar(await lineQuery(db,group,true));
    if(result.count===null) throw new AppError("Contagem de pendências indisponível.");
    return {group,count:result.count};
  }));
}

export async function classifyLine(db:DB,userId:string,data:Classification){
 await requireActiveAdmin(db,userId);
 verificar(await db.rpc("classify_free_line",{p_id:data.id,p_revision:data.revision,p_kind:data.kind}));
 return true;
}

export async function classifyBatch(db:DB,userId:string,data:import("../financial-lines").LineBatch){
 await requireActiveAdmin(db,userId);
 return verificar(await db.rpc("classify_free_batch",{p_rows:data.rows,p_kind:data.kind})).data;
}

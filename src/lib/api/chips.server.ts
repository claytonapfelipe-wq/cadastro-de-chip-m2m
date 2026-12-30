import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { z } from "zod";
import {
  chipSaveSchema,
  chipActionSchema,
  chipFilterSchema,
  chipListSchema,
} from "@/lib/chip-rules";
import { requireActiveUser, listSuppliers } from "./suppliers.server";
import { AppError } from "./core.server";
type DB = SupabaseClient<Database>;

/**
 * Traduz o erro do banco para uma mensagem em portugues que diz o que
 * aconteceu. Antes, tudo que nao fosse um codigo conhecido virava
 * "Nao foi possivel concluir a operacao" — e a causa real se perdia. Foi
 * exatamente assim que "Acesso negado" do CPF chegou ao dono sem explicacao.
 */
export function fail(e: { code: string; message: string; details?: string | null }): never {
  console.error("[banco]", e.code, e.message?.slice(0, 300));
  // O banco ja responde em portugues nos casos tratados: repassa como esta.
  if (["22023", "23505", "23514", "23503", "40001", "P0002", "42501"].includes(e.code)) {
    if (e.code === "42501") throw new AppError("Acesso negado: seu usuário não tem permissão para esta ação.");
    if (e.code === "40001") throw new AppError(e.message || "Registro alterado por outro usuário. Atualize e tente novamente.");
    if (e.code === "23514") throw new AppError(e.message || "Os dados não respeitam uma regra do sistema.");
    if (e.code === "23503") throw new AppError("Este registro está em uso por outro cadastro e não pode ser alterado agora.");
    throw new AppError(e.message || "Não foi possível concluir a operação.");
  }
  if (e.code === "23505") throw new AppError("Este valor já está cadastrado.");
  if (e.code === "42P01" || e.code === "42703") throw new AppError("O sistema está desatualizado com o banco. Avise o suporte.");
  if (e.code === "53300" || e.code === "57P03") throw new AppError("O banco está sobrecarregado. Tente novamente em instantes.");
  if (e.code?.startsWith("08")) throw new AppError("Sem conexão com o banco de dados. Tente novamente.");
  throw new AppError(e.message
    ? `Erro no banco (${e.code}): ${e.message}`
    : "Não foi possível concluir a operação.");
}
export async function listChips(caller: DB, userId: string, raw: z.input<typeof chipFilterSchema>) {
  await requireActiveUser(caller, userId);
  const filter = chipFilterSchema.parse(raw);
  const r = await caller.rpc("list_chips", { p_filter: filter });
  if (r.error) fail(r.error);
  const result = chipListSchema.parse(r.data);
  const ids = [...new Set(result.rows.flatMap(row => row.client_id ? [row.client_id] : []))];
  const names = new Map<string, {name:string; active:boolean; email:string|null}>();
  if (ids.length) {
    const customers = await caller.from("customers").select("id,name,active,email").in("id", ids);
    if (customers.error) fail(customers.error);
    for (const customer of customers.data ?? []) names.set(customer.id, customer);
  }
  return { ...result, rows: result.rows.map(row => ({
    ...row, client_name: row.client_id ? names.get(row.client_id)?.name ?? null : null,
    client_email: row.client_id ? names.get(row.client_id)?.email ?? null : null,
    client_active: row.client_id ? names.get(row.client_id)?.active ?? false : false,
  })) };
}
export async function chipOptions(caller: DB, userId: string) {
  const { suppliers, carriers } = await listSuppliers(caller, userId);
  return {
    suppliers: suppliers.map((s) => ({
      id: s.id,
      company_name: s.company_name,
      active: s.active,
      carrier_ids: s.carrier_ids,
    })),
    carriers,
  };
}
export type ChipImeiConflict = {
  id: string;
  iccid: string;
  imei: string;
  status: string;
  vinculado_cliente: boolean;
  vinculado_revendedor: boolean;
};
export type ChipImeiCheck = {
  total: number;
  unchanged: boolean;
  rows: ChipImeiConflict[];
};
/** A busca é validada no banco, sem expor dados pessoais de clientes. */
export async function checkChipImei(caller: DB,userId:string,imei:string,excludeId:string|null):Promise<ChipImeiCheck>{
  await requireActiveUser(caller,userId);
  const r=await caller.rpc("check_chip_imei_conflicts" as never,{
    p_imei:imei,p_exclude_id:excludeId,
  } as never);
  if(r.error) fail(r.error);
  return r.data as unknown as ChipImeiCheck;
}
export async function saveChip(caller: DB, userId: string, raw: z.input<typeof chipSaveSchema>) {
  await requireActiveUser(caller, userId);
  const { form, duplicateIds, holder, imeiConfirmed } = chipSaveSchema.parse(raw);
  if (form.imei?.trim()) {
    const check=await checkChipImei(caller,userId,form.imei,form.id??null);
    if (!check.unchanged && check.total>0 && !imeiConfirmed) {
      return { ok:false as const,kind:"imei" as const,conflicts:check };
    }
  }
  const r = holder ? await caller.rpc("save_chip_with_holder" as never, {p_data:form,p_duplicate_ids:duplicateIds,p_expected:holder.expected,p_customer:holder.customer,p_reason:holder.reason??null} as never) : await caller.rpc("save_chip", { p_data: form, p_duplicate_ids: duplicateIds });
  if (r.error?.code === "P0001") {
    let ids: string[] = [];
    try {
      const parsed: unknown = JSON.parse(r.error.details);
      if (Array.isArray(parsed) && parsed.every((x) => typeof x === "string")) ids = parsed;
    } catch {
      /* handled as an error below */
    }
    if (ids.length) return { ok: false as const,kind:"linha" as const, duplicateIds: ids, message: r.error.message };
  }
  if (r.error) fail(r.error);
  return { ok: true as const, id: r.data as string };
}
export async function actOnChip(caller: DB, userId: string, raw: z.input<typeof chipActionSchema>) {
  await requireActiveUser(caller, userId);
  const d = chipActionSchema.parse(raw);
  const r = await caller.rpc("chip_action", {
    p_id: d.id,
    p_revision: d.revision,
    p_action: d.action,
    p_activation_date: (d.activation_date ?? null) as never,
  });
  if (r.error) fail(r.error);
  return { id: r.data };
}
export async function chipHistory(caller: DB, userId: string, id: string, page: number) {
  await requireActiveUser(caller, userId);
  const r = await caller
    .from("chip_history")
    .select("*", { count: "exact" })
    .eq("chip_id", id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(page * 25, page * 25 + 24);
  if (r.error) fail(r.error);
  return { entries: r.data ?? [], total: r.count ?? 0, pageSize: 25 };
}

/** Totais globais, sem depender da página atual; respeita a política de leitura existente. */
export async function stockSummary(caller: DB, userId: string) {
  await requireActiveUser(caller,userId);
  const results=await Promise.all([
    caller.from("chips").select("id",{count:"exact",head:true}).eq("status","aguardando_ativacao").is("client_id",null),
    caller.from("chips").select("id",{count:"exact",head:true}).eq("status","aguardando_ativacao").not("client_id","is",null),
    caller.from("chips").select("id",{count:"exact",head:true}).eq("status","ativo").not("client_id","is",null),
    caller.from("chips").select("id",{count:"exact",head:true}).eq("status","ativo").is("client_id",null),
    caller.from("chips").select("id",{count:"exact",head:true}).eq("status","em_cancelamento"),
    caller.from("chips").select("id",{count:"exact",head:true}).eq("status","cancelado"),
    caller.from("chips").select("id",{count:"exact",head:true}).eq("status","reativacao_solicitada"),
    caller.from("chips").select("id",{count:"exact",head:true}).eq("status","inativo"),
    caller.from("chips").select("id",{count:"exact",head:true}).eq("status","descartado" as never),
  ]);
  for(const r of results) if(r.error) fail(r.error);
  // "reativacao_solicitada", "inativo" e "descartado" existiam no banco mas nao
  // apareciam no painel: era por isso que o total nao fechava com a soma.
  return {available:results[0]!.count??0,reserved:results[1]!.count??0,linked:results[2]!.count??0,unlinked:results[3]!.count??0,canceling:results[4]!.count??0,canceled:results[5]!.count??0,reactivating:results[6]!.count??0,inactive:results[7]!.count??0,discarded:results[8]!.count??0};
}

/** Le o papel do usuario logado. O descarte e exclusivo do administrador. */
async function currentRole(caller: DB, userId: string): Promise<string|null> {
  const r = await caller.from("user_roles").select("role").eq("user_id", userId).maybeSingle();
  if (r.error) fail(r.error);
  return (r.data?.role as string | undefined) ?? null;
}

function requireAdmin(role: string|null|undefined){
  if(role!=="administrador") throw new AppError("Somente administrador pode dar baixa definitiva.");
}

/** Descarte definitivo: exige motivo, grava autor e data, e nao tem volta. */
export async function discardChip(caller: DB, userId: string, raw: unknown) {
  const d = z.object({
    id: z.string().uuid(),
    revision: z.number().int().positive(),
    reason: z.string().min(1),
    note: z.string().max(500).optional(),
  }).strict().parse(raw);
  // Quem descarta e identificado pelo CPF do proprio cadastro, conferido no
  // banco. Nao e mais exclusivo do administrador: o colaborador tambem faz.
  const r = await caller.rpc("discard_chip" as never, {
    p_id: d.id, p_revision: d.revision, p_reason: d.reason, p_note: d.note ?? null, p_cpf: await confirmedCpf(caller,userId),
  } as never);
  if (r.error) fail(r.error);
  return { id: r.data as unknown as string };
}

/** Corrige um chip que entrou como inativo mas que a operadora cancelou. */
export async function revertInactiveChip(caller: DB, userId: string, raw: unknown) {
  const d = z.object({
    id: z.string().uuid(),
    effective: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }).strict().parse(raw);
  const r = await caller.rpc("revert_inactive_to_canceled" as never, {
    p_id: d.id, p_effective: d.effective, p_cpf: await confirmedCpf(caller,userId),
  } as never);
  if (r.error) fail(r.error);
  return { id: r.data as unknown as string };
}

export async function addDisposalReason(caller: DB, userId: string, raw: unknown) {
  await requireActiveUser(caller,userId);
  const d = z.object({ label: z.string().trim().min(3).max(80) }).strict().parse(raw);
  const r = await caller.rpc("add_disposal_reason" as never, { p_label: d.label } as never);
  if (r.error) fail(r.error);
  return r.data as unknown as string;
}

// Invocado apenas depois da confirmação do PIN no servidor.
async function confirmedCpf(caller:DB,userId:string) {
  const profile=await myProfile(caller,userId);
  const cpf=profile?.cpf?.replace(/\D/g,"");
  if(profile?.id!==userId || !cpf || cpf.length!==11)
    throw new AppError("Peça ao administrador para completar o CPF do seu cadastro.");
  return cpf;
}

export async function myProfile(caller: DB, userId: string) {
  await requireActiveUser(caller,userId);
  const r = await caller.rpc("my_profile" as never, {} as never);
  if (r.error) fail(r.error);
  return r.data as unknown as { id: string; cpf: string | null; full_name: string; role: string };
}

export async function disposalReasons(caller: DB, userId: string) {
  await requireActiveUser(caller,userId);
  // Lido por RPC: a tela nao depende de os tipos gerados conhecerem a tabela.
  const r = await caller.rpc("disposal_reason_options" as never, {} as never);
  if(r.error) fail(r.error);
  return (r.data ?? []) as unknown as {code:string;label:string}[];
}

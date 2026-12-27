import { invoiceSchema, reconcile, type Invoice } from "@/lib/invoice";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { addDays, format, parseISO } from "date-fns";
import { fromZonedTime } from "date-fns-tz";
import { requireActiveAdmin, AppError } from "./core.server";
import { quality, scan } from "./quality.server";
import { categories } from "@/lib/quality";
import { ACTION_LABELS, CHIP_LABELS } from "@/lib/chip-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { financialReport, reportFilter, table, type Filter, type Cell } from "@/lib/reports";
type DB = SupabaseClient<Database>;
const midnight = (day: string) =>
  fromZonedTime(day + "T00:00:00", "America/Sao_Paulo").toISOString();
async function read(db: DB, user: string, f: Filter) {
  if (f.kind === "qualidade") {
    const audit = await quality(db, user);
    const rows: Cell[][] = [];
    audit.results.forEach((r, i) => {
      const common = [i + 1, categories[r.category], r.reason];
      for (const c of r.customers)
        rows.push([
          ...common,
          c.name,
          c.document,
          null,
          null,
          null,
          null,
          c.active ? "Ativo" : "Inativo",
        ]);
      for (const l of r.lines)
        rows.push([
          ...common,
          [l.client, l.reseller].filter(Boolean).join(" / "),
          null,
          l.msisdn,
          l.iccid,
          l.imei,
          l.vehicle_plate,
          CHIP_LABELS[l.status],
        ]);
    });
    return table(
      f,
      [
        "Grupo",
        "Categoria",
        "Motivo",
        "Titular",
        "CPF/CNPJ",
        "Linha",
        "ICCID",
        "IMEI",
        "Placa",
        "Situação",
      ],
      rows,
      "Uma linha por ocorrência. Um registro pode gerar mais de um alerta. Compare os membros do grupo antes de corrigir.",
    );
  }
  if (f.kind === "eventos") {
    const rows: Cell[][] = [];
    let cursor = 0;
    for (;;) {
      let q = db
        .from("chip_history")
        .select("id,chip_id,created_at,action,actor_name,after_data")
        .in("action", [
          "chip_cancelamento_enviado",
          "chip_nao_cancelado",
          "chip_cancelado",
          "chip_reativacao_solicitada",
          "chip_reativado",
          "chip_conferencia_reativado",
        ])
        .order("id")
        .gt("id", cursor)
        .limit(1000);
      if (f.from) q = q.gte("created_at", midnight(f.from));
      if (f.to) q = q.lt("created_at", midnight(format(addDays(parseISO(f.to), 1), "yyyy-MM-dd")));
      const { data, error } = await q;
      if (error) throw new AppError(error.message);
      if (!data.length) break;
      for (const e of data) {
        const a = e.after_data as Record<string, unknown>;
        rows.push([
          formatDateTimeBR(e.created_at),
          ACTION_LABELS[e.action] ?? e.action,
          String(a["msisdn"] ?? ""),
          String(a["iccid"] ?? ""),
          e.actor_name,
          e.chip_id,
        ]);
        cursor = e.id;
      }
    }
    return table(
      f,
      ["Registro (Brasília)", "Evento", "Linha", "ICCID", "Responsável", "ID do chip"],
      rows.reverse(),
      "Histórico por data de registro, incluindo solicitações, reenvios e confirmações. Cada linha representa um evento.",
    );
  }
  const lines = await scan((after) => {
    let q = db
      .from("chips")
      .select(
        "id,client_id,reseller_id,cost_cents,sale_cents,msisdn,iccid,status,supplier_id,carrier_id,carriers(name),suppliers(company_name)",
      )
      .in(
        "status",
        f.kind === "situacao"
          ? ["ativo", "cancelado", "em_cancelamento"]
          : f.kind === "custos"
            ? ["ativo", "aguardando_ativacao"]
            : ["ativo"],
      )
      .order("id")
      .limit(1000);
    if (f.kind === "clientes") q = q.not("client_id", "is", null);
    if (f.kind === "ociosas")
      q = q.is("client_id", null).is("reseller_id", null).gt("cost_cents", 0);
    return after ? q.gt("id", after) : q;
  });
  const names = new Map<string, string>();
  if (["clientes", "perdas", "pendencias"].includes(f.kind)) {
    const clients = await scan((after) => {
      const q = db.from("customers").select("id,name").order("id").limit(1000);
      return after ? q.gt("id", after) : q;
    });
    for (const c of clients) names.set(c.id, c.name);
  }
  return financialReport(
    f,
    lines.map((l) => ({
      ...l,
      supplier: l.suppliers?.company_name ?? l.supplier_id,
      carrier: l.carriers?.name ?? l.carrier_id,
    })),
    names,
  );
}

export async function prepareReport(db: DB, admin: DB, user: string, raw: Filter) {
  await requireActiveAdmin(db, user);
  const filter = reportFilter.parse(raw);
  const data = await read(db, user, filter);
  if (data.rows.length > 10000)
    throw new AppError("Mais de 10.000 registros. Refine a pesquisa ou o período.");
  const generated = formatDateTimeBR(new Date());
  const { error } = await admin.from("audit_log").insert({
    actor_id: user,
    action: "exportacao_preparada",
    entity_type: "exportacao",
    after_data: {
      module: filter.kind,
      format: "xlsx",
      count: data.rows.length,
      from: filter.from,
      to: filter.to,
      filtered: Boolean(filter.q),
    },
  });
  if (error) throw new AppError("Não foi possível registrar a exportação.");
  return { filter, data, generated };
}

export async function reviewInvoice(db: DB, admin: DB, user: string, raw: Invoice) {
  await requireActiveAdmin(db, user);
  const { supplier, month, charges } = invoiceSchema.parse(raw);
  const vendor = await db.from("suppliers").select("company_name").eq("id", supplier).single();
  if (!vendor.data || vendor.error) throw new AppError("Fornecedor não encontrado.");
  const chips = await scan((after) => {
    const query = db
      .from("chips")
      .select("id,iccid,msisdn,cost_cents,status,cancellation_effective_at")
      .eq("supplier_id", supplier)
      .order("id")
      .limit(1000);
    return after ? query.gt("id", after) : query;
  });
  const rows = reconcile(charges, chips);
  const { data: review, error } = await admin
    .from("audit_log")
    .insert({
      actor_id: user,
      action: "exportacao_preparada",
      entity_type: "exportacao",
      after_data: {
        module: "faturas",
        total: rows.reduce((sum, r) => sum + r.cents, 0),
        format: "xlsx",
        supplier,
        month,
        count: rows.length,
        flagged: rows.filter((r) => r.issues).length,
      },
    })
    .select("id")
    .single();
  if (error || !review) throw new AppError("Não foi possível registrar a conferência.");
  return { review: review.id, rows, supplier: vendor.data.company_name, month };
}

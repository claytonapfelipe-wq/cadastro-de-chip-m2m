import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { AppError } from "./core.server";
import { reviewRecords, freePageSize, isUnlinked, normalizeText } from "@/lib/quality";
import { chipRowSchema } from "@/lib/chip-rules";
import { customerRow } from "@/lib/customer-rules";
type DB = SupabaseClient<Database>;
async function requireReview(db: DB) {
  const { data, error } = await db.rpc("can_review_quality" as never);
  if (error || !data) throw new AppError("Sem acesso à conferência de qualidade.");
}

export async function scan<T extends { id: string }>(
  read: (
    after: string | undefined,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
) {
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await read(rows.at(-1)?.id);
    if (error) throw new AppError(error.message);
    if (!data?.length) return rows;
    rows.push(...data);
  }
}

export async function quality(db: DB, _userId: string) {
  await requireReview(db);
  const [customers, lines, resellers] = await Promise.all([
    scan((after) => {
      const q = db
        .from("customers")
        .select("id,name,active,email,phone,document,cep,logradouro,numero,bairro,cidade,uf,pais")
        .order("id")
        .limit(1000);
      return after ? q.gt("id", after) : q;
    }),
    scan((after) => {
      const q = db
        .from("chips")
        .select("id,msisdn,iccid,status,imei,vehicle_plate,sale_cents,client_id,reseller_id")
        .order("id")
        .limit(1000);
      return after ? q.gt("id", after) : q;
    }),
    scan((after) => {
      const q = db.from("resellers").select("id,name,active").order("id").limit(1000);
      return after ? q.gt("id", after) : q;
    }),
  ]);
  return {
    customers: customers.length,
    lines: lines.length,
    free: lines.filter(isUnlinked).length,
    results: reviewRecords(customers, lines, resellers),
  };
}

export async function qualityItem(
  db: DB,
  _userId: string,
  item: { id: string; type: "chip" | "customer" },
) {
  await requireReview(db);
  if (item.type === "customer") {
    const [client, lines] = await Promise.all([
      db.from("customers").select("*").eq("id", item.id).single(),
      db.from("chips").select("id", { count: "exact", head: true }).eq("client_id", item.id),
    ]);
    if (client.error || lines.error) throw new AppError("Não foi possível consultar o cliente.");
    return {
      type: "customer" as const,
      row: customerRow.parse({ ...client.data, chip_count: lines.count ?? 0 }),
    };
  }
  const { data, error } = await db
    .from("chips")
    .select("*,carriers(name),suppliers(company_name)")
    .eq("id", item.id)
    .single();
  if (error) throw new AppError("Não foi possível consultar a linha.");
  return {
    type: "chip" as const,
    row: chipRowSchema.parse({
      ...data,
      carrier_name: data.carriers?.name ?? "",
      supplier_name: data.suppliers?.company_name ?? "",
    }),
  };
}

export async function unlinkedLines(db: DB, _userId: string, filter: { page: number; q: string }) {
  await requireReview(db);
  const term = normalizeText(filter.q);
  let query = db
    .from("chips")
    .select("id,msisdn,iccid,status,imei,vehicle_plate,client_id,reseller_id", { count: "exact" })
    .eq("status", "ativo")
    .is("client_id", null)
    .is("reseller_id", null);
  if (term)
    query = query.or(
      ["msisdn", "iccid", "imei", "vehicle_plate"]
        .map((field) => field + ".ilike.*" + term + "*")
        .join(","),
    );
  const start = filter.page * freePageSize;
  const { data, error, count } = await query
    .order("iccid")
    .order("id")
    .range(start, start + freePageSize - 1);
  if (error) throw new AppError("Falha ao consultar linhas sem vínculo.");
  return { rows: data ?? [], total: count ?? 0 };
}

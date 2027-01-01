const labels: Record<string, string> = {
  name: "Nome",
  section: "Seção",
  fields: "Campos alterados",
  stage: "Etapa",
  tech: "Tecnologia",
  model: "Modelo",
  plate: "Placa",
  vehicle: "Veículo",
  platform: "Mensalidade da plataforma",
  discarded: "Descarte",
  parent: "Modelo principal",
  operation: "Operação",
  attempts: "Tentativas",
  closed: "Encerrado",
  fee_cents: "Taxa",
  price_cents: "Valor",
  field: "Campo",
  unit_cents: "Valor unitário",
  minimum_cents: "Valor mínimo",
  chip_unit_cents: "Valor por chip",
  vehicle_unit_cents: "Valor por veículo",
  paid_cents: "Valor pago",
  total_cents: "Total",
  cancellation_fee_cents: "Taxa de cancelamento",
  reactivation_fee_cents: "Taxa de reativação",
  result: "Resultado",
  deadline: "Prazo",
  role: "Perfil de acesso",
  full_name: "Nome completo",
  username: "Usuário",
  serial: "ID da AirTag",
  msisdn: "Linha",
  iccid: "ICCID",
  imei: "IMEI",
  vehicle_plate: "Placa",
  vehicle_model: "Veículo",
  tracker_model: "Modelo do rastreador",
  tracker_mode: "Modalidade",
  installation_date: "Data da instalação",
  installation_technician: "Técnico",
  customer_id: "Cliente",
  client_id: "Cliente",
  reseller_id: "Revendedor",
  cost_cents: "Custo",
  sale_cents: "Mensalidade",
  plan_cents: "Valor do plano",
  plan_months: "Período em meses",
  plan_due: "Vencimento",
  status: "Situação",
  notes: "Observações",
  active: "Ativo",
  operational_review: "Classificação",
  envio_confirmado_pelo_colaborador: "Envio à operadora confirmado pelo colaborador",
  activation_date: "Ativação",
  phone: "Telefone",
  document: "Documento",
  email: "E-mail",
  reason: "Motivo",
  cancellation_sent_at: "Envio do cancelamento",
  quantity: "Quantidade",
};
function display(k: string, v: unknown) {
  if (v == null || v === "") return "—";
  if (typeof v === "boolean") return v ? "Sim" : "Não";
  if (typeof v === "number" && (k.endsWith("_cents") || k === "platform"))
    return (v / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  if (typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v)) return v.split("-").reverse().join("/");
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}
export function ChangeDetails({ before, after }: { before: unknown; after: unknown }) {
  const left = (before ?? {}) as Record<string, unknown>,
    right = (after ?? {}) as Record<string, unknown>;
  const keys = Object.keys(labels).filter(
    (k) => JSON.stringify(left[k] ?? null) !== JSON.stringify(right[k] ?? null),
  );
  if (!keys.length) return null;
  return (
    <details className="my-2 text-sm">
      <summary className="cursor-pointer text-primary">Ver alterações · {keys.length}</summary>
      <dl className="mt-2 space-y-2">
        {keys.map((k) => (
          <div key={k} className="rounded-md bg-muted p-2">
            <dt className="font-semibold">{labels[k]}</dt>
            <dd className="break-words">
              {display(k, left[k])} → {display(k, right[k])}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

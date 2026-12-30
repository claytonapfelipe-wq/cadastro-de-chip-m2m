import { CustomerEmail } from "./CustomerEmail";
import { priceReview } from "@/lib/customer-summary";
import { formatMoney } from "@/lib/money";
import { nextDue } from "@/lib/service-plan";
import { formatLocalDate, todayBR } from "@/lib/chip-rules";

type Line = {
  msisdn: string | null;
  iccid: string;
  status: string;
  client_id?: string | null | undefined;
  reseller_id?: string | null | undefined;
  notes?: string | null | undefined;
  cancellation_effective_at?: string | null | undefined;
  sale_cents?: number | null | undefined;
  cost_cents?: number | null | undefined;
  plan_due?: string | null | undefined;
  plan_months?: number | null | undefined;
  plan_cents?: number | null | undefined;
};

export function billable(line: Line, active: boolean) {
  return active && line.status === "ativo" && !!line.client_id && !line.reseller_id;
}

export function LineStatus({
  line,
  active,
  name,
  email,
}: {
  line: Line;
  active?: boolean | undefined;
  name?: string | undefined;
  email?: string | null | undefined;
}) {
  const linked = !!(line.client_id || line.reseller_id);
  const running = line.status === "ativo";
  const state: Record<string, string> = {
    aguardando_ativacao: "Bloqueada · Linha nova aguardando ativação",
    ativo: linked ? "Ativa · Vinculada" : "Ativa · Sem vínculo",
    em_cancelamento: "Em processo de cancelamento",
    cancelado: "Cancelada",
    reativacao_solicitada: "Em processo de reativação",
    inativo: line.cancellation_effective_at
      ? "Inativa · Cancelamento anterior registrado"
      : "Inativa",
    descartado: "Descartada · Baixa definitiva",
  };
  const color =
    running && linked && active !== false
      ? "border-emerald-500 bg-emerald-50 text-emerald-950 dark:bg-emerald-950 dark:text-emerald-100"
      : ["cancelado", "descartado", "inativo"].includes(line.status)
        ? "border-red-500 bg-red-50 text-red-950 dark:bg-red-950 dark:text-red-100"
        : "border-amber-500 bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-100";
  const charge = !running
    ? "Sem cobrança recorrente prevista"
    : line.reseller_id
      ? "Conferir cobrança em Revendedores"
      : !line.client_id
        ? "Sem cobrança ao cliente"
        : active === undefined
          ? "Cobrança a conferir · consulte o cliente"
          : !active
            ? "Sem cobrança prevista · cliente inativo"
            : !line.sale_cents
              ? "Conferir valor · sem preço definido"
              : line.plan_due && line.plan_months && line.plan_cents
                ? "Cobrança prevista de " +
                  formatMoney(line.plan_cents) +
                  " em " +
                  formatLocalDate(nextDue(line.plan_due, line.plan_months, todayBR()))
                : "Cobrança prevista · equivalente mensal de " + formatMoney(line.sale_cents);
  return (
    <section
      aria-label="Situação da linha"
      className={`min-w-0 space-y-1 rounded-xl border border-l-4 p-3 text-sm ${color}`}
    >
      <h3 className="break-words text-base font-bold">
        {state[line.status] || "Situação a conferir"}
      </h3>
      <p className="break-all font-semibold tabular-nums">
        Linha {line.msisdn || "sem número"} · ICCID {line.iccid}
      </p>
      {line.reseller_id ? (
        <p>Vínculo com revendedor</p>
      ) : (
        line.client_id && <p className="break-words">Cliente vinculado{name ? " · " + name : ""}</p>
      )}
      {line.client_id && !line.reseller_id && <CustomerEmail email={email} />}
      <p className="font-semibold">{charge}</p>
      {running && active && line.client_id && !line.reseller_id && line.sale_cents ? (
        <p className="font-semibold text-amber-700">{priceReview(line.plan_cents ?? line.sale_cents, line.plan_cents ? line.plan_months ?? 1 : 1)}</p>
      ) : null}
      {running && (
        <p>
          Custo mensal da linha ·{" "}
          {line.cost_cents == null ? "não informado" : formatMoney(line.cost_cents)}
        </p>
      )}
      {line.status === "em_cancelamento" && (
        <p>O custo pode continuar até a confirmação da operadora.</p>
      )}
      {line.status === "inativo" &&
        !line.cancellation_effective_at &&
        /cancelad[oa]|cancelamento/i.test(line.notes ?? "") && (
          <p className="font-semibold">
            Atenção · As observações mencionam cancelamento, mas falta a confirmação no cadastro.
            Confira com a operadora antes de ativar ou corrigir.
          </p>
        )}
    </section>
  );
}

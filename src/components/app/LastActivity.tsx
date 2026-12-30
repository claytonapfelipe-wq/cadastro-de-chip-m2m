import { CUSTOMER_ACTIONS } from "@/lib/customer-rules";
import { ACTION_LABELS } from "@/lib/chip-rules";
import { labels } from "@/lib/customer-profile";
import type { Summary } from "@/lib/customer-summary";
import { formatMoney } from "@/lib/money";

const fields: Record<string, string> = {
  ...labels,
  name: "Nome",
  email: "E-mail",
  phone: "Telefone",
  document: "CPF/CNPJ",
};
const clock = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
export function LastActivity({ summary }: { summary?: Summary | undefined }) {
  const h = summary?.latest;
  if (!h) return null;
  const label =
    CUSTOMER_ACTIONS[h.action] ??
    ACTION_LABELS[h.action] ??
    (h.action.startsWith("airtag_") ? "Alteração de AirTag" : h.action);
  const changed = h.old != null && h.new != null && (h.old !== h.new || h.months !== h.oldMonths);
  const detail = changed
    ? formatMoney(Number(h.old)) +
      " → " +
      formatMoney(Number(h.new)) +
      (h.oldMonths === h.months ? "" : " (" + h.oldMonths + " → " + h.months + " meses)")
    : h.fields
        ?.split(" · ")
        .map((k) => fields[k] ?? k)
        .join(", ");
  return (
    <div className="mt-1 text-xs font-normal text-muted-foreground whitespace-normal">
      <div>Última atualização · {clock.format(new Date(h.at))}</div>
      <strong className="text-foreground">{h.actor}</strong>
      <div>
        {label}
        {detail && " · " + detail}
      </div>
    </div>
  );
}

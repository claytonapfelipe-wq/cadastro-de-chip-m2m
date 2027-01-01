import { formatMoney } from "@/lib/money";
import type { Summary } from "@/lib/customer-summary";

type Props = { data?: Summary | undefined; active?: boolean | undefined };

export function Equipment({ data: s }: Props) {
  if (!s) return <span>Contagem indisponível</span>;
  return (
    <div className="grid grid-cols-[auto_auto_auto] gap-x-3 text-xs tabular-nums text-right">
      <span />
      <span>Ativos</span>
      <span>Inativos¹</span>
      <span className="text-left">Chips</span>
      <b>{s.lines}</b>
      <span>{s.otherLines}</span>
      <span className="text-left">Rastreadores</span>
      <b>{s.trackers}</b>
      <span>{s.otherTrackers}</span>
      <span className="text-left">AirTags</span>
      <b>{s.tags}</b>
      <span>{s.otherTags}</span>
      <span className="col-span-3 text-left text-muted-foreground">
        ¹ Todos os demais status vinculados
      </span>
    </div>
  );
}

export function PlanTotal({
  data: s,
  active = true,
  linesOnly = false,
}: Props & { linesOnly?: boolean }) {
  if (!s) return null;
  if (!active) return <span>Cadastro desativado · sem receita</span>;
  const missing = s.missing + (linesOnly ? 0 : s.tagMissing);
  const total = linesOnly ? s.lineMonthly : s.monthly;
  return (
    <div className="space-y-1 text-xs whitespace-normal">
      {linesOnly && (
        <div>
          Plano atual · {s.lines} {s.lines === 1 ? "linha ativa" : "linhas ativas"} · total das
          linhas
        </div>
      )}
      <strong>
        {missing && !total
          ? "Valor a definir"
          : (missing ? "Parcial " : "") + formatMoney(total) + "/mês"}
      </strong>
      {!linesOnly && !!s.ownLines && (
        <p>
          Inclui plataforma · {s.ownLines} linha(s) do cliente ·{" "}
          {formatMoney(s.platformMonthly ?? 0)}
        </p>
      )}
      {!!missing && (
        <p className="font-medium text-amber-700">Conferir valor · {missing} sem preço</p>
      )}
      {s.review > s.floor && (
        <p className="font-semibold text-amber-700">
          Conferir valor · {s.review - s.floor} abaixo da tabela do ciclo
        </p>
      )}
      {!!s.floor && (
        <p className="font-semibold text-destructive">
          Conferir valor · {s.floor} abaixo do mínimo mensal de R$ 35
        </p>
      )}
    </div>
  );
}

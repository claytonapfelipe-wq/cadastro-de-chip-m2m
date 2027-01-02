import { useQuery } from "@tanstack/react-query";
import { portfolioFn } from "@/lib/api/customers.functions";
import { formatMoney } from "@/lib/money";
import { periods, type Period } from "@/lib/service-plan";

export function VehicleCharge({
  customer,
  chip,
  months,
  cents,
}: {
  customer: string;
  chip: string | undefined;
  months: Period;
  cents: unknown;
}) {
  const q = useQuery({
    queryKey: ["customer-details", customer, "portfolio"],
    queryFn: () => portfolioFn({ data: customer }),
    enabled: !!customer && customer !== "none",
  });
  if (!customer || customer === "none") return null;
  const other = q.data?.items.filter((i) => i.kind === "chip" && i.id !== chip) ?? [];
  const same = other.filter((i) => i.months === months);
  const valid = typeof cents === "number" && cents > 0;
  const total =
    valid && q.data && same.every((i) => i.net > 0)
      ? same.reduce((sum, i) => sum + i.net, cents)
      : null;
  return (
    <div aria-live="polite" className="rounded-xl bg-[#291044] p-4 text-white text-sm space-y-1">
      <div>
        {periods[months]} · Este veículo {valid ? formatMoney(cents) : "a definir"}
      </div>
      <strong className="block text-xl">
        Total a cobrar no período ·{" "}
        {total === null ? (q.isLoading ? "Calculando…" : "A conferir") : formatMoney(total)}
      </strong>
      {q.data && (
        <p>
          {same.length + 1} de {other.length + 1} veículos no ciclo {periods[months].toLowerCase()}.
          Vencimentos podem variar. Outros ciclos e AirTags à parte.
        </p>
      )}
      {q.isError && <p>Não foi possível consultar os demais veículos.</p>}
    </div>
  );
}

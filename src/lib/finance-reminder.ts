import { plural } from "./utils";
import { toast } from "sonner";
import { portfolioFn } from "./api/customers.functions";
import { formatMoney } from "./money";
import { periods, type Period } from "./service-plan";
import { vehiclePrice } from "./customer-summary";

export async function remindFinance(customer: string, months: Period) {
  let description = "Confira o total do cliente no M2M e atualize o financeiro.";
  try {
    const plan = await portfolioFn({ data: customer });
    const lines = plan.items.filter((i) => i.kind === "chip");
    if (lines.length) {
      const same = lines.every((i) => i.months === months && i.net > 0);
      const total = lines.reduce((sum, i) => sum + i.net, 0);
      description =
        plural(lines.length, "veículo") +
        " · " +
        periods[months] +
        " pela tabela " +
        formatMoney(lines.length * vehiclePrice[months]) +
        ". " +
        (same
          ? "Total cadastrado das linhas " + formatMoney(total) + "."
          : "Há ciclos diferentes ou preços pendentes. Confira antes de cobrar.") +
        " AirTags à parte.";
    }
  } catch {
    /* A falha de leitura não desfaz o vínculo já confirmado. */
  }
  toast.warning("Linha vinculada. Já atualizou o sistema financeiro?", {
    description,
    duration: Infinity,
    action: { label: "Entendi", onClick: () => {} },
  });
}

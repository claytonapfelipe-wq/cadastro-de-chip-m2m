import { projected, type Period } from "./service-plan";
export const states = {
  ativa: "Ativa",
  inativa: "Inativa",
  cancelada: "Cancelada",
  descartada: "Descartada",
};
export type Tag = {
  id: string;
  revision: number;
  name: string;
  serial: string;
  status: keyof typeof states;
  customer_id: string | null;
  customer: string | null;
  plan_cents: number | null;
  plan_months: Period;
  plan_due: string | null;
};
export function summary(tags: Tag[], month: string) {
  const active = tags.filter((t) => t.status === "ativa");
  return {
    active: active.length,
    inactive: tags.filter((t) => t.status === "inativa").length,
    cancelled: tags.filter((t) => t.status === "cancelada").length,
    forecast: active.reduce((s, t) => s + projected({ ...t, sale_cents: null }, month), 0),
  };
}

import { formatInTimeZone } from "date-fns-tz";

type Pendencia = {
  id: string;
  status: string;
  personal: boolean;
  due_date: string;
  created_at: string;
  claimed_by: string | null;
  assigned_to: string | null;
};

export function alertasGerenciais(rows: Pendencia[], admin: boolean, agora = Date.now()) {
  if (!admin) return [];
  const hoje = formatInTimeZone(agora, "America/Sao_Paulo", "yyyy-MM-dd");
  return rows.filter(t => {
    if (t.personal || t.status !== "pendente" || !t.due_date) return false;
    if (t.due_date < hoje) return true;
    return t.due_date === hoje && !t.claimed_by && !t.assigned_to &&
      agora - Date.parse(t.created_at) >= 2 * 60 * 60 * 1000;
  }).map(t => t.id);
}

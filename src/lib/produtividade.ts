import { addDays, format } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";

type Tarefa = {
  personal: boolean;
  status: string;
  claimed_by: string | null;
  assigned_to?: string | null;
  assigned_name?: string | null;
  claimed_name: string | null;
  done_by: string | null;
  done_by_name: string | null;
  due_date: string;
  created_at: string;
  done_at: string | null;
};

export const metricas = {
  abertas: "Em aberto",
  atrasadas: "Em atraso",
  hoje: "Vencem hoje",
  proximas: "Próximos 3 dias",
  concluidas: "Concluídas",
  noPrazo: "Concluídas no prazo",
};
export type Metrica = keyof typeof metricas;
export type Recorte = { id: string; nome: string; metrica: Metrica; dias: number };

export function conclusao(t: Tarefa) {
  if (t.status !== "concluida" || !t.done_at || !Number.isFinite(Date.parse(t.done_at)))
    return null;
  return formatInTimeZone(t.done_at, "America/Sao_Paulo", "yyyy-MM-dd");
}
export function filtroEquipe(recorte: Recorte, hoje: string) {
  const { id, metrica, dias } = recorte;
  const inicio = format(addDays(new Date(hoje + "T12:00:00"), 1 - dias), "yyyy-MM-dd");
  const limite = prazoProximo(hoje);
  return (t: Tarefa) => {
    if (t.personal) return false;
    if (metrica === "concluidas" || metrica === "noPrazo") {
      const dia = conclusao(t);
      return (
        !!dia &&
        dia >= inicio &&
        dia <= hoje &&
        (id === "total" || id === (t.done_by ?? "desconhecido")) &&
        (metrica === "concluidas" || dia <= t.due_date)
      );
    }
    if (
      t.status !== "pendente" ||
      (id !== "total" && id !== (t.claimed_by ?? t.assigned_to ?? "livres"))
    )
      return false;
    if (metrica === "proximas") return t.due_date > hoje && t.due_date <= limite;
    return metrica === "abertas" || (metrica === "hoje" ? t.due_date === hoje : t.due_date < hoje);
  };
}

export function ordenarDestinos<T extends { id: string; nome: string }>(
  pessoas: T[],
  tarefas: Tarefa[],
  hoje: string,
  atual: string | null,
  fixo: string | null,
) {
  const carga = new Map(produtividade(tarefas, hoje, 1).map((p) => [p.id, p]));
  return pessoas
    .filter((p) => p.id !== atual && (!fixo || fixo === p.id))
    .map((p) => {
      const item = carga.get(p.id);
      return {
        ...p,
        abertas: item?.abertas ?? 0,
        atrasadas: item?.atrasadas ?? 0,
        hoje: item?.hoje ?? 0,
      };
    })
    .sort(
      (a, b) =>
        a.abertas - b.abertas ||
        a.atrasadas - b.atrasadas ||
        a.hoje - b.hoje ||
        a.nome.localeCompare(b.nome, "pt-BR"),
    );
}

export function produtividade(tarefas: Tarefa[], hoje: string, dias: number) {
  const inicio = format(addDays(new Date(hoje + "T12:00:00"), 1 - dias), "yyyy-MM-dd");
  const limite = prazoProximo(hoje);
  const linha = (id: string, nome: string) => ({
    id,
    nome,
    abertas: 0,
    atrasadas: 0,
    hoje: 0,
    proximas: 0,
    noPrazo: 0,
    concluidas: 0,
    tempo: 0,
    amostras: 0,
  });
  const pessoas = new Map<string, ReturnType<typeof linha>>();
  const total = linha("total", "Equipe");
  function pessoa(id: string, nome: string | null) {
    const item = pessoas.get(id) ?? linha(id, nome || "Sem identificação");
    pessoas.set(id, item);
    return item;
  }
  for (const t of tarefas) {
    if (t.personal) continue;
    if (t.status === "pendente") {
      const owner = t.claimed_by ?? t.assigned_to;
      const p = owner
        ? pessoa(owner, t.claimed_by ? t.claimed_name : (t.assigned_name ?? null))
        : pessoa("livres", "Sem responsável");
      for (const item of [p, total]) {
        item.abertas++;
        if (t.due_date > hoje && t.due_date <= limite) item.proximas++;
        if (t.due_date === hoje) item.hoje++;
        if (t.due_date < hoje) item.atrasadas++;
      }
    } else if (t.status === "concluida" && t.done_at && Number.isFinite(Date.parse(t.done_at))) {
      const dia = conclusao(t)!;
      if (dia < inicio || dia > hoje) continue;
      const tempo = Date.parse(t.done_at) - Date.parse(t.created_at);
      const p = pessoa(t.done_by ?? "desconhecido", t.done_by_name);
      for (const item of [p, total]) {
        item.concluidas++;
        if (dia <= t.due_date) item.noPrazo++;
        if (tempo >= 0) {
          item.tempo += tempo;
          item.amostras++;
        }
      }
    }
  }
  return [
    ...Array.from(pessoas.values()).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    total,
  ];
}

export function mediaResolucao({ tempo, amostras }: { tempo: number; amostras: number }) {
  if (!amostras) return "—";
  const min = Math.round(tempo / amostras / 60000);
  if (!min) return "< 1 min";
  return min < 60 ? min + " min" : Math.floor(min / 60) + " h " + (min % 60) + " min";
}

function prazoProximo(hoje: string) {
  return format(addDays(new Date(hoje + "T12:00:00"), 3), "yyyy-MM-dd");
}

export function gargalos(rows: (Tarefa & { kind: string })[], hoje: string) {
  const groups = new Map<string, { kind: string; late: number; free: number; first: string }>();
  for (const t of rows) {
    if (t.personal || t.status !== "pendente" || !t.due_date || t.due_date >= hoje) continue;
    const g = groups.get(t.kind) ?? { kind: t.kind, late: 0, free: 0, first: t.due_date };
    g.late++;
    if (!t.claimed_by && !t.assigned_to) g.free++;
    if (t.due_date < g.first) g.first = t.due_date;
    groups.set(t.kind, g);
  }
  return [...groups.values()].sort((a, b) => b.late - a.late || a.first.localeCompare(b.first));
}

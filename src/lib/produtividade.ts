import { addDays, format } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";

type Tarefa = {
  personal: boolean;
  status: string;
  claimed_by: string | null;
  claimed_name: string | null;
  done_by: string | null;
  done_by_name: string | null;
  due_date: string;
  created_at: string;
  done_at: string | null;
};

export function produtividade(tarefas: Tarefa[], hoje: string, dias: number) {
  const inicio = format(addDays(new Date(hoje + "T12:00:00"), 1 - dias), "yyyy-MM-dd");
  const linha = (id: string, nome: string) => ({
    id, nome, abertas: 0, atrasadas: 0, concluidas: 0, tempo: 0, amostras: 0,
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
      const p = t.claimed_by ? pessoa(t.claimed_by, t.claimed_name) : pessoa("livres", "Sem responsável");
      for (const item of [p, total]) {
        item.abertas++;
        if (t.due_date < hoje) item.atrasadas++;
      }
    } else if (t.status === "concluida" && t.done_at && Number.isFinite(Date.parse(t.done_at))) {
      const dia = formatInTimeZone(t.done_at, "America/Sao_Paulo", "yyyy-MM-dd");
      if (dia < inicio || dia > hoje) continue;
      const tempo = Date.parse(t.done_at) - Date.parse(t.created_at);
      const p = pessoa(t.done_by ?? "desconhecido", t.done_by_name);
      for (const item of [p, total]) {
        item.concluidas++;
        if (tempo >= 0) {
          item.tempo += tempo;
          item.amostras++;
        }
      }
    }
  }
  return [...Array.from(pessoas.values()).sort((a,b) => a.nome.localeCompare(b.nome,"pt-BR")), total];
}

export function mediaResolucao({ tempo, amostras }: { tempo: number; amostras: number }) {
  if (!amostras) return "—";
  const min = Math.round(tempo / amostras / 60000);
  if (!min) return "< 1 min";
  return min < 60 ? min + " min" : Math.floor(min / 60) + " h " + min % 60 + " min";
}

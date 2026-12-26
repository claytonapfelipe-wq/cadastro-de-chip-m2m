import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { myTasksFn } from "@/lib/api/tasks.functions";
import { todayBR } from "@/lib/chip-rules";
import { mediaResolucao, produtividade } from "@/lib/produtividade";

export function Produtividade() {
  const [aberto, setAberto] = useState(false);
  const [dias, setDias] = useState(7);
  const ler = useServerFn(myTasksFn);
  const q = useQuery({
    queryKey: ["tarefas", "todas"],
    queryFn: () => ler({ data: { situacao: "todas" } }),
    enabled: aberto,
    refetchInterval: aberto ? 60000 : false,
  });
  return (
    <details className="rounded-xl border bg-card p-4" onToggle={e => setAberto(e.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">Produtividade da equipe</summary>
      {aberto && <div className="mt-4 space-y-3 text-sm">
        <label className="flex flex-wrap items-center gap-2">
          Período das conclusões
          <select className="rounded-md border bg-background p-2" value={dias}
            onChange={e => setDias(Number(e.target.value))}>
            <option value="1">Hoje</option>
            <option value="7">Últimos 7 dias</option>
            <option value="30">Últimos 30 dias</option>
          </select>
        </label>
        {q.isPending ? <p>Calculando…</p> : q.isError ? <p role="alert">Falha ao carregar. <button className="underline" onClick={() => void q.refetch()}>Tentar novamente</button></p> :
          q.data.is_admin && <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-right tabular-nums">
              <thead><tr className="text-muted-foreground">
                <th className="p-2 text-left">Colaborador</th>
                <th className="p-2">Em aberto agora</th>
                <th className="p-2">Em atraso</th>
                <th className="p-2">Concluídas</th>
                <th className="p-2">Tempo médio</th>
              </tr></thead>
              <tbody>{produtividade(q.data.rows, todayBR(), dias).map(p =>
                <tr key={p.id} className="border-t last:bg-muted last:font-semibold">
                  <th scope="row" className="p-2 text-left font-medium">{p.nome}</th>
                  <td className="p-2">{p.abertas}</td>
                  <td className={p.atrasadas ? "p-2 text-destructive" : "p-2"}>{p.atrasadas}</td>
                  <td className="p-2">{p.concluidas}</td>
                  <td className="p-2">{mediaResolucao(p)}</td>
                </tr>)}</tbody>
            </table>
          </div>}
        <p className="text-xs text-muted-foreground">As abertas aparecem com quem as assumiu. As atrasadas já estão incluídas nas abertas. As conclusões contam para quem finalizou a tarefa. O tempo médio inclui toda a espera desde a criação. Datas no horário de São Paulo.</p>
      </div>}
    </details>
  );
}

import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { saveFeedback } from "@/lib/save-feedback";
import { todayBR } from "@/lib/chip-rules";
import { plural } from "@/lib/utils";
import { noticeTargetsFn } from "@/lib/api/settings.functions";
import { assignTaskFn, myTasksFn } from "@/lib/api/tasks.functions";
import { ordenarDestinos } from "@/lib/produtividade";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

export function AtribuirTarefa({
  tarefa,
  fechar,
  atualizar,
}: {
  tarefa: {
    id: string;
    title: string;
    claimed_by: string | null;
    claimed_name: string | null;
    assigned_to: string | null;
  };
  fechar: () => void;
  atualizar: () => void;
}) {
  const listar = useServerFn(noticeTargetsFn);
  const salvar = useServerFn(assignTaskFn);
  const [target, escolher] = useState("");
  const pessoas = useQuery({ queryKey: ["destinos-atribuicao"], queryFn: () => listar({}) });
  const ler = useServerFn(myTasksFn);
  const abertas = useQuery({
    queryKey: ["tarefas", "abertas"],
    queryFn: () => ler({ data: { situacao: "abertas" } }),
  });
  const destinos = ordenarDestinos(
    pessoas.data ?? [],
    abertas.data?.rows ?? [],
    todayBR(),
    tarefa.claimed_by,
    tarefa.assigned_to,
  );
  const selecionado = destinos.find((p) => p.id === target);
  const sugestao = abertas.isSuccess ? destinos[0] : null;
  const m = useMutation({
    mutationFn: () => salvar({ data: { id: tarefa.id, target, expected: tarefa.claimed_by } }),
    onSuccess: (r) => {
      toast.success(
        r.push > 0
          ? "Tarefa atribuída. Aviso registrado no sino e enviado por push."
          : "Tarefa atribuída. Aviso disponível no sino. Nenhum envio por push confirmado.",
      );
      atualizar();
      fechar();
    },
    onError: (e: Error) => {
      saveFeedback.error(e);
      atualizar();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !m.isPending) fechar();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tarefa.claimed_by ? "Reatribuir tarefa" : "Atribuir tarefa"}</DialogTitle>
          <DialogDescription>{tarefa.title}</DialogDescription>
        </DialogHeader>
        {tarefa.claimed_name && (
          <p className="text-sm">Responsável atual · {tarefa.claimed_name}</p>
        )}
        {sugestao && (
          <div className="space-y-2 rounded-lg bg-muted p-3 text-sm">
            <strong>
              {tarefa.assigned_to ? "Responsável fixo" : "Sugestão pela menor fila"} ·{" "}
              {sugestao.nome}
            </strong>
            <p>
              {plural(sugestao.abertas, "aberta")} · {plural(sugestao.atrasadas, "atrasada")} ·{" "}
              {sugestao.hoje} para hoje
            </p>
            <Button
              size="sm"
              variant="outline"
              disabled={m.isPending}
              onClick={() => escolher(sugestao.id)}
            >
              Usar sugestão
            </Button>
          </div>
        )}
        {pessoas.isSuccess && !destinos.length && (
          <p>Nenhum responsável disponível para esta tarefa.</p>
        )}
        <Label htmlFor="destino-tarefa">Novo responsável</Label>
        <select
          className="h-10 w-full rounded-md border bg-background px-2"
          id="destino-tarefa"
          value={target}
          disabled={m.isPending || pessoas.isPending}
          onChange={(e) => escolher(e.target.value)}
        >
          <option value="">Selecione um colaborador</option>
          {destinos.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome} (@{p.usuario})
            </option>
          ))}
        </select>
        {pessoas.isError && (
          <p role="alert">
            Erro ao carregar a equipe.{" "}
            <button onClick={() => void pessoas.refetch()}>Tentar novamente</button>
          </p>
        )}
        {selecionado && abertas.isSuccess && (
          <p className="text-xs">
            {plural(selecionado.abertas, "tarefa aberta", "tarefas abertas")} ·{" "}
            {plural(selecionado.atrasadas, "atrasada")}
          </p>
        )}
        {selecionado && (
          <p className="text-sm">
            {selecionado.nome} ficará responsável agora e receberá um aviso no sino.
            {selecionado.aparelhos
              ? " O envio aos aparelhos respeita os dias úteis, das 9h às 18h."
              : " Sem aparelho registrado."}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button disabled={!selecionado || m.isPending} onClick={() => m.mutate()}>
            {m.isPending ? "Atribuindo…" : "Confirmar atribuição"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

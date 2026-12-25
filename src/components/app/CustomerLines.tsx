import { saveFeedback } from "@/lib/save-feedback";
import { plural } from "@/lib/utils";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  assignmentSearchFn,
  customersFn,
  changeHolderFn,
  linkedLinesFn,
} from "@/lib/api/customers.functions";
import { normalizeLineSearch, type Customer } from "@/lib/customer-rules";
import { CHIP_LABELS } from "@/lib/chip-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type Line = {
  id: string;
  revision: number;
  client_id?: string | null;
  msisdn: string | null;
  iccid: string;
  status: keyof typeof CHIP_LABELS;
};

/** Cor do selo por situação: verde ativo, azul aguardando, âmbar cancelado. */
const CLASSE_STATUS: Record<string, string> = {
  ativo: "status-ativo",
  aguardando_ativacao: "status-aguardando_ativacao",
  em_cancelamento: "status-em_cancelamento",
  cancelado: "status-cancelado",
  reativacao_solicitada: "status-reativacao_solicitada",
  inativo: "status-inativo",
  descartado: "status-descartado",
};

function SeloStatus({ status }: { status: string }) {
  return (
    <span
      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
        CLASSE_STATUS[status] ?? "status-inativo"
      }`}
    >
      {CHIP_LABELS[status as keyof typeof CHIP_LABELS] ?? status}
    </span>
  );
}

/**
 * Linhas do cliente.
 *
 * Pedido do dono: abaixo do cadastro aparecia uma lista enorme com todas as
 * linhas do sistema. Agora a lista mostra só as linhas **vinculadas** a este
 * cliente, e há uma busca por linha (MSISDN, ICCID, IMEI ou placa) que traz
 * só o que se procura.
 *
 * Cada linha diz se está vinculada e em que situação (ativo, cancelado,
 * descartado…), e vincular/transferir/desvincular sempre pede confirmação e
 * fica registrado no histórico pela própria função do banco.
 */
export function CustomerLines({
  customer,
  onSaved,
}: {
  customer: Customer;
  onSaved: () => void;
}) {
  const get = useServerFn(linkedLinesFn);
  const search = useServerFn(assignmentSearchFn);
  const clients = useServerFn(customersFn);
  const change = useServerFn(changeHolderFn);

  const [page, setPage] = useState(0);
  const [q, setQ] = useState("");
  const [searchPage, setSearchPage] = useState(0);
  const [targetQ, setTargetQ] = useState("");
  const [target, setTarget] = useState("");
  const [pending, setPending] = useState<{
    line: Line;
    mode: "link" | "unlink" | "transfer";
  } | null>(null);

  const linked = useQuery({
    queryKey: ["customer-details", customer.id, "linked", page],
    queryFn: () => get({ data: { id: customer.id, page } }),
  });

  // A busca só roda quando há algo digitado: assim a tela não abre com a
  // base inteira listada, que era justamente o incômodo.
  const encontrados = useQuery({
    queryKey: ["assignment-search", q, searchPage],
    queryFn: () => search({ data: { q: normalizeLineSearch(q), page: searchPage } }),
    enabled: q.trim().length >= 2,
  });

  const dest = useQuery({
    queryKey: ["customer-options", targetQ],
    queryFn: () => clients({ data: { q: targetQ, status: "ativos" } }),
    enabled: pending?.mode === "transfer",
  });

  const m = useMutation({
    mutationFn: async () => {
      if (!pending) throw new Error("Selecione uma linha.");
      if (pending.mode === "transfer" && !target) throw new Error("Escolha quem vai receber a linha.");
      return change({
        data: {
          chip: pending.line.id,
          revision: pending.line.revision,
          expected: pending.line.client_id ?? null,
          customer:
            pending.mode === "unlink"
              ? null
              : pending.mode === "link"
                ? customer.id
                : target,
        },
      });
    },
    onError: (e) => saveFeedback.error(e),
    onSuccess: () => {
      saveFeedback.success("Vínculo da linha atualizado.");
      setPending(null);
      void linked.refetch();
      void encontrados.refetch();
      onSaved();
    },
  });

  function begin(line: Line, mode: "link" | "unlink" | "transfer") {
    m.reset();
    setTarget("");
    setTargetQ("");
    setPending({ line, mode });
  }

  const rotuloAcao =
    pending?.mode === "unlink"
      ? "desvincular esta linha deste cliente"
      : pending?.mode === "transfer"
        ? "transferir esta linha para outro cliente"
        : "vincular esta linha a este cliente";

  return (
    <section className="space-y-4 border-t pt-4">
      {/* ---------------- vinculadas ---------------- */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Linhas vinculadas a este cliente</h2>
          <span className="text-xs text-muted-foreground">
            {plural(linked.data?.total ?? 0, "linha")}
          </span>
        </div>

        {linked.isPending && <p className="text-sm text-muted-foreground">Carregando…</p>}
        {linked.error && <p className="text-sm text-destructive">{linked.error.message}</p>}
        {linked.data?.rows.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Nenhuma linha vinculada a este cliente ainda. Use a busca abaixo para vincular.
          </p>
        )}

        <div className="space-y-2">
          {linked.data?.rows.map((l) => (
            <div key={l.id} className="rounded-lg border p-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex flex-wrap items-center gap-2">
                  <strong className="tabular-nums">{l.msisdn ?? "Sem linha"}</strong>
                  <SeloStatus status={l.status} />
                  <Badge variant="outline">vinculada</Badge>
                </span>
                <span className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={m.isPending}
                    onClick={() => begin(l, "transfer")}
                  >
                    Transferir
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={m.isPending}
                    onClick={() => begin(l, "unlink")}
                  >
                    Desvincular
                  </Button>
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                ICCID {l.iccid} · vinculada em{" "}
                {l.linked_at ? formatDateTimeBR(l.linked_at) : "data não registrada"}
              </p>
            </div>
          ))}
        </div>

        {(linked.data?.total ?? 0) > 25 && (
          <div className="flex justify-between">
            <Button type="button" size="sm" variant="outline" disabled={!page} onClick={() => setPage((p) => p - 1)}>
              Anterior
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={(page + 1) * 25 >= (linked.data?.total ?? 0)}
              onClick={() => setPage((p) => p + 1)}
            >
              Próxima
            </Button>
          </div>
        )}
      </div>

      {/* ---------------- busca ---------------- */}
      <div className="space-y-2 border-t pt-3">
        <h2 className="font-semibold">Buscar linha para vincular</h2>
        <p className="text-xs text-muted-foreground">
          Digite o número, o ICCID, o IMEI ou a placa. A lista só aparece depois da busca.
        </p>
        <Label htmlFor="holder-search">Buscar</Label>
        <Input
          id="holder-search"
          placeholder="Ex.: 5511999…, 89555…, IMEI, placa"
          value={q}
          maxLength={100}
          onChange={(e) => {
            setQ(e.target.value);
            setSearchPage(0);
          }}
        />

        {q.trim().length >= 2 && encontrados.isPending && (
          <p className="text-sm text-muted-foreground">Procurando…</p>
        )}
        {encontrados.error && (
          <p className="text-sm text-destructive">{encontrados.error.message}</p>
        )}
        {q.trim().length >= 2 && encontrados.data?.rows.length === 0 && !encontrados.isPending && (
          <p className="text-sm text-muted-foreground">
            Nenhuma linha encontrada para “{q.trim()}”.
          </p>
        )}

        <div className="space-y-2">
          {q.trim().length >= 2 &&
            encontrados.data?.rows.map((l) => {
              const desteCliente = l.client_id === customer.id;
              return (
                <div key={l.id} className="rounded-lg border p-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-2">
                      <strong className="tabular-nums">{l.msisdn ?? "—"}</strong>
                      <SeloStatus status={l.status} />
                      <Badge variant={desteCliente ? "secondary" : "outline"}>
                        {desteCliente
                          ? "já vinculada a este cliente"
                          : l.client_id
                            ? "vinculada a outro cliente"
                            : "sem vínculo — disponível"}
                      </Badge>
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={desteCliente || !customer.active || m.isPending}
                      onClick={() => begin(l, l.client_id ? "transfer" : "link")}
                    >
                      {l.client_id && !desteCliente
                        ? "Transferir para este cliente"
                        : "Vincular"}
                    </Button>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    ICCID {l.iccid}
                    {l.imei ? ` · IMEI ${l.imei}` : ""}
                  </p>
                </div>
              );
            })}
        </div>

        {q.trim().length >= 2 && (encontrados.data?.total ?? 0) > 25 && (
          <div className="flex items-center justify-between">
            <Button type="button" size="sm" variant="outline" disabled={!searchPage} onClick={() => setSearchPage((p) => p - 1)}>
              Anterior
            </Button>
            <span className="text-xs text-muted-foreground">
              {encontrados.data?.total ?? 0} linhas · página {searchPage + 1}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={(searchPage + 1) * 25 >= (encontrados.data?.total ?? 0)}
              onClick={() => setSearchPage((p) => p + 1)}
            >
              Próxima
            </Button>
          </div>
        )}
      </div>

      {/* ---------------- confirmação ---------------- */}
      {pending && (
        <div className="space-y-3 rounded-lg border border-primary/40 bg-accent/40 p-3">
          <h3 className="font-semibold">
            {pending.mode === "unlink"
              ? "Tem certeza que quer desvincular?"
              : pending.mode === "transfer"
                ? "Tem certeza que quer transferir?"
                : "Tem certeza que quer vincular?"}
          </h3>
          <p className="text-sm">
            Linha <strong className="tabular-nums">{pending.line.msisdn ?? pending.line.iccid}</strong>{" "}
            (ICCID {pending.line.iccid}).
          </p>
          <p className="text-xs text-muted-foreground">
            Vou {rotuloAcao}. Nenhuma linha é excluída, e a mudança fica registrada no histórico
            com o seu nome.
          </p>

          {pending.mode === "transfer" && (
            <>
              <Label htmlFor="holder-target">Novo cliente</Label>
              <Input
                id="holder-target"
                placeholder="Nome, CPF/CNPJ ou e-mail"
                value={targetQ}
                onChange={(e) => setTargetQ(e.target.value)}
              />
              <Select value={target} onValueChange={setTarget}>
                <SelectTrigger aria-label="Novo cliente">
                  <SelectValue placeholder="Selecione quem vai receber" />
                </SelectTrigger>
                <SelectContent>
                  {dest.data?.rows
                    .filter((c) => c.id !== customer.id)
                    .map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name} · {c.document}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </>
          )}

          {m.error && <p className="text-sm text-destructive">{m.error.message}</p>}

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={m.isPending || (pending.mode === "transfer" && !target)}
              onClick={() => m.mutate()}
            >
              {m.isPending
                ? "Salvando…"
                : pending.mode === "unlink"
                  ? "Sim, desvincular"
                  : pending.mode === "transfer"
                    ? "Sim, transferir"
                    : "Sim, vincular"}
            </Button>
            <Button type="button" variant="outline" disabled={m.isPending} onClick={() => setPending(null)}>
              Não, cancelar
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { chipOptionsFn, listChipsFn } from "@/lib/api/chips.functions";
import { conferencesFn } from "@/lib/api/conferences.functions";
import { chipFilterSchema, formatLocalDate, type ChipRow } from "@/lib/chip-rules";
import { conferenceFilter, type ConferenceRow } from "@/lib/conference-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { atualizarIndicadoresDeChips } from "@/lib/chip-sync";
import type { DashboardFinanceiro } from "@/lib/dashboard-rules";
import { plural } from "@/lib/utils";
import { ChipActionDialog, ChipFormDialog } from "./ChipDialogs";
import { ConferenceDialog } from "./ConferenceDialogs";
import { LinhaEstoque, useStockBoard } from "./EstoquePage";

const titles = {
  vencida: "Ativações vencidas",
  proxima: "Ativações em até 7 dias",
  imei: "Ativas sem IMEI",
  conferir: "Cancelamentos a conferir",
  estoque: "Estoque abaixo do mínimo",
  venda: "Em uso sem mensalidade",
  custo: "Chips sem custo",
};
type Group = keyof typeof titles;
type Queue = Exclude<Group, "custo" | "venda">;

export function CentralPendencias({
  counts,
  conferences,
  finance,
  onFinance,
}: {
  counts: Record<"imei" | "proxima" | "vencida", number | undefined> | undefined;
  conferences: { pending: number; overdue: number } | undefined;
  finance: Pick<DashboardFinanceiro, "linhas_sem_custo" | "vinculadas_sem_venda"> | undefined;
  onFinance: (group: "custo" | "venda") => void;
}) {
  const qc = useQueryClient();
  const [group, setGroup] = useState<Queue | null>(null);
  const stock = useStockBoard();
  const low = stock.data?.rows.filter(
    (p) => !p.nao_pedir && !p.supplier_nao_pedir && p.estoque < p.minimo,
  );
  const cards: [Group, number | undefined, string][] = [
    ["vencida", counts?.vencida, "Confirmar ativação"],
    [
      "conferir",
      conferences?.pending,
      conferences?.overdue ? plural(conferences.overdue, "atrasada") : "Conferir linhas",
    ],
    ["proxima", counts?.proxima, "Ver prazos"],
    ["estoque", stock.isError ? undefined : low?.length, "Ver fornecedores"],
    ["imei", counts?.imei, "Preencher IMEI"],
  ];
  if (finance)
    cards.push(
      ["venda", finance.vinculadas_sem_venda, "Revisar mensalidades"],
      ["custo", finance.linhas_sem_custo, "Revisar custos"],
    );
  const refresh = () => atualizarIndicadoresDeChips(qc);
  return (
    <section aria-label="Central de pendências" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Central de pendências</h2>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            for (const key of [
              "dashboard-geral",
              "dashboard-indicadores",
              "conferences",
              "stock-board",
            ])
              void qc.invalidateQueries({ queryKey: [key] });
          }}
        >
          <RefreshCw className="mr-2 size-4" />
          Atualizar
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4">
        {cards.map(([key, count, action]) => (
          <button
            key={key}
            type="button"
            className="flex flex-col items-start justify-between gap-2 rounded-xl border bg-card p-3 text-left hover:border-primary focus-visible:ring-2 focus-visible:ring-primary"
            onClick={() => (key === "custo" || key === "venda" ? onFinance(key) : setGroup(key))}
          >
            <span className="text-sm font-medium">{titles[key]}</span>
            <strong
              className={
                count && (key === "vencida" || (key === "conferir" && conferences?.overdue))
                  ? "text-2xl text-destructive"
                  : "text-2xl tabular-nums"
              }
            >
              {count?.toLocaleString("pt-BR") ?? "—"}
            </strong>
            <span className="flex items-center gap-1 text-xs text-primary">
              {action}
              <ArrowRight className="size-3" />
            </span>
          </button>
        ))}
      </div>
      {group && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setGroup(null);
          }}
        >
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>{titles[group]}</DialogTitle>
              <DialogDescription>
                {group === "estoque"
                  ? "Fornecedores e operadoras com compras habilitadas. Confira pedidos já registrados antes de repor."
                  : "Selecione a linha para revisar e confirmar os dados."}
              </DialogDescription>
            </DialogHeader>
            {group === "estoque" ? (
              stock.isError ? (
                <p role="alert">{stock.error.message}</p>
              ) : !low ? (
                <p>Carregando…</p>
              ) : low.length ? (
                low.map((p) => (
                  <div key={p.alert_key}>
                    <h3 className="mb-1 font-semibold">{p.supplier_name}</h3>
                    <LinhaEstoque par={p} />
                  </div>
                ))
              ) : (
                <p>Estoque dentro dos mínimos.</p>
              )
            ) : (
              <PendingLines group={group} refresh={refresh} />
            )}
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}

function PendingLines({
  group,
  refresh,
}: {
  group: Exclude<Queue, "estoque">;
  refresh: () => void;
}) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [chip, setChip] = useState<ChipRow | null>(null);
  const [check, setCheck] = useState<ConferenceRow | null>(null);
  const list = useServerFn(listChipsFn);
  const conf = useServerFn(conferencesFn);
  const getOptions = useServerFn(chipOptionsFn);
  const options = useQuery({
    queryKey: ["chip-options"],
    queryFn: () => getOptions(),
    enabled: group === "imei",
  });
  const filter = chipFilterSchema.parse(
    group === "imei"
      ? { status: "ativo", sem_imei: "true", q, page }
      : {
          status: "aguardando_ativacao",
          grace: group === "conferir" ? "todos" : group,
          sort: "limite",
          q,
          page,
        },
  );
  const chips = useQuery({
    queryKey: ["chips", filter],
    queryFn: () => list({ data: filter }),
    enabled: group !== "conferir",
  });
  const conference = conferenceFilter.parse({ q, page });
  const checks = useQuery({
    queryKey: ["conferences", conference],
    queryFn: () => conf({ data: conference }),
    enabled: group === "conferir",
  });
  const current = group === "conferir" ? checks : chips;
  const data = current.data;
  useEffect(() => {
    if (data && page && page * data.pageSize >= data.total)
      setPage(Math.max(0, Math.ceil(data.total / data.pageSize) - 1));
  }, [data, page]);
  return (
    <>
      <Input
        aria-label="Buscar linha ou ICCID"
        placeholder="Número da linha ou ICCID"
        value={q}
        maxLength={100}
        onChange={(e) => {
          setPage(0);
          setQ(e.target.value);
        }}
      />
      {current.isPending && <p>Buscando…</p>}
      {current.error && <p role="alert">{current.error.message}</p>}
      {group === "imei" && options.error && <p role="alert">{options.error.message}</p>}
      {data?.total === 0 && <p>Nenhuma linha encontrada.</p>}
      {data?.rows.map((row) => (
        <div
          key={row.id}
          className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 text-sm"
        >
          <div>
            <strong>{row.msisdn ?? "Sem número"}</strong> · {row.carrier_name}
            <p className="text-xs text-muted-foreground">ICCID {row.iccid}</p>
            {"deadline" in row ? (
              <p className={row.overdue_seconds > 0 ? "text-destructive" : ""}>
                Conferência · {formatDateTimeBR(row.deadline)}
              </p>
            ) : (
              group !== "imei" && <p>Ativação · {formatLocalDate(row.activation_deadline)}</p>
            )}
          </div>
          {"deadline" in row ? (
            <Button size="sm" onClick={() => setCheck(row)}>
              Conferir
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={group === "imei" && !options.data}
              onClick={() => setChip(row)}
            >
              {group === "imei" ? "Editar IMEI" : "Confirmar ativação"}
            </Button>
          )}
        </div>
      ))}
      {data && data.total > data.pageSize && (
        <div className="flex items-center justify-between">
          <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>
            Anterior
          </Button>
          Página {page + 1}
          <Button
            variant="outline"
            disabled={(page + 1) * data.pageSize >= data.total}
            onClick={() => setPage(page + 1)}
          >
            Próxima
          </Button>
        </div>
      )}
      {check && <ConferenceDialog chip={check} onClose={() => setCheck(null)} onSaved={refresh} />}
      {chip && group === "imei" && options.data && (
        <ChipFormDialog
          initial={chip}
          options={options.data}
          focusPrice="imei"
          onClose={() => setChip(null)}
          onSaved={refresh}
        />
      )}
      {chip && group !== "imei" && (
        <ChipActionDialog
          chip={chip}
          action="chip_ativado"
          onClose={() => setChip(null)}
          onSaved={refresh}
        />
      )}
    </>
  );
}

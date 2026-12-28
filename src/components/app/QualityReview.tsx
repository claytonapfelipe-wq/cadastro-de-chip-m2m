import { fieldLabels, type ReviewField } from "@/lib/quality";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useSearchReady } from "@/lib/use-search-ready";
import { freePageSize } from "@/lib/quality";
import { unlinkedLinesFn, qualityFn, qualityItemFn } from "@/lib/api/quality.functions";
import { chipOptionsFn } from "@/lib/api/chips.functions";
import { atualizarIndicadoresDeChips } from "@/lib/chip-sync";
import { CHIP_LABELS } from "@/lib/chip-rules";
import { plural } from "@/lib/utils";
import { categories, normalizeText, type Category } from "@/lib/quality";
import { StockAssignment, CustomerForm } from "./CustomerDialogs";
import { ChipFormDialog } from "./ChipDialogs";
import { LineHistory } from "./LineHistory";

type Item = { type: "customer" | "chip"; id: string };
function FreeLines({ choose }: { choose: (id: string) => void }) {
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState("");
  const q = normalizeText(query);
  const ready = useSearchReady(q);
  const load = useServerFn(unlinkedLinesFn);
  const result = useQuery({
    queryKey: ["quality", "livres", q, page],
    queryFn: () => load({ data: { q, page } }),
    enabled: ready,
    gcTime: 0,
  });
  return (
    <section className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Linhas ativas sem cliente ou revendedor. Confira se devem continuar em estoque antes de
        vincular.
      </p>
      <Input
        aria-label="Pesquisar linhas sem vínculo"
        placeholder="Número, ICCID, IMEI ou placa"
        maxLength={100}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setPage(0);
        }}
      />
      {!ready || result.isPending ? (
        <p role="status">Buscando…</p>
      ) : result.isError ? (
        <p role="alert">
          {result.error.message}{" "}
          <button className="underline" onClick={() => void result.refetch()}>
            Tentar novamente
          </button>
        </p>
      ) : (
        <>
          {result.data.rows.map((l) => (
            <div
              key={l.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm"
            >
              <div className="break-all">
                <strong>{l.msisdn || "Sem número"}</strong> · ICCID {l.iccid}
                <p>
                  IMEI {l.imei || "—"} · Placa {l.vehicle_plate || "—"}
                </p>
              </div>
              <Button size="sm" onClick={() => choose(l.id)}>
                Vincular cliente
              </Button>
            </div>
          ))}
          {!result.data.rows.length && <p>Nenhuma linha nesta página.</p>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>
              Anterior
            </Button>
            <span className="text-sm">
              {plural(result.data.total, "linha")} · Página {page + 1}
            </span>
            <Button
              variant="outline"
              disabled={(page + 1) * freePageSize >= result.data.total}
              onClick={() => setPage(page + 1)}
            >
              Próxima
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
type Mode = "link" | "sale" | "imei" | "vehicle_plate" | undefined;
function Editor({
  item,
  close,
  refresh,
  mode,
  focusField,
  nextCustomer,
  nextChip,
}: {
  nextChip: (() => void) | undefined;
  nextCustomer: (() => void) | undefined;
  focusField: ReviewField | undefined;
  mode: Mode;
  item: Item;
  close: () => void;
  refresh: () => void;
}) {
  const get = useServerFn(qualityItemFn);
  const opts = useServerFn(chipOptionsFn);
  const record = useQuery({
    queryKey: ["quality-item", item],
    queryFn: () => get({ data: item }),
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const options = useQuery({
    queryKey: ["chip-options"],
    queryFn: () => opts(),
    enabled: item.type === "chip" && mode !== "link",
  });
  if (record.data?.type === "customer")
    return (
      <CustomerForm
        nextCustomer={nextCustomer}
        focusField={focusField}
        showAddress
        initial={record.data.row}
        onSaved={refresh}
        onClose={close}
      />
    );
  if (record.data?.type === "chip" && mode === "link") {
    const row = record.data.row;
    if (row.status !== "ativo" || row.client_id || row.reseller_id)
      return (
        <Dialog open onOpenChange={close}>
          <DialogContent>
            <DialogTitle>Linha indisponível</DialogTitle>
            <DialogDescription>A situação mudou. Atualize a análise.</DialogDescription>
            <Button
              onClick={() => {
                refresh();
                close();
              }}
            >
              Atualizar
            </Button>
          </DialogContent>
        </Dialog>
      );
    return (
      <StockAssignment
        chip={{
          ...row,
          client_id: null,
          vehicle_model: row.vehicle_model ?? null,
          vehicle_plate: row.vehicle_plate ?? null,
        }}
        onClose={close}
        onSaved={refresh}
      />
    );
  }
  if (record.data?.type === "chip" && options.data)
    return (
      <ChipFormDialog
        nextChip={nextChip}
        {...(mode && mode !== "link" ? { focusPrice: mode } : {})}
        initial={record.data.row}
        options={options.data}
        onSaved={refresh}
        onClose={close}
      />
    );
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) close();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Abrir cadastro</DialogTitle>
          <DialogDescription>
            {record.error?.message ?? options.error?.message ?? "Carregando…"}
          </DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  );
}

export function QualityReview({
  customerEntry = false,
  chipsOnly = false,
}: {
  customerEntry?: boolean;
  chipsOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Category | "all">("all");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(15);
  const [item, setItem] = useState<
    (Item & { mode?: Mode; focusField?: ReviewField | undefined }) | null
  >(null);
  const [free, setFree] = useState(false);
  const load = useServerFn(qualityFn);
  const qc = useQueryClient();
  const report = useQuery({
    queryKey: ["quality"],
    queryFn: () => load(),
    enabled: open,
    gcTime: 0,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
  const allRows = open && !report.isError ? (report.data?.results ?? []) : [];
  const rows = chipsOnly ? allRows.filter((r) => r.lines.length > 0) : allRows;
  const [field, setField] = useState<ReviewField | "">("");
  const [linked, setLinked] = useState(false);
  const term = normalizeText(q);
  const matches = rows.filter(
    (r) =>
      (filter === "all" || r.category === filter) &&
      (!term ||
        r.customers.some((c) =>
          [c.name, c.document].some((x) => normalizeText(x).includes(term)),
        ) ||
        r.lines.some((l) =>
          [l.iccid, l.msisdn, l.imei, l.vehicle_plate, l.client, l.reseller].some(
            (x) => x && normalizeText(x).includes(term),
          ),
        )),
  );
  const filtered =
    filter === "cadastro"
      ? matches.filter((r) => (!field || r.missing?.includes(field)) && (!linked || r.activeLines))
      : matches;
  // A ordem inclui todos os resultados filtrados, inclusive além de Mostrar mais.
  const currentIndex =
    filter === "cadastro" && item?.type === "customer"
      ? filtered.findIndex((r) => r.customers[0]?.id === item.id)
      : -1;
  const following = currentIndex >= 0 ? filtered[currentIndex + 1] : undefined;
  const nextId = following?.customers[0]?.id;
  const lineIndex =
    (filter === "mensalidade" || filter === "veiculo") &&
    item?.type === "chip" &&
    item.mode !== "link" &&
    !free
      ? filtered.findIndex((r) => r.lines[0]?.id === item.id)
      : -1;
  const followingLine = lineIndex >= 0 ? filtered[lineIndex + 1]?.lines[0] : undefined;
  function resetFilters() {
    setField("");
    setLinked(false);
    setLimit(15);
    setQ("");
  }
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          if (customerEntry) {
            setFilter("cadastro");
            setFree(false);
          }
          setOpen(true);
        }}
      >
        {chipsOnly
          ? "Revisar chips"
          : customerEntry
            ? "Revisar clientes incompletos"
            : "Revisar cadastros"}
      </Button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
            <DialogHeader>
              <DialogTitle>
                {chipsOnly ? "Revisão de chips" : "Qualidade dos cadastros"}
              </DialogTitle>
              <DialogDescription>
                Confira os grupos antes de editar. Um veículo pode ter vários rastreadores. Um
                vínculo após cancelamento pode ser intencional. Endereço incompleto é um aviso e não
                impede o cadastro. A análise não altera os registros.
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm" aria-live="polite">
                {report.isFetching
                  ? "Analisando…"
                  : report.data
                    ? plural(report.data.customers, "cliente") +
                      " · " +
                      plural(report.data.lines, "linha") +
                      " · " +
                      plural(rows.length, "alerta")
                    : ""}
              </p>
              <Button
                size="sm"
                variant="outline"
                disabled={report.isFetching}
                onClick={() => report.refetch()}
              >
                Analisar novamente
              </Button>
            </div>
            {report.error && <p role="alert">{report.error.message}</p>}
            {!report.isError && report.data && (
              <>
                <div className="flex flex-wrap gap-2">
                  {(["all", ...Object.keys(categories)] as (Category | "all")[])
                    .filter((k) => !chipsOnly || (k !== "cadastro" && k !== "clientes"))
                    .map((key) => (
                      <Button
                        key={key}
                        size="sm"
                        variant={!free && key === filter ? "default" : "outline"}
                        aria-pressed={!free && key === filter}
                        onClick={() => {
                          setFree(false);
                          if (key !== filter) resetFilters();
                          setFilter(key);
                          setLimit(15);
                        }}
                      >
                        {key === "all"
                          ? "Todos os alertas"
                          : categories[key] + " · " + rows.filter((r) => r.category === key).length}
                      </Button>
                    ))}
                  <Button
                    size="sm"
                    aria-pressed={free}
                    variant={free ? "default" : "outline"}
                    onClick={() => {
                      resetFilters();
                      setFree(true);
                      setQ("");
                    }}
                  >
                    Ativas sem vínculo · {report.data.free}
                  </Button>
                </div>
                {free ? (
                  <FreeLines choose={(id) => setItem({ id, type: "chip", mode: "link" })} />
                ) : (
                  <>
                    <Input
                      aria-label="Pesquisar alertas"
                      placeholder={
                        chipsOnly
                          ? "Nome, linha, ICCID, IMEI ou placa"
                          : "Nome, CPF/CNPJ, linha, ICCID, IMEI ou placa"
                      }
                      value={q}
                      onChange={(e) => {
                        setQ(e.target.value);
                        setLimit(15);
                      }}
                    />
                    {filter === "cadastro" && (
                      <div className="flex flex-wrap items-center gap-3 rounded-lg bg-muted/50 p-3 text-sm">
                        <label className="flex flex-wrap items-center gap-2">
                          Campo a revisar
                          <select
                            className="rounded-md border bg-background p-2"
                            value={field}
                            onChange={(e) => {
                              setField(e.target.value as ReviewField | "");
                              setLimit(15);
                            }}
                          >
                            <option value="">Todos os campos</option>
                            {(Object.keys(fieldLabels) as ReviewField[]).map((k) => {
                              const n = matches.filter(
                                (r) => (!linked || r.activeLines) && r.missing?.includes(k),
                              ).length;
                              return (
                                <option key={k} value={k}>
                                  {fieldLabels[k]} · {n}
                                </option>
                              );
                            })}
                          </select>
                        </label>
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={linked}
                            onChange={(e) => {
                              setLinked(e.target.checked);
                              setLimit(15);
                            }}
                          />
                          Somente com linha ativa
                        </label>
                        <Button variant="outline" size="sm" onClick={resetFilters}>
                          Limpar filtros
                        </Button>
                      </div>
                    )}
                    <p role="status" className="text-xs text-muted-foreground">
                      {plural(filtered.length, "alerta")} neste filtro
                    </p>
                    {filter === "cadastro" && filtered.length > 1 && (
                      <p className="text-xs text-muted-foreground">
                        Ao editar, você pode salvar e avançar na ordem deste filtro ou pular uma
                        ficha sem alterações.
                      </p>
                    )}
                    {(filter === "mensalidade" || filter === "veiculo") && filtered.length > 1 && (
                      <p className="text-xs text-muted-foreground">
                        Abra uma linha para revisar em sequência. Você pode pular linhas sem
                        alterações.
                      </p>
                    )}
                    {!filtered.length && <p>Nenhum alerta neste filtro.</p>}
                    {filtered.slice(0, limit).map((r) => (
                      <article
                        key={
                          r.category +
                          (r.lines[0]?.id ?? r.customers.map((c) => c.id).join("-")) +
                          r.reason
                        }
                        className="space-y-2 rounded-lg border p-3 text-sm"
                      >
                        <h3 className="font-semibold">{categories[r.category]}</h3>
                        <p className="text-xs text-muted-foreground">{r.reason}</p>
                        {!!r.activeLines && (
                          <p className="text-xs font-semibold text-primary">
                            {r.activeLines === 1
                              ? "1 linha ativa"
                              : r.activeLines + " linhas ativas"}
                          </p>
                        )}
                        {r.customers.map((c) => (
                          <div
                            key={c.id}
                            className="flex flex-wrap items-center justify-between gap-2 border-t pt-2"
                          >
                            <span>
                              {c.name} · {c.document} · {c.active ? "Ativo" : "Inativo"}
                            </span>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setItem({
                                  type: "customer",
                                  id: c.id,
                                  focusField: field || r.missing?.[0],
                                })
                              }
                            >
                              Editar cliente
                            </Button>
                          </div>
                        ))}
                        {r.lines.map((l) => (
                          <div
                            key={l.id}
                            className="flex flex-wrap items-center justify-between gap-2 border-t pt-2"
                          >
                            <div className="break-all">
                              <strong>{l.msisdn ?? "Sem número"}</strong> · {CHIP_LABELS[l.status]}{" "}
                              · ICCID <LineHistory line={l} />
                              <p>
                                IMEI {l.imei || "—"} · Placa {l.vehicle_plate || "—"}
                              </p>
                              {l.client && l.client_id && (
                                <button
                                  type="button"
                                  className="mr-3 text-primary underline"
                                  onClick={() => setItem({ type: "customer", id: l.client_id! })}
                                >
                                  {l.client} · Revisar vínculo
                                </button>
                              )}
                              {l.reseller && l.reseller_id && (
                                <Link
                                  className="text-primary underline"
                                  to="/revendedores/$id"
                                  params={{ id: l.reseller_id }}
                                >
                                  {l.reseller} · Ver revendedor
                                </Link>
                              )}
                            </div>
                            {l.status !== "descartado" && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  setItem({
                                    type: "chip",
                                    id: l.id,
                                    mode:
                                      r.category === "mensalidade"
                                        ? "sale"
                                        : r.category === "veiculo"
                                          ? l.imei?.trim()
                                            ? "vehicle_plate"
                                            : "imei"
                                          : undefined,
                                  })
                                }
                              >
                                {r.category === "mensalidade"
                                  ? "Informar mensalidade"
                                  : r.category === "veiculo"
                                    ? "Completar veículo"
                                    : "Editar chip"}
                              </Button>
                            )}
                          </div>
                        ))}
                      </article>
                    ))}
                    {filtered.length > limit && (
                      <Button variant="outline" onClick={() => setLimit(limit + 15)}>
                        Mostrar mais
                      </Button>
                    )}
                  </>
                )}
              </>
            )}
            {item && (
              <Editor
                key={item.id}
                nextChip={
                  followingLine
                    ? () => {
                        setLimit((n) => Math.max(n, lineIndex + 2));
                        setItem({
                          type: "chip",
                          id: followingLine.id,
                          mode:
                            filter === "mensalidade"
                              ? "sale"
                              : followingLine.imei?.trim()
                                ? "vehicle_plate"
                                : "imei",
                        });
                      }
                    : undefined
                }
                nextCustomer={
                  nextId
                    ? () => {
                        setLimit((n) => Math.max(n, currentIndex + 2));
                        setItem({
                          type: "customer",
                          id: nextId,
                          focusField: field || following?.missing?.[0],
                        });
                      }
                    : undefined
                }
                item={{ type: item.type, id: item.id }}
                focusField={item.focusField}
                mode={item.mode}
                close={() => setItem(null)}
                refresh={() => atualizarIndicadoresDeChips(qc)}
              />
            )}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

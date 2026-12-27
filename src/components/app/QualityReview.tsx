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
import { qualityFn, qualityItemFn } from "@/lib/api/quality.functions";
import { chipOptionsFn } from "@/lib/api/chips.functions";
import { atualizarIndicadoresDeChips } from "@/lib/chip-sync";
import { CHIP_LABELS } from "@/lib/chip-rules";
import { plural } from "@/lib/utils";
import { categories, normalizeText, type Category } from "@/lib/quality";
import { CustomerForm } from "./CustomerDialogs";
import { ChipFormDialog } from "./ChipDialogs";
import { LineHistory } from "./LineHistory";

type Item = { type: "customer" | "chip"; id: string };
function Editor({ item, close, refresh }: { item: Item; close: () => void; refresh: () => void }) {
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
    enabled: item.type === "chip",
  });
  if (record.data?.type === "customer")
    return <CustomerForm initial={record.data.row} onSaved={refresh} onClose={close} />;
  if (record.data?.type === "chip" && options.data)
    return (
      <ChipFormDialog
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

export function QualityReview() {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Category | "all">("all");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(15);
  const [item, setItem] = useState<Item | null>(null);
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
  const rows = open && !report.isError ? (report.data?.results ?? []) : [];
  const term = normalizeText(q);
  const filtered = rows.filter(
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
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Revisar cadastros
      </Button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
            <DialogHeader>
              <DialogTitle>Qualidade dos cadastros</DialogTitle>
              <DialogDescription>
                Confira os grupos antes de editar. Um veículo pode ter vários rastreadores. Um
                vínculo após cancelamento pode ser intencional. A análise não altera os registros.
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
                  {(["all", ...Object.keys(categories)] as (Category | "all")[]).map((key) => (
                    <Button
                      key={key}
                      size="sm"
                      variant={key === filter ? "default" : "outline"}
                      aria-pressed={key === filter}
                      onClick={() => {
                        setFilter(key);
                        setLimit(15);
                      }}
                    >
                      {key === "all"
                        ? "Todos"
                        : categories[key] + " · " + rows.filter((r) => r.category === key).length}
                    </Button>
                  ))}
                </div>
                <Input
                  aria-label="Pesquisar alertas"
                  placeholder="Nome, CPF/CNPJ, linha, ICCID, IMEI ou placa"
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setLimit(15);
                  }}
                />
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
                          onClick={() => setItem({ type: "customer", id: c.id })}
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
                          <strong>{l.msisdn ?? "Sem número"}</strong> · {CHIP_LABELS[l.status]} ·
                          ICCID <LineHistory line={l} />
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
                            onClick={() => setItem({ type: "chip", id: l.id })}
                          >
                            Editar chip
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
            {item && (
              <Editor
                item={item}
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

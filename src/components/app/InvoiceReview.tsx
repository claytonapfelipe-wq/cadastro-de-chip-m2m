import { lazy, Suspense, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { reviewInvoiceFn } from "@/lib/api/reports.functions";
import { listSuppliersFn } from "@/lib/api/suppliers.functions";
import { detectColumns, invoiceWorkbook, readCharges, type Mapping } from "@/lib/invoice";
import type { ImportGrid } from "@/lib/import-rules";
import { deliverFile } from "@/lib/file-exports";
import { formatMoney } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
} from "@/components/ui/dialog";

const DisputeDialog = lazy(() => import("./Disputes").then((m) => ({ default: m.DisputeDialog })));
export function InvoiceReview() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Conferir fatura
      </Button>
      {open && <InvoiceForm />}
    </Dialog>
  );
}
const select = "mt-1 block h-10 w-full rounded-md border bg-background px-2";
function InvoiceForm() {
  const list = useServerFn(listSuppliersFn);
  const check = useServerFn(reviewInvoiceFn);
  const qc = useQueryClient();
  const vendors = useQuery({ queryKey: ["fornecedores"], queryFn: () => list() });
  const [draft, setDraft] = useState<import("./Disputes").Draft>();
  const [supplier, setSupplier] = useState("");
  const [month, setMonth] = useState("");
  const [book, setBook] = useState<ImportGrid>();
  const [sheet, setSheet] = useState(0);
  const [header, setHeader] = useState(0);
  const [map, setMap] = useState<Mapping>(detectColumns([]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Awaited<ReturnType<typeof reviewInvoiceFn>>>();
  const [page, setPage] = useState(0);
  const [all, setAll] = useState(false);
  const grid = book?.sheets[sheet]?.grid ?? [];
  const columns = grid[header] ?? [];
  function reset() {
    setError("");
    setResult(undefined);
    setPage(0);
    setAll(false);
  }
  function choose(file: ImportGrid, index: number, row: number) {
    setSheet(index);
    setHeader(row);
    setMap(detectColumns(file.sheets[index]?.grid[row] ?? []));
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha na conferência.");
    } finally {
      setBusy(false);
    }
  }
  const rows = result?.rows ?? [];
  const flagged = rows.filter((r) => r.issues);
  const shown = all ? rows : flagged;
  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
      <DialogHeader>
        <DialogTitle>Conferência de fatura</DialogTitle>
        <DialogDescription>
          Use uma mensalidade por linha de um único fornecedor. O sistema compara com os custos e a
          situação atuais. A competência identifica a fatura. Confira taxas, créditos e períodos
          proporcionais antes de contestar.
        </DialogDescription>
      </DialogHeader>
      <form
        onChange={reset}
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          reset();
          void run(async () => {
            const charges = readCharges(grid, header, map);
            const data = await check({ data: { supplier, month, charges } });
            setResult(data);
            void qc.invalidateQueries({ queryKey: ["invoice-history"] });
            void qc.invalidateQueries({ queryKey: ["auditoria"] });
          });
        }}
      >
        <fieldset disabled={busy} className="grid min-w-0 gap-3 text-sm sm:grid-cols-3">
          <label>
            Fornecedor
            <select
              required
              className={select}
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
            >
              <option value="">Selecione</option>
              {vendors.data?.suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.company_name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Competência
            <Input type="month" required value={month} onChange={(e) => setMonth(e.target.value)} />
          </label>
          <label>
            Fatura em Excel ou CSV
            <Input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => {
                const file = e.target.files?.[0];
                setBook(undefined);
                if (!file) return;
                void run(async () => {
                  const { readImportFile } = await import("@/lib/spreadsheet-import");
                  const data = await readImportFile(file);
                  const first = data.sheets.findIndex((s) => s.grid.length > 1);
                  if (first < 0) throw new Error("Nenhuma aba com dados.");
                  setBook(data);
                  choose(data, first, 0);
                });
              }}
            />
          </label>
          <p className="sm:col-span-3 text-xs text-muted-foreground">
            Até 10 MB e 10.000 cobranças. Mantenha o ICCID como texto e remova totais e fórmulas.
            Somente identificadores, valores e posições das linhas serão enviados para conferência.
            A preparação fica registrada na auditoria.
          </p>
          {book && (
            <>
              <label>
                Aba
                <select
                  className={select}
                  value={sheet}
                  onChange={(e) => choose(book, Number(e.target.value), 0)}
                >
                  {book.sheets.map((s, i) => (
                    <option key={i} value={i} disabled={s.grid.length < 2}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Linha do cabeçalho
                <Input
                  type="number"
                  min={1}
                  max={grid.length - 1}
                  required
                  value={header + 1 || ""}
                  onChange={(e) => choose(book, sheet, Number(e.target.value) - 1)}
                />
              </label>
              <div className="hidden sm:block" />
              {(["iccid", "phone", "amount"] as const).map((key) => (
                <label key={key}>
                  {key === "amount"
                    ? "Valor cobrado (R$)"
                    : key === "phone"
                      ? "Linha (MSISDN)"
                      : "ICCID"}
                  <select
                    className={select}
                    value={map[key]}
                    onChange={(e) => setMap({ ...map, [key]: Number(e.target.value) })}
                  >
                    <option value={-1}>{key === "amount" ? "Selecione" : "Não usar"}</option>
                    {columns.map((c, i) => (
                      <option key={i} value={i}>
                        {i + 1} · {String(c.value ?? "Sem título").slice(0, 65)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <Button type="submit">Conferir cobranças</Button>
            </>
          )}
        </fieldset>
      </form>
      {vendors.error && (
        <Button onClick={() => void vendors.refetch()}>Recarregar fornecedores</Button>
      )}
      {busy && <p role="status">Processando…</p>}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {result && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>
              {rows.length} registros · {formatMoney(rows.reduce((s, r) => s + r.cents, 0))}{" "}
              cobrados · {flagged.length} para revisar
            </strong>
            <Button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const bytes = await invoiceWorkbook(rows, result.supplier, result.month);
                  deliverFile(
                    new Blob([bytes], {
                      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    }),
                    "conferencia-" + result.month + ".xlsx",
                  );
                })
              }
            >
              Baixar conferência Excel
            </Button>
          </div>
          <label className="text-sm">
            <input
              type="checkbox"
              checked={all}
              onChange={(e) => {
                setAll(e.target.checked);
                setPage(0);
              }}
            />{" "}
            Mostrar também as cobranças sem divergência
          </label>
          {shown.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm tabular-nums">
                <thead>
                  <tr>
                    {["Registro", "ICCID / Linha", "Cobrado", "Custo", "Diferença", "Revisar"].map(
                      (h) => (
                        <th className="p-2" key={h}>
                          {h}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {shown.slice(page * 15, page * 15 + 15).map((r) => (
                    <tr className="border-t" key={r.row}>
                      <td>{r.row}</td>
                      <td className="p-2">
                        {r.iccid || r.registered}
                        <br />
                        {r.phone}
                      </td>
                      {[r.cents, r.cost, r.diff].map((n, i) => (
                        <td className="whitespace-nowrap p-2" key={i}>
                          {n === null ? "—" : formatMoney(n)}
                        </td>
                      ))}
                      <td>
                        {r.issues || "—"}
                        {r.issues && r.cents > 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setDraft({
                                review: result.review,
                                reference: (r.iccid || r.phone) + " / " + r.row,
                                amount: r.diff && r.diff > 0 ? r.diff : 0,
                                note: r.issues,
                              })
                            }
                          >
                            Contestar
                          </Button>
                        )}
                        {r.cancelled && <p>Cancelamento em {r.cancelled}</p>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {shown.length > 15 && (
            <div className="flex justify-between">
              <Button disabled={!page} onClick={() => setPage(page - 1)}>
                Anterior
              </Button>
              Página {page + 1} de {Math.ceil(shown.length / 15)}
              <Button disabled={(page + 1) * 15 >= shown.length} onClick={() => setPage(page + 1)}>
                Próxima
              </Button>
            </div>
          )}
        </>
      )}
      {draft && (
        <Suspense fallback={<p>Abrindo…</p>}>
          <DisputeDialog draft={draft} onClose={() => setDraft(undefined)} />
        </Suspense>
      )}
    </DialogContent>
  );
}

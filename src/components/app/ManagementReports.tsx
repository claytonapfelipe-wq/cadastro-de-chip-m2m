import { FinancialLines } from "./FinancialLines";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { prepareReportFn } from "@/lib/api/reports.functions";
import { titles, workbook, type Filter, type Kind, type Cell } from "@/lib/reports";
import { formatMoney } from "@/lib/money";
import { plural } from "@/lib/utils";
import { deliverFile } from "@/lib/file-exports";
import { FileSpreadsheet } from "lucide-react";
const initial: Filter = { kind: "clientes", q: "", from: "", to: "" };
const hints: Record<Kind, string> = {
  clientes: "Nome do cliente",
  fornecedores: "Fornecedor",
  operadoras: "Operadora",
  situacao: "Fornecedor ou operadora",
  perdas: "Cliente, linha, ICCID, fornecedor ou operadora",
  pendencias: "Cliente, linha, ICCID ou valor pendente",
  custos: "Fornecedor ou operadora",
  ociosas: "Linha, ICCID, fornecedor ou operadora",
  eventos: "Evento, responsável, linha ou ICCID",
  qualidade: "Categoria, titular, documento, linha, IMEI ou placa",
};
export function ManagementReports() {
  const qc = useQueryClient();
  const prepare = useServerFn(prepareReportFn);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState(initial);
  const [page, setPage] = useState(0);
  const [line, setLine] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Awaited<ReturnType<typeof prepareReportFn>> | null>(null);
  const [file, setFile] = useState<Blob | null>(null);
  function change(next: Filter) {
    setPage(0);
    setFilter(next);
    setResult(null);
    setFile(null);
    setError("");
  }
  async function generate(start = 0) {
    change(filter);
    setBusy(true);
    try {
      const report = await prepare({ data: filter });
      void qc.invalidateQueries({ queryKey: ["auditoria"] });
      setPage(Math.min(start, Math.max(0, Math.ceil(report.data.rows.length / 10) - 1)));
      setResult(report);
      if (report.data.rows.length) {
        const bytes = await workbook(report.data, report.filter, report.generated);
        setFile(
          new Blob([bytes], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          }),
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao gerar relatório.");
    } finally {
      setBusy(false);
    }
  }
  function renderCell(v: Cell, i: number) {
    return v === null
      ? "—"
      : typeof v === "number" && result?.data.headers[i]?.endsWith("(R$)")
        ? formatMoney(v)
        : v;
  }
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <FileSpreadsheet className="mr-1 size-4" />
        Relatórios gerenciais
      </Button>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!busy) {
            setOpen(v);
            if (!v) change(initial);
          }
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Relatórios gerenciais</DialogTitle>
            <DialogDescription>
              Confira a prévia antes de baixar o Excel. A preparação é registrada na auditoria.
              Limite de 10.000 registros por arquivo.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) void generate();
            }}
          >
            <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">
                Relatório
                <select
                  className="mt-1 block h-10 w-full rounded-md border bg-background px-2"
                  value={filter.kind}
                  onChange={(e) => change({ ...initial, kind: e.target.value as Kind })}
                >
                  {Object.entries(titles).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                Pesquisa opcional
                <Input
                  className="mt-1"
                  value={filter.q}
                  placeholder={hints[filter.kind]}
                  maxLength={100}
                  onChange={(e) => change({ ...filter, q: e.target.value })}
                />
              </label>
              {filter.kind === "eventos" && (
                <>
                  <label className="text-sm">
                    Registro inicial
                    <Input
                      type="date"
                      max={filter.to || undefined}
                      value={filter.from}
                      onChange={(e) => change({ ...filter, from: e.target.value })}
                    />
                  </label>
                  <label className="text-sm">
                    Registro final
                    <Input
                      type="date"
                      min={filter.from || undefined}
                      value={filter.to}
                      onChange={(e) => change({ ...filter, to: e.target.value })}
                    />
                  </label>
                </>
              )}
              <Button type="submit" variant={file ? "outline" : "default"}>
                {busy ? "Preparando…" : "Preparar relatório"}
              </Button>
              {file && (
                <Button
                  type="button"
                  onClick={() => deliverFile(file, `carblock-${filter.kind}.xlsx`)}
                >
                  Baixar Excel
                </Button>
              )}
            </fieldset>
          </form>
          {line && (
            <FinancialLines
              group="clientes"
              lineId={line}
              onClose={() => setLine(null)}
              onSaved={() => {
                setLine(null);
                void generate(page);
              }}
            />
          )}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          {result && (
            <>
              <div className="space-y-1 text-sm">
                <strong>
                  {plural(result.data.rows.length, "registro")} · {result.generated}
                </strong>
                <p className="text-muted-foreground">{result.data.note}</p>
              </div>
              {result.data.rows.length === 0 ? (
                <p>Nenhum registro para os filtros escolhidos.</p>
              ) : (
                <>
                  {result.data.rows.length > 10 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <Button
                        disabled={busy || !page}
                        variant="outline"
                        size="sm"
                        onClick={() => setPage(page - 1)}
                      >
                        Anterior
                      </Button>
                      Página {page + 1} de {Math.ceil(result.data.rows.length / 10)} · Totais e
                      Excel incluem todas as páginas.
                      <Button
                        disabled={busy || (page + 1) * 10 >= result.data.rows.length}
                        variant="outline"
                        size="sm"
                        onClick={() => setPage(page + 1)}
                      >
                        Próxima
                      </Button>
                    </div>
                  )}
                  <div className="overflow-x-auto rounded-lg border">
                    <table className="w-full text-left text-sm tabular-nums">
                      <thead className="bg-muted">
                        <tr>
                          {result.data.lineIds && <th className="p-2">Ação</th>}
                          {result.data.headers.map((h) => (
                            <th key={h} className="whitespace-nowrap p-2">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {result.data.rows.slice(page * 10, page * 10 + 10).map((row, n) => (
                          <tr className="border-t" key={n}>
                            {result.data.lineIds && (
                              <td className="p-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={busy}
                                  onClick={() => setLine(result.data.lineIds![page * 10 + n]!)}
                                >
                                  Revisar linha
                                </Button>
                              </td>
                            )}
                            {row.map((v, i) => (
                              <td key={i} className="whitespace-nowrap p-2">
                                {renderCell(v, i)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                      {result.data.total.slice(1).some((v) => v !== null) && (
                        <tfoot className="bg-muted font-semibold">
                          <tr>
                            {result.data.lineIds && <td />}
                            {result.data.total.map((v, i) => (
                              <td className="whitespace-nowrap p-2" key={i}>
                                {renderCell(v, i)}
                              </td>
                            ))}
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                </>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

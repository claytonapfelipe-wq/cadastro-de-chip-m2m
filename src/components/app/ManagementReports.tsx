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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Awaited<ReturnType<typeof prepareReportFn>> | null>(null);
  const [file, setFile] = useState<Blob | null>(null);
  function change(next: Filter) {
    setFilter(next);
    setResult(null);
    setFile(null);
    setError("");
  }
  async function generate() {
    change(filter);
    setBusy(true);
    try {
      const report = await prepare({ data: filter });
      void qc.invalidateQueries({ queryKey: ["auditoria"] });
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
                    <p className="text-xs">
                      Prévia dos primeiros 10 registros. Os totais e o arquivo incluem todos os
                      resultados.
                    </p>
                  )}
                  <div className="overflow-x-auto rounded-lg border">
                    <table className="w-full text-left text-sm tabular-nums">
                      <thead className="bg-muted">
                        <tr>
                          {result.data.headers.map((h) => (
                            <th key={h} className="whitespace-nowrap p-2">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {result.data.rows.slice(0, 10).map((row, n) => (
                          <tr className="border-t" key={n}>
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

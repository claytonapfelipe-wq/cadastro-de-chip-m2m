import { useMonthInvoices } from "./ResellerMonth";
import { reportWarning } from "@/lib/reseller-report";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileSpreadsheet, FileText, Download, Info, Mail, Send } from "lucide-react";
import { toast } from "sonner";
import { resellerLinesFn, resellerMonthlyReportFn, enviarRelatorioFn } from "@/lib/api/resellers.functions";
import { formatBRL } from "@/lib/reseller-calculator";
import { plural } from "@/lib/utils";
import {
  gerarRelatorioPdf,
  gerarRelatorioXlsx,
  gerarResumoPdf,
  nomeDoArquivo,
  nomeDoResumo,
} from "@/lib/reseller-report";
import { corpoDoEmail } from "@/lib/reseller-email-text";
import { deliverFile } from "@/lib/file-exports";
import type { MonthlyReport } from "@/lib/reseller-report-types";
import { Spinner } from "@/components/app/Loading";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

/**
 * Linhas por revendedor (15/12/2026)
 *
 * O dono precisa ver, sem abrir revendedor por revendedor, quantas linhas cada
 * um tem e em que situação — ativa, aguardando, cancelada. Os cancelamentos
 * entram no fechamento do mês, então ficam na mesma coluna.
 */
export function ResellerLinesDashboard({ onPick }: { onPick?: (id: string, nome: string) => void }) {
  const linhasFn = useServerFn(resellerLinesFn);
  const q = useQuery({ queryKey: ["reseller-lines"], queryFn: () => linhasFn({}), refetchInterval: 30000 });

  if (q.isLoading) return <Spinner label="Contando as linhas…" />;
  const dados = (q.data ?? []).filter((r) => r.total > 0 || r.active);

  const total = dados.reduce((a, r) => a + r.total, 0);
  const ativas = dados.reduce((a, r) => a + r.ativas, 0);
  const aguardando = dados.reduce((a, r) => a + r.aguardando, 0);
  const canceladas = dados.reduce((a, r) => a + r.canceladas, 0);
  const emCancelamento = dados.reduce((a, r) => a + r.em_cancelamento, 0);
  const reativacoes = dados.reduce((a, r) => a + r.reativacao, 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Linhas por revendedor</CardTitle>
        <CardDescription>
          Situação de cada linha vinculada. Cancelamento entra no fechamento do mês do revendedor.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { n: total, l: "linhas vinculadas" },
            { n: ativas, l: "ativas" },
            { n: aguardando, l: "aguardando ativação" },
            { n: canceladas, l: "canceladas" },
            { n: emCancelamento, l: "em cancelamento" },
            { n: reativacoes, l: "reativação solicitada" },
          ].map(({ n, l }) => (
            <div key={l} className="rounded-lg border p-3 text-center">
              <div className="text-2xl font-bold tabular-nums">{n}</div>
              <div className="text-xs text-muted-foreground">{l}</div>
            </div>
          ))}
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Revendedor</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Ativas</TableHead>
                <TableHead className="text-right">Aguardando</TableHead>
                <TableHead className="text-right">Em cancelamento</TableHead>
                <TableHead className="text-right">Canceladas</TableHead>
                <TableHead className="text-right">Reativação</TableHead>
                <TableHead className="text-right">Inativas</TableHead>
                <TableHead className="text-right">Custo/mês</TableHead>
                <TableHead className="text-right">Cobrado/mês</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {dados.map((r) => (
                <TableRow
                  key={r.id}
                  className={onPick ? "cursor-pointer hover:bg-accent" : undefined}
                  onClick={() => onPick?.(r.id, r.nome)}
                >
                  <TableCell className="font-medium">
                    {r.nome}
                    {!r.active && (
                      <Badge variant="outline" className="ml-2 text-xs">
                        inativo
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{r.total}</TableCell>
                  <TableCell className="text-right tabular-nums font-medium">{r.ativas}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.aguardando}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.em_cancelamento}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{r.canceladas}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.reativacao}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {r.inativas}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatBRL(r.custo_ativos_cents)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatBRL(r.venda_ativos_cents)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Relatório mensal do revendedor.
 *
 * Junta a ordem de serviço já fechada com o detalhe das linhas (ICCID, IMEI,
 * placa) e sai em planilha ou PDF, no mesmo documento que o cliente confere.
 */
export function RelatorioMensal({
  resellerId,
  nome,
  competence,
}: {
  resellerId: string;
  nome: string;
  competence: string;
}) {
  const relatorioFn = useServerFn(resellerMonthlyReportFn);
  const [report, setPronto] = useState<MonthlyReport | null>(null);
  const invoices = useMonthInvoices(competence);
  const invoice = invoices.data?.find(i=>i.reseller_id===resellerId);
  const warning = report && (invoices.isError ? "Falha ao verificar a fatura. Tente novamente." :
    invoices.isPending ? "Conferindo fatura…" : reportWarning(report,competence,invoice));
  const pronto = warning ? null : report;
  const [enviando, setEnviando] = useState(false);
  const enviarFn = useServerFn(enviarRelatorioFn);

  const gerar = useMutation({
    onMutate: () => { setPronto(null); },
    mutationFn: () => relatorioFn({ data: { resellerId, competence } }),
    onSuccess: (r) => setPronto(r as unknown as MonthlyReport),
    onError: (e: Error) => toast.error(e.message),
  });

  const baixar = async (formato: "xlsx" | "pdf") => {
    if (!pronto) return;
    try {
      const blob =
        formato === "xlsx" ? await gerarRelatorioXlsx(pronto) : await gerarRelatorioPdf(pronto);
      deliverFile(blob, nomeDoArquivo(pronto, formato));
      toast.success(`Relatório de ${pronto.competencia} gerado.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível gerar o arquivo.");
    }
  };

  /** O fechamento de 1 página: só o que se confere de vista. */
  const baixarResumo = async () => {
    if (!pronto) return;
    try {
      const blob = await gerarResumoPdf(pronto);
      deliverFile(blob, nomeDoResumo(pronto));
      toast.success(`Resumo de ${pronto.competencia} gerado.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível gerar o resumo.");
    }
  };

  const emailCliente = pronto?.revendedor.email ?? "";

  /** Gera o PDF, converte para base64 e manda com o corpo pronto. */
  const enviarPorEmail = async () => {
    if (!pronto || !emailCliente) return;
    setEnviando(true);
    try {
      const resumo = await gerarResumoPdf(pronto);
      const completo = await gerarRelatorioPdf(pronto);
      const paraBase64 = async (b: Blob) => {
        const buf = await new Promise<ArrayBuffer>((res, rej) => {
          const fr = new FileReader();
          fr.onload = () => res(fr.result as ArrayBuffer);
          fr.onerror = () => rej(new Error("Não consegui preparar o anexo."));
          fr.readAsArrayBuffer(b);
        });
        // base64 sem depender de Buffer no navegador
        let bin = "";
        const bytes = new Uint8Array(buf);
        for (let i = 0; i < bytes.length; i += 8192) {
          bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
        }
        return btoa(bin);
      };
      const anexoResumo = await paraBase64(resumo);
      const anexoCompleto = await paraBase64(completo);
      const r = await enviarFn({
        data: {
          resellerId: pronto.revendedor.id,
          competence: pronto.competencia,
          anexos: [
            {
              filename: nomeDoResumo(pronto),
              content: anexoResumo,
              encoding: "base64",
            },
            {
              filename: nomeDoArquivo(pronto, "pdf"),
              content: anexoCompleto,
              encoding: "base64",
            },
          ],
          assunto: `CarBlock — relatório de serviços ${pronto.competencia} — ${pronto.revendedor.nome}`,
          texto: corpoDoEmail({
            nome: pronto.revendedor.nome,
            competencia: pronto.competencia,
            periodo: pronto.periodo,
            linhas: pronto.linhas.length,
            chipsCobrados: pronto.resumo_linhas.cobrados,
            ativas: pronto.resumo_linhas.ativas ?? 0,
            aguardando: pronto.resumo_linhas.aguardando ?? 0,
            canceladas: pronto.resumo_linhas.canceladas ?? 0,
            totalCents: pronto.ordem_servico.total_cents,
            emailContato: pronto.emissao.empresa_email,
          }),
        },
      });
      toast.success(`Relatório enviado para ${r.para}.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível enviar.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <FileText className="h-4 w-4" /> Demonstrativo mensal de serviços
        </CardTitle>
        <CardDescription>
          Confira os valores e baixe o resumo, o PDF detalhado ou o Excel. Os vínculos de linhas refletem o cadastro atual.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => gerar.mutate()} disabled={gerar.isPending}>
            <Download className="mr-1.5 h-4 w-4" />
            {gerar.isPending ? "Montando…" : `Conferir demonstrativo de ${competence}`}
          </Button>
          <span className="text-sm text-muted-foreground">{nome}</span>
        </div>

        {warning && <p role="alert" className="rounded-lg border p-3 text-sm text-destructive">{warning}</p>}
        {pronto && (
          <>
            <div className="rounded-lg border bg-accent/30 p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{invoice ? "Total conferido com a fatura" : "Prévia · sem fatura registrada"}</p>
                  <strong>{plural(pronto.linhas.length, "linha", "linhas")}</strong> ·{" "}
                  {pronto.resumo_linhas.ativas ?? 0} ativas ·{" "}
                  {pronto.resumo_linhas.aguardando ?? 0} aguardando ·{" "}
                  {pronto.resumo_linhas.canceladas ?? 0} canceladas
                </div>
                <div className="text-base font-semibold tabular-nums">
                  {formatBRL(pronto.ordem_servico.total_cents)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={baixarResumo}>
                <FileText className="mr-1.5 h-4 w-4" /> Baixar resumo de 1 página
              </Button>
              <Button variant="outline" onClick={() => baixar("xlsx")}>
                <FileSpreadsheet className="mr-1.5 h-4 w-4" /> Planilha Excel completa
              </Button>
              <Button variant="outline" onClick={() => baixar("pdf")}>
                <FileText className="mr-1.5 h-4 w-4" /> Baixar PDF
              </Button>
              {emailCliente && (
                <Button onClick={enviarPorEmail} disabled={enviando}>
                  <Send className="mr-1.5 h-4 w-4" />
                  {enviando ? "Enviando…" : `Enviar para ${emailCliente}`}
                </Button>
              )}
            </div>

            <p className="text-xs text-muted-foreground">
              O resumo de 1 página traz só o que se confere de vista: o que mudou no mês, veículos,
              chips, serviços e o total — sem a lista de linhas. O arquivo completo (Excel com duas
              abas, ou PDF) fica para quando o revendedor pedir a conferência linha por linha.
            </p>

            {emailCliente ? (
              <p className="flex items-start gap-1.5 rounded-lg border bg-muted p-2 text-xs text-muted-foreground">
                <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  O cliente recebe o PDF em anexo, com o resumo do mês no corpo do e-mail. O envio
                  vai para <strong>{emailCliente}</strong>.
                </span>
              </p>
            ) : (
              <p className="flex items-start gap-1.5 rounded-lg border bg-muted p-2 text-xs text-muted-foreground">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Este revendedor não tem e-mail cadastrado.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

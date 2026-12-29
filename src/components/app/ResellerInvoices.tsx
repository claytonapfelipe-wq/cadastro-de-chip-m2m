import { resellerFinanceSummaryFn } from "@/lib/api/reseller-finance.functions";
import { invoiceBalances } from "@/lib/reseller-contracts";
import { plural } from "@/lib/utils";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, FileText, Loader2, Lock } from "lucide-react";
import {
  invoiceListFn,
  closeCompetenceFn,
  markInvoicePaidFn,
  resellerInvoicesFn,
  resellerCycleFn,
} from "@/lib/api/reseller-invoices.functions";
import { cyclePhase, cyclePhaseLabel, type InvoiceRow } from "@/lib/reseller-contracts";
import { formatBRL } from "@/lib/reseller-calculator";
import { resellersFn } from "@/lib/api/resellers.functions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";

function formatarData(iso: string): string {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

const statusLabel: Record<InvoiceRow["status"], string> = {
  aberta: "Aberta",
  paga: "Paga",
  cancelada: "Cancelada",
};

/** Bloco do ciclo: mostra em que fase está e permite fechar a competência. */
export function InvoiceCyclePanel({ competence }: { competence: string }) {
  const qc = useQueryClient();
  const ciclo = useServerFn(resellerCycleFn);
  const fechar = useServerFn(closeCompetenceFn);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");

  const q = useQuery({
    queryKey: ["reseller-cycle", competence],
    queryFn: () => ciclo({ data: { competence } }),
  });

  const fase = cyclePhase(competence);
  const finance=useServerFn(resellerFinanceSummaryFn);
  const summary=useQuery({
    queryKey:["reseller-finance-summary",competence],
    queryFn:()=>finance({data:{competence}}),
    refetchInterval:30000,
  });
  const candidates=summary.data?.rows.filter(row=>row.active && row.source==="estimate")??[];
  const [draft,setDraft]=useState<typeof candidates|null>(null);
  const [pending,setPending]=useState<{name:string;reason:string}[]>([]);

  const m = useMutation({
    mutationFn: () => fechar({ data: { competence, expected:Object.fromEntries((draft??[]).map(r=>[r.id,r.forecast])) } }),
    onSettled:()=>{
      setDraft(null);
      void qc.invalidateQueries({queryKey:["reseller-review"]});
      void qc.invalidateQueries({queryKey:["reseller-detail"]});
      void qc.invalidateQueries({queryKey:["reseller-finance-summary"]});
    },
    onSuccess: (r) => {
      setErro("");
      setPending(r.pending);
      setAviso(
        `${plural(r.generated, "fatura gerada", "faturas geradas")} para ${competence}. ` +
          `Vencimento em ${formatarData(r.due_date)}. Total ${formatBRL(r.total_cents)}.` +
          ` Faturas existentes preservadas · ${r.preserved}.`,
      );
      void qc.invalidateQueries({ queryKey: ["invoice-list", competence] });
      void qc.invalidateQueries({ queryKey: ["reseller-invoices"] });
      void qc.invalidateQueries({ queryKey: ["reseller-finance-summary"] });
      void qc.invalidateQueries({ queryKey: ["reseller-dashboard"] });
    },
    onError: (e) => {
      setAviso("");
      setErro(e.message);
    },
  });

  return (
    <section className="space-y-3 rounded-md border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">Ciclo do mês</h3>
          <p className="text-sm text-muted-foreground">
            Contagem de veículos e chips do dia <strong>8</strong> ao <strong>15</strong>.
            Fatura gerada até dia 15, com vencimento no dia <strong>25</strong>.
          </p>
        </div>
        <Badge variant={fase === "contagem" ? "default" : "outline"}>
          {cyclePhaseLabel[fase]}
        </Badge>
      </div>

      {q.data && (
        <div className="flex flex-wrap gap-4 text-sm">
          <span>
            Contagem: <strong>{formatarData(q.data.window_start)}</strong> a{" "}
            <strong>{formatarData(q.data.window_end)}</strong>
          </span>
          <span>
            Vencimento: <strong>{formatarData(q.data.due_date)}</strong>
          </span>
        </div>
      )}

      {erro && (
        <Alert variant="destructive">
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}
      {aviso && (
        <Alert>
          <AlertDescription>{aviso}</AlertDescription>
        </Alert>
      )}

      {pending.length>0&&<Alert variant="destructive"><AlertDescription>
        <strong>Fechamentos pendentes de revisão</strong>
        {pending.map((item,i)=><p key={i}>{item.name} · {item.reason}</p>)}
      </AlertDescription></Alert>}
      {draft ? <div className="space-y-3 rounded-lg border bg-card p-3 text-sm">
        <strong>Revisar {plural(draft.length,"fatura")} de {competence} · {formatBRL(draft.reduce((sum,r)=>sum+r.forecast,0))}</strong>
        <p>Confira os mínimos contratuais. Revendedores sem veículos podem ter valores a pagar.</p>
        <ul className="max-h-60 divide-y overflow-auto">{draft.map(r=><li key={r.id} className="flex justify-between gap-2 py-2">
          <span>{r.nome}</span><span className="tabular-nums">{formatBRL(r.forecast)}</span>
        </li>)}</ul>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={m.isPending} onClick={()=>setDraft(null)}>Voltar</Button>
          <Button size="sm" disabled={m.isPending} onClick={()=>m.mutate()}><Lock className="mr-1 size-4"/>Confirmar emissão interna</Button>
        </div>
      </div>:<Button size="sm" disabled={!summary.isSuccess||!candidates.length||m.isPending}
         onClick={()=>{setDraft(candidates);setErro("");setAviso("");setPending([])}}>
        {summary.isError?"Previsão indisponível":summary.isPending?"Conferindo…":candidates.length?"Revisar faturas antes de emitir":"Nenhuma fatura nova para emitir"}
      </Button>}
    </section>
  );
}

/** Lista das faturas de uma competência. */
export function InvoiceListPanel({ competence }: { competence: string }) {
  const qc = useQueryClient();
  const listarRevendedores = useServerFn(resellersFn);
  const revendedores = useQuery({queryKey:["resellers"],queryFn:()=>listarRevendedores({})});
  const nomes = new Map((revendedores.data?.rows??[]).map(r=>[
    r.id,r.trade_name||r.legal_name||r.name
  ]));
  const listar = useServerFn(invoiceListFn);
  const pagar = useServerFn(markInvoicePaidFn);
  const [erro, setErro] = useState("");

  const q = useQuery({
    queryKey: ["invoice-list", competence],
    queryFn: () => listar({ data: { competence } }),
  });

  const m = useMutation({
    mutationFn: (invoice: string) => pagar({ data: { invoice, paid_cents: null, notes: "" } }),
    onSuccess: () => {
      setErro("");
      void qc.invalidateQueries({ queryKey: ["invoice-list", competence] });
      void qc.invalidateQueries({ queryKey: ["reseller-invoices"] });
      void qc.invalidateQueries({ queryKey: ["reseller-finance-summary"] });
      void qc.invalidateQueries({ queryKey: ["reseller-dashboard"] });
    },
    onError: (e) => setErro(e.message),
  });

  const {total,aberto}=invoiceBalances(q.data??[]);
  const [confirmPayment,setConfirmPayment]=useState<string|null>(null);

  return (
    <section className="space-y-3 rounded-md border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">
          Faturas de {competence}
          {(q.data?.length ?? 0) > 0 && (
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              {plural(q.data?.length ?? 0, "fatura")}
            </span>
          )}
        </h3>
        {(q.data?.length ?? 0) > 0 && (
          <span className="text-sm text-muted-foreground">
            Total {formatBRL(total)} · em aberto {formatBRL(aberto)}
          </span>
        )}
      </div>

      {erro && (
        <Alert variant="destructive">
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}

      {q.isPending ? (
        <p className="text-sm text-muted-foreground">
          <Loader2 className="mr-1 inline size-3 animate-spin" />
          Carregando faturas…
        </p>
      ) : (q.data?.length ?? 0) === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhuma fatura registrada nesta competência.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Revendedor</TableHead>
                <TableHead>Valor</TableHead>
                <TableHead>Vencimento</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(q.data ?? []).map((i) => (
                <TableRow key={i.id}>
                  <TableCell className="text-sm">{nomes.get(i.reseller_id) ?? i.reseller_id.slice(0, 8)}</TableCell>
                  <TableCell className="text-sm font-medium">{formatBRL(i.total_cents)}</TableCell>
                  <TableCell className="text-sm">{formatarData(i.due_date)}</TableCell>
                  <TableCell>
                    <Badge variant={i.status === "paga" ? "default" : "outline"}>
                      {statusLabel[i.status]}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {i.status === "aberta" && (confirmPayment===i.id ?
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" disabled={m.isPending} onClick={()=>setConfirmPayment(null)}>Voltar</Button>
                        <Button size="sm" disabled={m.isPending} onClick={()=>{setConfirmPayment(null);m.mutate(i.id)}}>
                          Confirmar recebimento de {formatBRL(i.total_cents)}
                        </Button>
                      </div>
                      : <Button size="sm" variant="outline" disabled={m.isPending} onClick={()=>setConfirmPayment(i.id)}>
                        <CheckCircle2 className="mr-1 size-4" />Marcar paga
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}

/** Histórico de faturas de um revendedor, dentro da ficha. */
export function ResellerInvoiceHistory({ resellerId }: { resellerId: string }) {
  const qc=useQueryClient();
  const listar = useServerFn(resellerInvoicesFn);
  const pagar=useServerFn(markInvoicePaidFn);
  const [confirmId,setConfirmId]=useState<string|null>(null);
  const [erroBaixa,setErroBaixa]=useState("");
  const mBaixa=useMutation({
    mutationFn:(invoice:string)=>pagar({data:{invoice,paid_cents:null,notes:""}}),
    onSuccess:()=>{
      setConfirmId(null);setErroBaixa("");
      for(const key of ["reseller-invoices","reseller-finance-summary","invoice-list","reseller-dashboard"])
        void qc.invalidateQueries({queryKey:[key]});
    },
    onError:(e:Error)=>setErroBaixa(e.message),
  });
  const q = useQuery({
    queryKey: ["reseller-invoices", resellerId],
    queryFn: () => listar({ data: { reseller: resellerId } }),
    refetchInterval:30000,
  });

  if (q.isPending) return null;
  if ((q.data?.length ?? 0) === 0) {
    return (
      <section className="rounded-md border p-4">
        <h4 className="font-semibold">Faturas</h4>
        <p className="text-sm text-muted-foreground">Nenhuma fatura gerada ainda.</p>
      </section>
    );
  }

  return (
    <section className="space-y-2 rounded-md border p-4">
      <h4 className="flex items-center gap-2 font-semibold">
        <FileText className="size-4" />
        Faturas
      </h4>
      {erroBaixa&&<Alert variant="destructive"><AlertDescription>{erroBaixa}</AlertDescription></Alert>}
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Competência</TableHead>
              <TableHead>Valor</TableHead>
              <TableHead>Vencimento</TableHead>
              <TableHead>Situação</TableHead>
              <TableHead>Ação</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(q.data ?? []).map((i) => (
              <TableRow key={i.id}>
                <TableCell className="text-sm">{i.competence}</TableCell>
                <TableCell className="text-sm">{formatBRL(i.total_cents)}</TableCell>
                <TableCell className="text-sm">{formatarData(i.due_date)}</TableCell>
                <TableCell>
                  <Badge variant={i.status === "paga" ? "default" : "outline"}>
                    {statusLabel[i.status]}
                  </Badge>
                </TableCell>
                <TableCell>
                  {i.status === "aberta" && (confirmId === i.id ? (
                    <div className="flex flex-wrap gap-2">
                      <span className="text-xs">Confirmar recebimento integral?</span>
                      <Button size="sm" disabled={mBaixa.isPending} onClick={()=>mBaixa.mutate(i.id)}>
                        Confirmar pagamento
                      </Button>
                      <Button size="sm" variant="outline" onClick={()=>setConfirmId(null)}>Voltar</Button>
                    </div>
                  ):(
                    <Button size="sm" variant="outline" onClick={()=>setConfirmId(i.id)}>
                      <CheckCircle2 className="mr-1 size-4"/>Marcar como paga
                    </Button>
                  ))}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

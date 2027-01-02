import {VehicleCharge} from "./VehicleCharge";
import {ChangeDetails} from "@/components/app/ChangeDetails";
import {decide} from "@/lib/decision";
import { remindFinance } from "@/lib/finance-reminder";
import { PlanTotal } from "./CustomerSummary";
import { priceReview } from "@/lib/customer-summary";
import { LineStatus } from "./LineStatus";
import { cancelCustomerLineFn } from "@/lib/api/customers.functions";
import { allowedActions, canExecuteChipAction } from "@/lib/chip-rules";
import { chipFields, chipIssues } from "@/lib/quality";
import { useSearchReady } from "@/lib/use-search-ready";
import { prazoReativacaoFn } from "@/lib/api/reativacao.functions";
import { saveFeedback } from "@/lib/save-feedback";
import { plural } from "@/lib/utils";
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { customersFn, customerIdentityFn } from "@/lib/api/customers.functions";
import { normalizeDocument } from "@/lib/customer-rules";
import { format, parseISO } from "date-fns";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { chipOptionsFn, saveChipFn, checkChipImeiFn, chipActionFn, chipHistoryFn, discardChipFn, revertInactiveChipFn, disposalReasonsFn, addDisposalReasonFn } from "@/lib/api/chips.functions";
import {
  ACTION_LABELS,
  CHIP_LABELS,
  activationDeadline,
  formatLocalDate,
  todayBR,
  type ChipAction,
  type ChipRow,
} from "@/lib/chip-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
type Options = Awaited<ReturnType<typeof chipOptionsFn>>;

export function ChipFormDialog({
  inline,
  initial,
  focusPrice,
  nextChip,
  options,
  onClose,
  onSaved,
}: {
  inline?: { tab:number; change:(tab:number)=>void; lock:(dirty:boolean)=>void };
  initial: ChipRow | null;
  nextChip?: (() => void) | undefined;
  focusPrice?: "cost" | "sale" | "imei" | "vehicle_plate";
  options: Options;
  onClose: () => void;
  onSaved: () => void;
}) {
  const save = useServerFn(saveChipFn);
  const checkImei = useServerFn(checkChipImeiFn);
  const list=useServerFn(customersFn), identity=useServerFn(customerIdentityFn);
  const [customer,setCustomer]=useState(initial?.client_id??"none");
  const [customerQ,setCustomerQ]=useState("");
  const [customerPage,setCustomerPage]=useState(0);
  const [selectedLabel,setSelectedLabel]=useState("");
  const changed=customer!==(initial?.client_id??"none");
  const needsPrice = changed && customer !== "none";
  const current=useQuery({queryKey:["customer-identity",initial?.client_id],queryFn:()=>identity({data:{id:initial!.client_id!}}),enabled:!!initial?.client_id});
  const term = /^[0-9./ -]+$/.test(customerQ) ? normalizeDocument(customerQ) : customerQ.trim();
  const ready = useSearchReady(term);
  const results = useQuery({
    queryKey: ["customer-options", term, customerPage], enabled: ready,
    queryFn: () => list({data:{q:term,status:"ativos",page:customerPage}}),
  });
  const [f, setF] = useState({
    ...(initial ? { id: initial.id, revision: initial.revision } : {}),
    msisdn: initial?.msisdn ?? "",
    iccid: initial?.iccid ?? "",
    imei: initial?.imei ?? "",
    supplier_id: initial?.supplier_id ?? "",
    carrier_id: initial?.carrier_id ?? "",
    purchase_date: initial?.purchase_date ?? "",
    activation_deadline_override: initial?.activation_deadline_override ?? "",
    activation_date: initial?.activation_date ?? "",
    vehicle_model: initial?.vehicle_model ?? "",
    vehicle_plate: initial?.vehicle_plate ?? "",
    notes: initial?.notes ?? "",
    cost_cents: initial?.cost_cents ?? null,
    sale_cents: initial?.sale_cents ?? null,
  });
  const [original] = useState(f);
  const confirmHolder=()=>decide(customer==="none"?"Desvincular a linha "+(f.msisdn||f.iccid)+" de "+(current.data?.name||"seu titular")+"?":
    (initial?.client_id?"Transferir":"Vincular")+" a linha "+(f.msisdn||f.iccid)+" para "+selectedLabel+"?",
    ["ICCID "+f.iccid,f.vehicle_plate&&"Placa "+f.vehicle_plate,initial?.client_id&&customer!=="none"&&"O vínculo anterior será encerrado.",customer==="none"&&"A linha poderá continuar gerando custos."].filter(Boolean).join(" · "));
  const missing = initial && customer !== "none"
    ? chipIssues(
        { ...initial, client_id: customer, sale_cents: f.sale_cents, vehicle_plate: f.vehicle_plate, imei: f.imei },
        changed || current.data?.active === true,
      )
    : [];
  const dirty = changed || (Object.keys(f) as (keyof typeof f)[]).some(key => original[key] !== f[key]);
  const [error, setError] = useState("");
  const [duplicateIds, setDuplicateIds] = useState<string[] | null>(null);
  const [imeiReview,setImeiReview]=useState<Awaited<ReturnType<typeof checkChipImeiFn>>|null>(null);
  const [imeiApproved,setImeiApproved]=useState(false);
  const [imeiToCheck,setImeiToCheck]=useState(f.imei.trim());
  useEffect(()=>{
    // Qualquer alteração de IMEI exige nova verificação e confirmação.
    setImeiApproved(false);
    const timer=setTimeout(()=>setImeiToCheck(f.imei.trim()),400);
    return ()=>clearTimeout(timer);
  },[f.imei]);
  const imeiCheck=useQuery({
    queryKey:["chip-imei-check",imeiToCheck.toLowerCase(),initial?.id],
    queryFn:()=>checkImei({data:{imei:imeiToCheck,...(initial?.id?{excludeId:initial.id}:{})}}),
    enabled:imeiToCheck.length>=10,
    staleTime:0,
    refetchOnWindowFocus:false,
  });
  const showingImeiCheck=imeiToCheck===f.imei.trim() && imeiCheck.isSuccess
    ? imeiCheck.data : null;
  const mutation = useMutation({
    mutationFn: ({ids,confirmed}:{ids:string[];confirmed:boolean;advance:boolean}) => {
      return save({data:{
        form:{...f,purchase_date:f.purchase_date||null,
          activation_deadline_override:f.activation_deadline_override||null,
          activation_date:f.activation_date||null},
        duplicateIds:ids,imeiConfirmed:confirmed,
        ...(changed?{holder:{expected:initial?.client_id??null,
          customer:customer==="none"?null:customer}}:{}),
      }});
    },
    onSuccess: (r, request) => {
      if (!r.ok) {
        saveFeedback.warning("Chip ainda não salvo. Confira a duplicidade e confirme para continuar.");
        if (r.kind==="imei") {
          setImeiReview(r.conflicts);
          setDuplicateIds(null);
          return;
        }
        setDuplicateIds(r.duplicateIds);
        return;
      }
      if(needsPrice) void remindFinance(customer,1);
      saveFeedback.success(initial ? "Chip atualizado." : "Chip cadastrado.");
      onSaved();
      if (request.advance && nextChip) nextChip();
      else onClose();
    },
    onError: (e) => {
      saveFeedback.error(e);
      setDuplicateIds(null);
      setImeiReview(null);
      setError(e.message);
    },
  });
  const supplier = options.suppliers.find((s) => s.id === f.supplier_id);
  const carriers = options.carriers.filter(
    (c) =>
      (c.active && supplier?.carrier_ids.includes(c.id)) ||
      (c.id === initial?.carrier_id && f.supplier_id === initial.supplier_id),
  );
  function field(
    key: "msisdn" | "iccid" | "imei" | "purchase_date" | "vehicle_model" | "vehicle_plate",
    label: string,
    required = false,
  ) {
    return (
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor={`chip-${key}`}>
          {label}
          {required ? " *" : ""}
        </Label>
        <Input
          id={`chip-${key}`}
          type={key === "purchase_date" ? "date" : "text"}
          inputMode={key === "iccid" ? "numeric" : undefined}
          maxLength={key==="vehicle_model"?120:key==="vehicle_plate"?9:32}
          required={required}
          value={f[key]}
          onChange={(e) => setF({ ...f, [key]: e.target.value })}
          {...(key === "purchase_date" ? { max: todayBR() } : {})}
        />
      </div>
    );
  }

  const lock=inline?.lock;
  useEffect(()=>{lock?.(dirty || mutation.isPending);return ()=>lock?.(false)},[dirty,mutation.isPending,lock]);
  const contents = <>
  {initial && <div hidden={!!inline && inline.tab!==2}>
            <LineStatus line={initial} active={current.data?.active} name={current.data?.name} email={current.data?.email}/>
            {!changed && <PlanTotal data={current.data?.summary} active={current.data?.active} linesOnly/>}
</div>}
          <form
 onInvalidCapture={e=>{const el=e.target as HTMLElement;const section=el.closest<HTMLElement>("[data-section]");if(inline && section){inline.change(Number(section.dataset["section"]));requestAnimationFrame(()=>el.focus())}}}
            onSubmit={async (e) => {
              e.preventDefault();
              if(changed && !await confirmHolder())return;
              setError("");
              mutation.mutate({ids:[],confirmed:false,advance:false});
            }}
            className="min-w-0 space-y-4"
          >
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
<div data-section="0" hidden={!!inline && inline.tab!==0} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              {field("msisdn", "Linha (MSISDN)")}
              {field("iccid", "ICCID", true)}
              <div className="space-y-1.5">
                <Label>Fornecedor *</Label>
                <Select
                  value={f.supplier_id}
                  onValueChange={(value) => setF({ ...f, supplier_id: value, carrier_id: "" })}
                >
                  <SelectTrigger aria-label="Fornecedor">
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {options.suppliers
                      .filter((s) => s.active || s.id === initial?.supplier_id)
                      .map((s) => (
                        <SelectItem key={s.id} value={s.id}>{s.company_name}</SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Operadora *</Label>
                <Select
                  value={f.carrier_id}
                  onValueChange={(value) => setF({ ...f, carrier_id: value })}
                  disabled={!supplier}
                >
                  <SelectTrigger aria-label="Operadora">
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {carriers.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
</div>
            {!initial?.reseller_id && (!initial || ["ativo","aguardando_ativacao"].includes(initial.status)) && (
            <section className="space-y-3 border-t pt-3">
              <h2 className="font-semibold">Vincular cliente (opcional)</h2>
              <p className="text-sm text-muted-foreground">
                {current.data ? "Cliente atual: "+current.data.name : initial?.client_id ? "Carregando cliente vinculado…" : "Nenhum cliente vinculado. Você pode salvar o chip sem selecionar um cliente."}
              </p>
              {needsPrice && <PlanTotal data={results.data?.rows.find(row => row.id===customer)?.summary} linesOnly/>}
              {customer!=="none" && (needsPrice || (initial?.status==="ativo" && f.sale_cents!==initial.sale_cents)) && <p className="text-xs font-medium text-amber-700">{priceReview(f.sale_cents)}</p>}
              {current.error && <p className="text-sm text-destructive">{current.error.message}</p>}
              <Label htmlFor="chip-customer-search">Buscar cliente</Label>
              <Input id="chip-customer-search" placeholder="Nome, CPF/CNPJ ou e-mail" value={customerQ} maxLength={100} onChange={e=>{setCustomerQ(e.target.value);setCustomerPage(0);}}/>
              <Select value={customer} onValueChange={v=>{setCustomer(v);if(v!=="none" && !f.sale_cents)setF({...f,sale_cents:3500});setSelectedLabel(results.data?.rows.find(c=>c.id===v)?.name??"");}}>
                <SelectTrigger aria-label="Cliente"><SelectValue placeholder="Selecione um cliente">{customer==="none"?"Sem vínculo":customer===initial?.client_id?current.data?.name??"Cliente vinculado":selectedLabel||undefined}</SelectValue></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sem vínculo</SelectItem>
                  {initial?.client_id && current.data && <SelectItem value={initial.client_id}>{current.data.name} · {current.data.document}</SelectItem>}
                  {customer!=="none" && customer!==initial?.client_id && selectedLabel && !results.data?.rows.some(c=>c.id===customer) && <SelectItem value={customer}>{selectedLabel}</SelectItem>}
                  {results.data?.rows.filter(c=>c.id!==initial?.client_id).map(c=><SelectItem key={c.id} value={c.id}>{c.name} · {c.document}</SelectItem>)}
                </SelectContent>
              </Select>
              {results.isPending && <p className="text-sm text-muted-foreground">Carregando clientes…</p>}
              {results.data?.rows.length===0 && <p className="text-sm text-muted-foreground">Nenhum cliente ativo encontrado.</p>}
              {results.error && <p className="text-sm text-destructive">{results.error.message}</p>}
              {<div className="flex items-center justify-between gap-2">
                <Button type="button" size="sm" variant="outline" disabled={!customerPage} onClick={()=>setCustomerPage(p=>p-1)}>Anterior</Button>
                <span className="text-xs text-muted-foreground">{results.data?.total??0} clientes · Página {customerPage+1}</span>
                <Button type="button" size="sm" variant="outline" disabled={!results.data||(customerPage+1)*results.data.pageSize>=results.data.total} onClick={()=>setCustomerPage(p=>p+1)}>Próxima</Button>
              </div>}
              {needsPrice && <VehicleCharge customer={customer} chip={initial?.id} months={1} cents={f.sale_cents}/>}
              {changed && <p className="text-sm text-muted-foreground">{customer === "none"
                ? "Ao salvar, o chip ficará sem cliente."
                : "Ao salvar, o chip será vinculado a " + selectedLabel + ". Confira a mensalidade e o veículo."}</p>}
            </section>
            )}
<details open={!inline}><summary className="cursor-pointer text-sm font-semibold">Datas, ativação e observações</summary><div className="mt-3 space-y-3">
              {field("purchase_date", "Data da compra (pode ficar em branco)", false)}
            {!options.suppliers.some((s) => s.active && s.carrier_ids.length) && (
              <Alert>
                <AlertDescription>
                  Nenhum fornecedor ativo com operadora vinculada. Cadastre o fornecedor antes do
                  chip.
                </AlertDescription>
              </Alert>
            )}
            <div className="grid gap-3 border-y py-3 text-sm sm:grid-cols-2">
              <div>
                <Label htmlFor="chip-deadline">Limite de ativação (opcional)</Label>
                <Input id="chip-deadline" type="date" value={f.activation_deadline_override||(f.purchase_date?activationDeadline(f.purchase_date):"")} onChange={e=>setF({...f,activation_deadline_override:e.target.value})}/>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  title="Preenche a data com 90 dias a partir da compra"
                  onClick={() => {
                    // Antes este botão só apagava a data manual e deixava o
                    // campo em branco — o dono digitava e nada aparecia.
                    const base = f.purchase_date || todayBR();
                    const alvo = activationDeadline(base);
                    if (!alvo) {
                      toast.error("Informe a data de compra para calcular os 90 dias.");
                      return;
                    }
                    setF({ ...f, activation_deadline_override: alvo });
                    toast.success(
                      `Data preenchida: ${format(parseISO(alvo), "dd/MM/yyyy")} (90 dias).`,
                    );
                  }}
                >
                  Usar 90 dias
                </Button>
                <p className="text-xs text-muted-foreground">{f.activation_deadline_override?"Data manual":f.purchase_date?"Cálculo automático (compra + 90 dias)":"Informe a compra ou uma data manual"}</p>
              </div>
              <div>
                <Label htmlFor="chip-effective">Data efetiva de ativação</Label>
                <div className="flex items-center gap-2">
                  <Input id="chip-effective" type="date" max={todayBR()} value={f.activation_date} disabled={initial?.status === "inativo" || initial?.status === "descartado"} onChange={e=>setF({...f,activation_date:e.target.value})}/>
                  {f.activation_date && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="shrink-0 text-xs"
                      title="Deixa a data em branco (linha ainda não ativada)"
                      onClick={() => setF({ ...f, activation_date: "" })}
                    >
                      Limpar data
                    </Button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{initial?.status === "inativo" && initial.cancellation_effective_at ? "Solicite a reativação antes de confirmar a nova data." : initial?.status === "inativo" ? "Para ativar este chip, use o botão Ativar linha e confirme a data real junto à operadora." : "Informe uma data antiga se a linha já estiver ativa."}</p>
              </div>
              {initial && (
                <>
                  <div>Envio de cancelamento: {formatDateTimeBR(initial.cancellation_sent_at)}</div>
                  <div>
                    Cancelamento efetivado: {formatDateTimeBR(initial.cancellation_effective_at)}
                  </div>
                </>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="chip-notes">Observações</Label>
              <Textarea
                id="chip-notes"
                value={f.notes}
                maxLength={2000}
                onChange={(e) => setF({ ...f, notes: e.target.value })}
              />
            </div>
</div></details></div>
<div data-section="1" hidden={!!inline && inline.tab!==1}>
<div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                {field("imei", "IMEI do rastreador")}
                {f.imei.trim().length>=10 && imeiToCheck!==f.imei.trim() && (
                  <p className="text-xs text-muted-foreground">Conferindo IMEI…</p>
                )}
                {f.imei.trim().length>=10 && showingImeiCheck && !showingImeiCheck.unchanged
                  && showingImeiCheck.total>0 && (
                  <Alert>
                    <AlertDescription>
                      <strong>Atenção: IMEI já utilizado em {showingImeiCheck.total} {showingImeiCheck.total===1?"outro chip":"outros chips"}.</strong>
                      <div className="mt-2 space-y-1">
                        {showingImeiCheck.rows.slice(0,5).map(c=>(
                          <p key={c.id} className="text-xs">
                            ICCID {c.iccid} · {CHIP_LABELS[c.status as keyof typeof CHIP_LABELS]??c.status}
                            {c.vinculado_cliente?" · vinculado a cliente":c.vinculado_revendedor?" · vinculado a revendedor":" · sem vínculo"}
                          </p>
                        ))}
                        {showingImeiCheck.total>5&&<p className="text-xs">
                          E mais {showingImeiCheck.total-5} registro(s).
                        </p>}
                      </div>
                      <p className="mt-2 text-xs">
                        Confira se é o rastreador correto. Você pode deixar o IMEI em branco
                        para preencher depois, ou confirmar o uso repetido ao salvar.
                      </p>
                    </AlertDescription>
                  </Alert>
                )}
                {imeiCheck.isError && imeiToCheck===f.imei.trim() && f.imei.trim().length>=10 && (
                  <p className="text-xs text-destructive">
                    Não foi possível conferir o IMEI agora. Ao salvar, o servidor fará uma nova verificação.
                  </p>
                )}
              </div>
              {field("vehicle_model", "Veículo (marca / modelo)")}
              {field("vehicle_plate", "Placa")}
</div></div>
<div data-section="2" hidden={!!inline && inline.tab!==2}>
            <section className="grid gap-3 border-t pt-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="chip-cost">Valor de compra (R$)</Label>
                <Input
                  id="chip-cost"
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="quanto a CarBlock pagou"
                  value={f.cost_cents === null ? "" : f.cost_cents / 100}
                  onChange={(e) => {
                    const v = e.target.value;
                    setF({
                      ...f,
                      cost_cents: v === "" ? null : Math.round(Number(v) * 100),
                    });
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="chip-sale">Mensalidade (R$){needsPrice && " *"}</Label>
                <Input
                  id="chip-sale"
                  type="number"
                  min={needsPrice || (initial?.client_id && customer!=="none" && (initial.plan_months??1)===1 && f.sale_cents!==initial.sale_cents) ? 35 : 0}
                  required={needsPrice}
                  step="0.01"
                  placeholder="quanto o cliente paga"
                  value={f.sale_cents === null ? "" : f.sale_cents / 100}
                  onChange={(e) => {
                    const v = e.target.value;
                    setF({
                      ...f,
                      sale_cents: v === "" ? null : Math.round(Number(v) * 100),
                    });
                  }}
                />
              </div>
              <p className="text-xs text-muted-foreground sm:col-span-2">
                O painel usa esses valores para calcular o lucro. Para vincular ou transferir o chip, informe uma mensalidade maior que zero.
              </p>
            </section>
</div>
            {missing.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted p-3">
                <span className="text-sm font-medium">Falta preencher</span>
                {missing.map((key) => (
                  <Button
                    key={key}
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Preencher ${chipFields[key]}`}
                    onClick={(event) => {
if(inline){inline.change(key==="imei"||key==="vehicle_plate"?1:2);requestAnimationFrame(()=>document.getElementById("chip-"+key)?.focus());return}
                      const input = event.currentTarget.form?.querySelector<HTMLInputElement>(`#chip-${key}`);
                      input?.focus();
                      input?.scrollIntoView?.({ block: "center" });
                    }}
                  >
                    {chipFields[key]}
                  </Button>
                ))}
              </div>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={mutation.isPending}
              >
                {inline?"Cancelar":"Voltar"}
              </Button>
              <Button type="submit" disabled={mutation.isPending}>
                {mutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{inline?"Salvar alterações":"Salvar chip"}
              </Button>
              {nextChip && (
                <Button type="button" disabled={mutation.isPending} onClick={async (event) => {
                  if (!dirty) return nextChip();
                  if (!event.currentTarget.form?.reportValidity()) return;
                  if(changed && !await confirmHolder())return;
                  setError("");
                  mutation.mutate({ids:[], confirmed:false, advance:true});
                }}>
                  {dirty ? "Salvar e avançar" : "Pular sem salvar"}
                </Button>
              )}
            </DialogFooter>
          </form>
{initial && <div className="mt-4">
            <ChipOperations chip={initial} disabled={dirty || mutation.isPending} onSaved={() => {onSaved(); onClose();}} />
</div>}</>;
return (<>{inline ? contents : (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open && !mutation.isPending) onClose();
        }}
      >
        <DialogContent onOpenAutoFocus={(event) => {
          const input = focusPrice && document.getElementById(`chip-${focusPrice}`);
          if (input) { event.preventDefault(); input.focus(); input.scrollIntoView?.({block:"center"}); }
        }} className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{initial ? "Editar chip" : "Novo chip M2M"}</DialogTitle>
            <DialogDescription>
              {initial ? `ICCID ${initial.iccid}` : "Cadastro de linha M2M"}
            </DialogDescription>
          </DialogHeader>
{contents}
        </DialogContent>
      </Dialog>
)}
      <AlertDialog open={duplicateIds !== null}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Linha já cadastrada</AlertDialogTitle>
            <AlertDialogDescription>
              A linha {f.msisdn} já pertence a {plural(duplicateIds?.length, "outro chip", "outros chips")}, incluindo
              cancelados. Confirma cadastrar ou salvar esta linha repetida?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => setDuplicateIds(null)}
            >
              Voltar
            </Button>
            <Button
              disabled={mutation.isPending}
              onClick={() => {
                if (duplicateIds) mutation.mutate({ids:duplicateIds,confirmed:imeiApproved,advance:mutation.variables?.advance ?? false});
              }}
            >
              Confirmar linha repetida
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={imeiReview!==null}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>IMEI informado em outro chip</AlertDialogTitle>
            <AlertDialogDescription>
              Esse número já aparece em {imeiReview?.total} registro(s).
              Verifique antes de reutilizar um IMEI que pode pertencer a um cliente ou revendedor.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="max-h-48 space-y-2 overflow-y-auto text-sm">
            {imeiReview?.rows.map(c=>(
              <p key={c.id} className="rounded border p-2">
                ICCID: {c.iccid} · {CHIP_LABELS[c.status as keyof typeof CHIP_LABELS]??c.status}
                {c.vinculado_cliente?" · cliente vinculado":c.vinculado_revendedor?" · revendedor vinculado":" · sem vínculo"}
              </p>
            ))}
            {(imeiReview?.total??0)>20 && <p>Outros registros foram omitidos desta prévia.</p>}
          </div>
          <AlertDialogFooter>
            <Button variant="outline" disabled={mutation.isPending}
              onClick={()=>setImeiReview(null)}>Voltar e corrigir IMEI</Button>
            <Button disabled={mutation.isPending} onClick={()=>{
              setImeiApproved(true);
              setImeiReview(null);
              mutation.mutate({ids:[],confirmed:true,advance:mutation.variables?.advance ?? false});
            }}>Confirmar IMEI repetido e salvar</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function ChipActionDialog({
  chip,
  action,
  onClose,
  onSaved,
}: {
  chip: ChipRow;
  action: ChipAction;
  onClose: () => void;
  onSaved: () => void;
}) {
  const act = useServerFn(chipActionFn);
  const prever = useServerFn(prazoReativacaoFn);
  const pedido = action === "chip_reativacao_solicitada";
  const prazo = useQuery({
    queryKey: ["previsao-reativacao",chip.id], queryFn: () => prever({}),
    enabled: pedido, refetchInterval: 30_000, refetchOnMount: "always",
  });
  const needsDate = action === "chip_ativado" || action === "chip_reativado";
  const [date, setDate] = useState(todayBR());
  const m = useMutation({
    mutationFn: () =>
      act({
        data: {
          id: chip.id,
          revision: chip.revision,
          action,
          ...(needsDate ? { activation_date: date } : {}),
        },
      }),
    onSuccess: () => {
      toast.success(pedido ? "Pedido registrado. Confira o prazo no sino." :
        action === "chip_reativado" ? "Linha ativa. Confira o vínculo e avise o solicitante." : ACTION_LABELS[action]);
      if (action === "chip_reativado") window.dispatchEvent(new CustomEvent("linha-reativada", { detail: chip.id }));
      onSaved();
      onClose();
    },
  });
  const description =
    action === "chip_reativacao_solicitada"
      ? "Registre após solicitar à operadora. Prazo de até 72 horas comerciais, de segunda a sexta, das 8h às 18h de São Paulo, exceto feriados cadastrados. A equipe receberá um lembrete diário."
      : action === "chip_reativado"
      ? "A operadora confirmou que a linha está ativa? Depois de confirmar, confira o cliente ou revendedor vinculado e avise quem pediu a reativação."
      : action === "chip_inativado"
      ? "Confirma a inativação desta linha? A linha continuará no sistema e poderá ser ativada novamente, vinculada ou enviada para cancelamento. Não envia comandos à operadora."
      : action === "chip_ativado" && chip.status === "inativo"
      ? "A operadora já confirmou que a linha inativa foi ativada? Informe a data real. O sistema preservará o vínculo e o histórico; esta confirmação não faz a ativação na operadora."
      : action === "chip_cancelamento_enviado"
      ? "Envie cancelamentos pela aba Cancelamentos, com motivo obrigatório e desvinculação prévia."
      : action === "chip_nao_cancelado"
        ? "Você já reenviou o pedido à operadora? O sistema apenas registra o reenvio e reinicia o prazo de 72 horas úteis."
        : action === "chip_cancelado"
          ? "Confirma que o cancelamento foi efetivado externamente? O horário atual será registrado."
          : "Confirma que a ativação foi efetivada externamente? Esta ação não envia comandos à operadora; o histórico anterior será preservado.";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !m.isPending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{ACTION_LABELS[action]}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="break-all text-sm">
          Linha: {chip.msisdn ?? "—"} · ICCID: {chip.iccid}
        </div>
        {m.error && (
          <Alert variant="destructive">
            <AlertDescription>{m.error.message}</AlertDescription>
          </Alert>
        )}
        {pedido && <p className="text-sm font-semibold" role="status">
          {prazo.data ? "Se registrar agora, o prazo termina em " + formatDateTimeBR(prazo.data) :
            prazo.isError ? "Prazo indisponível. Reabra o pedido para tentar novamente." : "Calculando prazo…"}
        </p>}
        {needsDate && (
          <div className="space-y-2">
            <Label htmlFor="activation-date">{action === "chip_reativado" ? "Data da reativação efetiva *" : "Data da ativação efetiva *"}</Label>
            <Input
              id="activation-date"
              type="date"
              value={date}
              max={todayBR()}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={m.isPending}>
            Voltar
          </Button>
          <Button onClick={() => m.mutate()} disabled={m.isPending || (pedido && !prazo.data) || (needsDate && !date)}>
            {m.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Confirmar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const SNAPSHOT_FIELDS: Record<string, string> = {
  msisdn: "Linha",
  iccid: "ICCID",
  imei: "IMEI",
  supplier_id: "Fornecedor (ID)",
  carrier_id: "Operadora (ID)",
  purchase_date: "Compra",
  activation_date: "Ativação",
  activation_deadline: "Limite de ativação",
  reactivation_requested_at: "Pedido de reativação",
  reactivation_date: "Data de reativação",
  cancellation_sent_at: "Envio de cancelamento",
  cancellation_effective_at: "Cancelamento efetivado",
  status: "Situação",
  notes: "Observações",
  client_id: "Cliente (ID)",
  cliente_anterior: "Cliente anterior (ID)",
  cliente_novo: "Cliente novo (ID)",
  motivo: "Motivo",
  disposal_reason: "Motivo do descarte",
  disposed_at: "Descartado em",
  vehicle_model: "Modelo do veículo",
  vehicle_plate: "Placa",
};
function Snapshot({ value }: { value: unknown }) {
  if (!value || typeof value !== "object") return <span>—</span>;
  const data = value as Record<string, unknown>;
  return (
    <dl className="space-y-1 text-xs">
      {Object.entries(SNAPSHOT_FIELDS).map(([key, label]) => {
        const v = data[key];
        const text =
          typeof v !== "string"
            ? "—"
            : key.endsWith("_at")
              ? formatDateTimeBR(v)
              : key.endsWith("_date") || key === "activation_deadline"
                ? formatLocalDate(v)
                : key === "status" && v in CHIP_LABELS
                  ? CHIP_LABELS[v as keyof typeof CHIP_LABELS]
                  : v;
        return (
          <div className="break-words" key={key}>
            <dt className="inline font-semibold">{label}: </dt>
            <dd className="inline">{text}</dd>
          </div>
        );
      })}
    </dl>
  );
}
export function ChipHistoryDialog({ chip, onClose, children }: { children?: React.ReactNode; chip: Pick<ChipRow,"id"|"iccid">; onClose: () => void }) {
  const get = useServerFn(chipHistoryFn);
  const [page, setPage] = useState(0);
  const q = useQuery({
    queryKey: ["chip-history", chip.id, page],
    queryFn: () => get({ data: { id: chip.id, page } }),
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Histórico do chip</DialogTitle>
          <DialogDescription>ICCID {chip.iccid} · Horário de Brasília</DialogDescription>
        </DialogHeader>
        {children}
        {q.isPending && <Loader2 className="h-5 w-5 animate-spin" />}
        {q.error && (
          <Alert variant="destructive">
            <AlertDescription>{q.error.message}</AlertDescription>
          </Alert>
        )}
        <ol className="ml-2 border-l pl-5">
          {q.data?.entries.map((e) => (
            <li key={e.id} className="relative pb-6">
              <div className="absolute -left-6 top-1.5 h-2 w-2 rounded-full bg-primary" />
              <div className="font-semibold">{ACTION_LABELS[e.action] ?? e.action}</div>
              <div className="text-xs text-muted-foreground">
                {formatDateTimeBR(e.created_at)} · {e.actor_name}
              </div>
              <div className="mt-1 text-sm">
                {e.previous_status ? CHIP_LABELS[e.previous_status] : "Novo"} →{" "}
                {CHIP_LABELS[e.new_status]}
              </div>
              <ChangeDetails before={e.before_data} after={e.after_data}/>
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer text-primary">Antes e depois</summary>
                <div className="mt-2 grid gap-4 sm:grid-cols-2">
                  <div>
                    <h3 className="mb-2 font-semibold">Antes</h3>
                    <Snapshot value={e.before_data} />
                  </div>
                  <div>
                    <h3 className="mb-2 font-semibold">Depois</h3>
                    <Snapshot value={e.after_data} />
                  </div>
                </div>
              </details>
            </li>
          ))}
        </ol>
        {q.data?.total === 0 && <p className="text-muted-foreground">Nenhum evento encontrado.</p>}
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page === 0}
            onClick={() => setPage((p) => p - 1)}
          >
            Anterior
          </Button>
          <span className="text-sm">
            Página {page + 1} de {Math.max(1, Math.ceil((q.data?.total ?? 0) / 25))}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={!q.data || (page + 1) * 25 >= q.data.total}
            onClick={() => setPage((p) => p + 1)}
          >
            Próxima
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Descarte: a última fase do chip.
 *
 * São três passos, de propósito, para não acontecer por acidente:
 *   1. a pergunta "realmente deseja descartar" com SIM / NÃO;
 *   2. o motivo, podendo criar um motivo próprio na hora;
 *   3. o CPF de quem está descartando, conferido no banco.
 */
export function ChipDiscardDialog({
  chip,
  onClose,
  onSaved,
}: {
  chip: ChipRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const act = useServerFn(discardChipFn);
  const getReasons = useServerFn(disposalReasonsFn);
  const addReason = useServerFn(addDisposalReasonFn);
  const reasons = useQuery({ queryKey: ["disposal-reasons"], queryFn: () => getReasons() });
  const [step, setStep] = useState<1 | 2>(1);
  const [reason, setReason] = useState("");
  const [novoMotivo, setNovoMotivo] = useState("");
  const [criando, setCriando] = useState(false);
  const [note, setNote] = useState("");
  const m = useMutation({
    mutationFn: () =>
      act({
        data: {
          id: chip.id,
          revision: chip.revision,
          reason,
          note: note.trim() || undefined,
        },
      }),
    onSuccess: () => {
      toast.success("Chip descartado");
      onSaved();
      onClose();
    },
  });
  const criar = useMutation({
    mutationFn: () => addReason({ data: { label: novoMotivo.trim() } }),
    onSuccess: (code) => {
      toast.success("Motivo criado");
      setReason(code);
      setNovoMotivo("");
      setCriando(false);
      reasons.refetch();
    },
  });
  const precisaNota = reason === "outro";
  const podeEnviar =
    !!reason &&
    (!precisaNota || note.trim().length > 0);

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !m.isPending) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Dar baixa definitiva (descarte)</DialogTitle>
          <DialogDescription>
            O chip sai do estoque e das cobranças e <strong>não pode mais ser reativado</strong>.
          </DialogDescription>
        </DialogHeader>
        <div className="break-all text-sm">
          Linha: {chip.msisdn ?? "—"} · ICCID: {chip.iccid}
        </div>

        {step === 1 && (
          <>
            <Alert variant="destructive">
              <AlertDescription>
                Realmente deseja descartar esta linha? Esta ação é definitiva e não tem volta.
              </AlertDescription>
            </Alert>
            <DialogFooter className="gap-2 sm:gap-2">
              <Button variant="outline" onClick={onClose} className="flex-1">NÃO</Button>
              <Button variant="destructive" onClick={() => setStep(2)} className="flex-1">SIM</Button>
            </DialogFooter>
          </>
        )}

        {step === 2 && (
          <>
            <div className="space-y-2">
              <Label>Motivo do descarte *</Label>
              {!criando ? (
                <div className="flex gap-2">
                  <select
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  >
                    <option value="">Selecione o motivo</option>
                    {(reasons.data ?? []).map((r) => (
                      <option key={r.code} value={r.code}>{r.label}</option>
                    ))}
                  </select>
                  <Button type="button" variant="outline" size="sm" onClick={() => setCriando(true)}>
                    + Novo
                  </Button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Input
                    placeholder="Descreva o novo motivo"
                    maxLength={80}
                    value={novoMotivo}
                    onChange={(e) => setNovoMotivo(e.target.value)}
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={novoMotivo.trim().length < 3 || criar.isPending}
                    onClick={() => criar.mutate()}
                  >
                    {criar.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Criar"}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setCriando(false)}>
                    Cancelar
                  </Button>
                </div>
              )}
              {criar.error && <p className="text-sm text-destructive">{criar.error.message}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="discard-note">
                {precisaNota ? "Descreva o motivo *" : "Observação (opcional)"}
              </Label>
              <Textarea
                id="discard-note"
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={precisaNota ? "Ex.: chip queimado na troca do veículo" : "Detalhe que ajude no histórico"}
              />
            </div>
            <p className="text-sm">Confirme com seu PIN. O sistema usará o CPF do seu cadastro sem exibi-lo.</p>
            {m.error && (
              <Alert variant="destructive"><AlertDescription>{m.error.message}</AlertDescription></Alert>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setStep(1)} disabled={m.isPending}>Voltar</Button>
              <Button variant="destructive" onClick={() => m.mutate()} disabled={m.isPending || !podeEnviar}>
                {m.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Concluir descarte
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Corrige um chip que entrou como inativo mas que a operadora cancelou. */
export function ChipRevertDialog({
  chip,
  onClose,
  onSaved,
}: {
  chip: ChipRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const act = useServerFn(revertInactiveChipFn);
  const [effective, setEffective] = useState("");
  const m = useMutation({
    mutationFn: () => act({ data: { id: chip.id, effective } }),
    onSuccess: () => {
      toast.success("Chip movido para cancelados");
      onSaved();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !m.isPending) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Corrigir: inativo para cancelado</DialogTitle>
          <DialogDescription>
            Use quando a operadora confirmar que a linha foi cancelada. O chip passa para a
            aba Cancelados com a data real do cancelamento.
          </DialogDescription>
        </DialogHeader>
        <div className="break-all text-sm">
          Linha: {chip.msisdn ?? "—"} · ICCID: {chip.iccid}
        </div>
        <div className="space-y-2">
          <Label htmlFor="revert-date">Data do cancelamento *</Label>
          <Input
            id="revert-date"
            type="date"
            max={todayBR()}
            value={effective}
            onChange={(e) => setEffective(e.target.value)}
          />
        </div>
        <p className="text-sm">Confirme com seu PIN pessoal.</p>
        {m.error && (
          <Alert variant="destructive"><AlertDescription>{m.error.message}</AlertDescription></Alert>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={m.isPending}>Voltar</Button>
          <Button onClick={() => m.mutate()} disabled={m.isPending || !effective}>
            {m.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Confirmar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
function ChipOperations({
  chip,
  disabled,
  onSaved,
}: {
  chip: ChipRow;
  disabled: boolean;
  onSaved: () => void;
}) {
  const [op, setOp] = useState<ChipAction | "history" | "correct" | null>(null);
  const props = { chip, onClose: () => setOp(null), onSaved };
  const titles: Partial<Record<ChipAction, string>> = {
    chip_ativado: "Ativar linha",
    chip_cancelado: "Confirmar cancelamento",
    chip_reativado: "Confirmar reativação",
  };
  const actions = allowedActions(chip.status).filter((a) =>
    canExecuteChipAction(chip, a),
  );
  const canCancel = actions.includes("chip_cancelamento_enviado");
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {actions
          .filter(
            (a) => a !== "chip_descartado" && a !== "chip_cancelamento_enviado",
          )
          .map((a) => (
            <Button
              key={a}
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={() => setOp(a)}
            >
              {titles[a] ?? ACTION_LABELS[a]}
            </Button>
          ))}
        {chip.status === "inativo" && (
          <Button
            size="sm"
            disabled={disabled}
            onClick={() => setOp("correct")}
          >
            Corrigir para cancelada
          </Button>
        )}
        {!chip.reseller_id &&
          ["ativo", "aguardando_ativacao"].includes(chip.status) && (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                document.getElementById("chip-customer-search")?.focus()
              }
            >
              {chip.client_id
                ? "Transferir para outro cliente"
                : "Vincular a cliente"}
            </Button>
          )}
        {canCancel && !chip.reseller_id && (
          <Button
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() =>
              chip.client_id
                ? setOp("chip_cancelamento_enviado")
                : window.location.assign(
                    "/cancelamentos?iccid=" + encodeURIComponent(chip.iccid),
                  )
            }
          >
            Enviar para cancelamento
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => setOp("history")}>
          Histórico
        </Button>
        {!chip.client_id &&
          !chip.reseller_id &&
          chip.status !== "descartado" && (
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive"
              disabled={disabled}
              onClick={() => setOp("chip_descartado")}
            >
              Descartar linha
            </Button>
          )}
      </div>
      {disabled && (
        <p className="text-xs text-muted-foreground">
          Salve as alterações antes de mudar a situação da linha.
        </p>
      )}
      {canCancel && chip.reseller_id && (
        <p>Desvincule a linha em Revendedores antes de cancelar.</p>
      )}
      {op === "history" ? (
        <ChipHistoryDialog {...props} />
      ) : op === "correct" ? (
        <ChipRevertDialog {...props} />
      ) : op === "chip_descartado" ? (
        <ChipDiscardDialog {...props} />
      ) : op === "chip_cancelamento_enviado" ? (
        <CancelLinked {...props} />
      ) : (
        op && <ChipActionDialog {...props} action={op} />
      )}
    </>
  );
}

function CancelLinked({
  chip,
  onSaved,
  onClose,
}: {
  chip: ChipRow;
  onSaved: () => void;
  onClose: () => void;
}) {
  const request = useServerFn(cancelCustomerLineFn);
  const [reason, setReason] = useState("");
  const cancel = useMutation({
    mutationFn: () =>
      request({
        data: {
          chip: chip.id,
          revision: chip.revision,
          customer: chip.client_id!,
          reason,
        },
      }),
    onSuccess: () => {
      toast.success("Linha desvinculada. Acompanhe o prazo na aba Cancelamentos.");
      onSaved();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !cancel.isPending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Desvincular e solicitar cancelamento?</DialogTitle>
          <DialogDescription>
            A linha {chip.msisdn || chip.iccid} será retirada do cliente e
            ficará em processo de cancelamento. Confira a devolução do
            rastreador em caso de locação. A baixa definitiva depende da
            confirmação da operadora.
          </DialogDescription>
        </DialogHeader>
        <Label htmlFor="cancel-reason">Motivo obrigatório</Label>
        <Input
          id="cancel-reason"
          value={reason}
          maxLength={200}
          onChange={(e) => setReason(e.target.value)}
        />
        {cancel.error && <p role="alert">{cancel.error.message}</p>}
        <DialogFooter>
          <Button
            disabled={cancel.isPending}
            variant="outline"
            onClick={onClose}
          >
            Voltar
          </Button>
          <Button
            variant="destructive"
            disabled={!reason.trim() || cancel.isPending}
            onClick={() => cancel.mutate()}
          >
            Desvincular e solicitar cancelamento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

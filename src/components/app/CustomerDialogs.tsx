import { LastActivity } from "./LastActivity";
import { CustomerEmail } from "./CustomerEmail";
import { CustomerPortfolio } from "./CustomerPortfolio"
import { AirTags } from "@/components/app/AirTags";
import type { ReviewField } from "@/lib/quality";
import { CompanyLookup } from "./CompanyLookup";
import { portfolioFn, customerIdentityFn } from "@/lib/api/customers.functions";
import { saveFeedback } from "@/lib/save-feedback";
import {
  address,
  labels,
  profileKeys,
  type ProfileKey,
  phoneMask,
  documentMask,
  validPhone,
  localPhone,
  digits,
} from "@/lib/customer-profile";
import { normalizeDocument, validDocument } from "@/lib/customer-rules";
import { useState, useEffect, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation } from "@tanstack/react-query";
import { saveCustomerFn, customerDetailsFn } from "@/lib/api/customers.functions";
import { customerSchema, type Customer } from "@/lib/customer-rules";
import { useEdicao } from "@/lib/use-edicao";
import { Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  AssignmentDialog,
  type AssignmentChip,
  CustomerLines,
  type CustomerIdentity,
} from "./CustomerLines";
import { OperationalTimeline } from "./OperationalTimeline";
export function CustomerForm({
  profileOnly=false,
  focusField,
  nextCustomer,
  allowLink = false,
  initial,
  onClose,
  onSaved,
}: {
  profileOnly?:boolean;
  nextCustomer?: (() => void) | undefined;
  focusField?: ReviewField | undefined;
  allowLink?: boolean;
  initial: Customer | null;
  onClose: () => void;
  onSaved: (customer: CustomerIdentity) => void;
}) {
  const save = useServerFn(saveCustomerFn);
  const portfolio = useServerFn(portfolioFn);
  const activity = useQuery({queryKey:["customer-details",initial?.id,"portfolio"], enabled:!!initial, queryFn:()=>portfolio({data:initial!.id})});
  const [created, setCreated] = useState<CustomerIdentity | null>(null);
  const [showAddress,show]=useState(!initial || !!(focusField && focusField in address));
  const [cepHint, setCepHint] = useState("");
  const lookup = useRef<AbortController | null>(null);
  useEffect(() => () => lookup.current?.abort(), []);
  const [f, setF] = useState({
    ...(Object.fromEntries(profileKeys.map((k) => [k, initial?.[k] ?? ""])) as Record<
      ProfileKey,
      string
    >),
    ...(initial ? { id: initial.id, revision: initial.revision } : {}),
    cep: (initial?.cep ?? "").replace(/^(\d{5})(\d+)/, "$1-$2"),
    cpf_responsavel: documentMask(initial?.cpf_responsavel ?? ""),
    whatsapp: phoneMask(initial?.whatsapp ?? ""),
    telefone_secundario: phoneMask(initial?.telefone_secundario ?? ""),
    name: initial?.name ?? "",
    document: documentMask(initial?.document ?? ""),
    email: initial?.email ?? "",
    phone: phoneMask(initial?.phone ?? ""),
  });
  const [error, setError] = useState("");

  const [original] = useState(f);
  const dirty =
    !created && (Object.keys(f) as (keyof typeof f)[]).some((k) => original[k] !== f[k]);
  const doc = normalizeDocument(f.document);
  const pj = doc.length > 11 || /[A-Z]/.test(doc);
  const badPhone = !validPhone(f.phone) && digits(f.phone) !== initial?.phone;
  function close(after: () => void = onClose) {
    if (!dirty || window.confirm("Descartar as alterações não salvas?")) after();
  }
  async function changeCep(raw: string) {
    lookup.current?.abort();
    const cep = digits(raw);
    const masked = cep.replace(/^(\d{5})(\d+)/, "$1-$2");
    setF({ ...f, cep: masked });
    setCepHint(cep && cep.length !== 8 ? "CEP não encontrado" : "");
    if (cep.length !== 8) return;
    const req = new AbortController();
    lookup.current = req;
    setCepHint("Consultando CEP…");
    try {
      const res = await fetch("https://viacep.com.br/ws/" + cep + "/json/", { signal: req.signal });
      if (!res.ok) throw Error();
      const data = await res.json();
      if (req.signal.aborted) return;
      if (data.erro) {
        setCepHint("CEP não encontrado");
        return;
      }
      setF((prev) => {
        if (prev.cep !== masked) return prev;
        const next = { ...prev, pais: prev.pais.trim() ? prev.pais : "Brasil" };
        for (const k of ["logradouro", "bairro", "cidade", "uf"] as const) {
          const value = data[k === "cidade" ? "localidade" : k];
          if (typeof value === "string" && value && prev[k] === f[k]) next[k] = value;
        }
        return next;
      });
      setCepHint("");
    } catch {
      if (!req.signal.aborted)
        setCepHint("Consulta indisponível. Preencha o endereço manualmente.");
    }
  }
  const [usePrimary, setUsePrimary] = useState(false);
  const separateWhatsApp =
    !usePrimary &&
    !!original.whatsapp &&
    localPhone(original.whatsapp) !== localPhone(original.phone);
  function extraField(k: ProfileKey) {
    const label =
      k === "logradouro"
        ? "Endereço"
        : k === "rg_ie"
          ? "Inscrição Estadual"
          : k === "data_nascimento_fundacao"
            ? "Data de fundação"
            : k === "responsavel"
              ? "Responsável pela empresa"
              : labels[k];
    return (
      <div
        key={k}
        className={`min-w-0 space-y-1 ${k === "ponto_referencia" || k === "observacoes" ? "sm:col-span-2" : ""}`}
      >
        <Label htmlFor={"extra-" + k}>{label}</Label>
        {k === "observacoes" ? (
          <textarea
            id="extra-observacoes"
            rows={3}
            className="w-full rounded-md border bg-background p-2 text-sm"
            maxLength={4000}
            value={f[k]}
            onChange={(e) => setF({ ...f, [k]: e.target.value })}
          />
        ) : (
          <Input
            id={"extra-" + k}
            type={k === "data_nascimento_fundacao" ? "date" : "text"}
            maxLength={k === "uf" ? 2 : k === "cep" ? 9 : 254}
            value={f[k]}
            onChange={(e) => {
              const v = e.target.value;
              if (k === "cep") void changeCep(v);
              else
                setF({
                  ...f,
                  [k]: k === "uf" ? v.toUpperCase() : k === "cpf_responsavel" ? documentMask(v) : v,
                });
            }}
          />
        )}
        {k === "cpf_responsavel" &&
          f[k] &&
          !(normalizeDocument(f[k]).length === 11 && validDocument(f[k])) && (
            <p className="text-sm text-destructive">CPF do responsável inválido</p>
          )}
        {k === "cep" && cepHint && (
          <p role="status" className="text-sm">
            {cepHint}
          </p>
        )}
      </div>
    );
  }
  function submit(action: "next" | "link" | "close") {
    if (badPhone) {
      setError("Telefone ou DDD inválido");
      return;
    }
    const v = customerSchema.safeParse(f);
    if (!v.success) {
      if(v.error.issues.some(i=>String(i.path[0]) in address))show(true);
      saveFeedback.warning("Cliente não salvo. Revise os campos indicados.");
      setError(v.error.issues[0]?.message ?? "Dados inválidos");
      return;
    }
    setError("");
    m.mutate(action);
  }
  // "Tem outro colaborador com este cliente aberto?"
  const edicao = useEdicao("customer", initial?.id ?? null, Boolean(initial));

  const m = useMutation({
    mutationFn: (_action: "next" | "link" | "close") => save({ data: f }),
    onSuccess: ({ id }, action) => {
      saveFeedback.success("Cliente salvo.");
      const identity = { id, name: f.name, document: doc, active: initial?.active ?? true };
      onSaved(identity);
      if (action === "next" && nextCustomer) {
        nextCustomer();
        return;
      }
      if (action === "link") {
        setCreated(identity);
        return;
      }
      onClose();
    },
    onError: (e) => {
      saveFeedback.error(e);
      setError(e.message);
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !m.isPending) close();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl"
        onOpenAutoFocus={(e) => {
          if (!focusField) return;
          const id = (focusField in address ? "extra-" : "customer-") + focusField;
          const input = (e.currentTarget as HTMLElement).querySelector<HTMLInputElement>("#" + id);
          if (input) {
            e.preventDefault();
            input.focus();
            input.scrollIntoView?.({ block: "center" });
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {created
              ? "Vincular chip · " + created.name
              : initial
                ? "Editar cliente"
                : "Novo cliente"}
          </DialogTitle>
          <DialogDescription>
            {initial ? (initial.active ? "Cliente ativo" : "Cliente inativo") : "Dados do cliente"}
          </DialogDescription>
          {initial && <LastActivity summary={activity.data?.summary ?? initial.summary}/>}
          {edicao.outroMexendo && (
            <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertDescription>
                <span className="flex items-start gap-2">
                  <Users className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    <strong>{edicao.quem}</strong> está com o cadastro deste cliente aberto agora.
                    Para não refazer o mesmo trabalho, combine com ele ou vá para o próximo cliente.
                  </span>
                </span>
              </AlertDescription>
            </Alert>
          )}
        </DialogHeader>
        {created ? (
          <>
            <CustomerLines customer={created} onSaved={() => onSaved(created)} />
            <AirTags client={created} />
            <Button type="button" onClick={onClose}>
              Concluir
            </Button>
          </>
        ) : (
          <><form
            className="min-w-0 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit("close");
            }}
          >
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              {(
                [
                  ["name", pj ? "Razão social" : "Nome completo"],
                  ["document", "CPF / CNPJ"],
                  ["phone", "Telefone / WhatsApp"],
                  ["telefone_secundario", "Telefone secundário"],
                  ["email", "E-mail"],
                ] as const
              ).map(([k, l]) => (
                <div
                  key={k}
                  className={`min-w-0 space-y-1 ${k === "email" ? "sm:col-span-2" : ""}`}
                >
                  <Label htmlFor={"customer-" + k}>
                    {l}
                    {k !== "telefone_secundario" ? " *" : " (opcional)"}
                  </Label>
                  <Input
                    id={"customer-" + k}
                    required={k !== "telefone_secundario"}
                    type={
                      k === "email"
                        ? "email"
                        : k === "phone" || k === "telefone_secundario"
                          ? "tel"
                          : "text"
                    }
                    value={f[k]}
                    maxLength={k === "name" ? 160 : k === "email" ? 254 : 30}
                    onChange={(e) =>
                      setF({
                        ...f,
                        ...(k === "phone" && !separateWhatsApp
                          ? { whatsapp: phoneMask(e.target.value) }
                          : {}),
                        [k]:
                          k === "phone" || k === "telefone_secundario"
                            ? phoneMask(e.target.value)
                            : k === "document"
                              ? documentMask(e.target.value)
                              : e.target.value,
                      })
                    }
                  />
                  {k === "email" && <CustomerEmail email={f.email} buttonOnly />}
                  {k === "document" && doc && (
                    <p className="text-sm">
                      {pj ? "Pessoa jurídica" : "Pessoa física"} ·{" "}
                      {validDocument(doc)
                        ? "Documento válido"
                        : pj
                          ? "CNPJ inválido"
                          : "CPF inválido"}
                    </p>
                  )}
                  {k === "document" && pj && validDocument(doc) && (
                    <CompanyLookup
                      key={doc}
                      doc={doc}
                      current={f}
                      disabled={m.isPending}
                      apply={(patch) => {
                        lookup.current?.abort();
                        setCepHint("");
                        setF({ ...f, ...patch });
                      }}
                    />
                  )}
                  {k === "phone" && validPhone(f.whatsapp || f.phone) && (
                    <a
                      className="block text-sm font-medium text-emerald-700"
                      target="_blank"
                      rel="noreferrer"
                      href={"https://wa.me/55" + localPhone(f.whatsapp || f.phone)}
                    >
                      Abrir WhatsApp
                      {separateWhatsApp && localPhone(f.phone) !== localPhone(f.whatsapp)
                        ? " · " + f.whatsapp
                        : ""}
                    </a>
                  )}
                  {k === "phone" &&
                    separateWhatsApp &&
                    localPhone(f.phone) !== localPhone(f.whatsapp) &&
                    validPhone(f.phone) && (
                      <button
                        type="button"
                        className="block text-left text-xs text-primary underline"
                        onClick={() => {
                          setUsePrimary(true);
                          setF({ ...f, whatsapp: f.phone });
                        }}
                      >
                        Usar o telefone principal no WhatsApp
                      </button>
                    )}
                  {k === "phone" && badPhone && f.phone && (
                    <p className="text-sm text-destructive">Telefone ou DDD inválido</p>
                  )}
                </div>
              ))}
              {pj &&
                (
                  [
                    "nome_fantasia",
                    "rg_ie",
                    "data_nascimento_fundacao",
                    "responsavel",
                    "cpf_responsavel",
                  ] as const
                ).map(extraField)}
              <Button type="button" variant="outline" className="sm:col-span-2 justify-between" aria-expanded={showAddress} aria-controls="customer-address" onClick={()=>show(!showAddress)}>
                {showAddress?"Recolher endereço":"Mostrar endereço"} <span aria-hidden>{showAddress?"▲":"▼"}</span>
              </Button>
              <div id="customer-address" className={showAddress?"grid gap-3 sm:col-span-2 sm:grid-cols-2":"hidden"}>
                {(Object.keys(address) as (keyof typeof address)[]).map(extraField)}
              </div>
              {extraField("observacoes")}
            </div>
            {initial && !profileOnly && <CustomerPortfolio id={initial.id} name={initial.name} />}
            {initial && !profileOnly && <AirTags client={initial} />}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={m.isPending}
                onClick={() => close()}
              >
                Voltar
              </Button>
              <Button disabled={m.isPending}>Salvar cliente</Button>
              {nextCustomer && (
                <Button
                  type="button"
                  disabled={m.isPending}
                  onClick={() => (dirty ? submit("next") : close(nextCustomer))}
                >
                  {dirty ? "Salvar e avançar" : "Pular sem salvar"}
                </Button>
              )}
              {allowLink && !initial && (
                <Button type="button" onClick={() => submit("link")} disabled={m.isPending}>
                  Salvar e vincular chip
                </Button>
              )}
            </DialogFooter>
          </form>
            {initial && !profileOnly && <CustomerLines customer={{...initial,summary:activity.data?.summary ?? initial.summary}} onSaved={() => onSaved(initial)} />}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
export function CustomerDetails({
  customer,
  onClose,
  onSaved,
}: {
  customer: CustomerIdentity;
  onClose: () => void;
  onSaved: () => void;
}) {
  const get = useServerFn(customerDetailsFn);
  const [page, setPage] = useState(0);
  const d = useQuery({
    queryKey: ["customer-details", customer.id, page],
    queryFn: () => get({ data: { id: customer.id, page } }),
  });
  return (
    <>
      <Dialog
        open
        onOpenChange={(o) => {
          if (!o) onClose();
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{customer.name}</DialogTitle>
            <DialogDescription>
              {customer.document} · {customer.active ? "Ativo" : "Inativo"}
            </DialogDescription>
          </DialogHeader>
          {d.error && (
            <Alert variant="destructive">
              <AlertDescription>{d.error.message}</AlertDescription>
            </Alert>
          )}
          <CustomerPortfolio id={customer.id} name={customer.name} />
          <CustomerLines customer={customer} onSaved={onSaved} />
          <AirTags client={customer} />
          <h2 className="font-semibold">Histórico do cliente</h2>
          <OperationalTimeline entries={d.data?.history ?? []} />
          <div className="flex justify-between">
            <Button
              variant="outline"
              size="sm"
              disabled={!page}
              onClick={() => setPage((p) => p - 1)}
            >
              Anterior
            </Button>
            <span className="text-sm">Histórico · {page + 1}</span>
            <Button
              variant="outline"
              size="sm"
              disabled={!d.data || (page + 1) * 25 >= d.data.totalHistory}
              onClick={() => setPage((p) => p + 1)}
            >
              Próxima
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ChipCustomerDetails({
  id,
  onClose,
  onSaved,
}: {
  id: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const identity = useServerFn(customerIdentityFn);
  const customer = useQuery({
    queryKey: ["customer-identity", id],
    queryFn: () => identity({ data: { id } }),
  });
  if (customer.data)
    return <CustomerDetails customer={customer.data} onClose={onClose} onSaved={onSaved} />;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ficha do cliente</DialogTitle>
          <DialogDescription>{customer.error?.message ?? "Carregando…"}</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  );
}

export function StockAssignment({
  chip,
  onClose,
  onSaved,
}: {
  chip: AssignmentChip;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [creating, setCreating] = useState(false);
  return (
    <AssignmentDialog
      chip={chip}
      transfer={false}
      onClose={onClose}
      onSaved={onSaved}
      createCustomer={(select) => (
        <>
          <Button type="button" variant="outline" onClick={() => setCreating(true)}>
            Cadastrar novo cliente
          </Button>
          {creating && (
            <CustomerForm
              initial={null}
              onClose={() => setCreating(false)}
              onSaved={(customer) => {
                select(customer);
                onSaved();
              }}
            />
          )}
        </>
      )}
    />
  );
}

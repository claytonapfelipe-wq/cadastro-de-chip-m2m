import type { ReviewField } from "@/lib/quality";
import { CompanyLookup } from "./CompanyLookup";
import { customerIdentityFn } from "@/lib/api/customers.functions";
import { saveFeedback } from "@/lib/save-feedback";
import {
  address,
  details,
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
import { Users, ChevronDown, MapPin, ContactRound } from "lucide-react";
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
  focusField,
  nextCustomer,
  showAddress = false,
  allowLink = false,
  initial,
  onClose,
  onSaved,
}: {
  nextCustomer?: (() => void) | undefined;
  focusField?: ReviewField | undefined;
  showAddress?: boolean;
  allowLink?: boolean;
  initial: Customer | null;
  onClose: () => void;
  onSaved: (customer: CustomerIdentity) => void;
}) {
  const save = useServerFn(saveCustomerFn);
  const [created, setCreated] = useState<CustomerIdentity | null>(null);
  const [cepHint, setCepHint] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({ Endereço: showAddress });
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
  function section(title: string, group: Partial<typeof labels>) {
    const expanded = !!open[title];
    const location = group === address;
    const Icon = location ? MapPin : ContactRound;
    const fields = (Object.keys(group) as ProfileKey[]).filter((k) => pj || k !== "nome_fantasia");
    const count = fields.filter((k) => f[k].trim()).length;
    const city = [f.cidade, f.uf].filter(Boolean).join(" / ");
    const summary = location
      ? [f.logradouro, f.numero, f.bairro, city, f.cep].filter(Boolean).join(" · ")
      : [pj && f.nome_fantasia, f.codigo_externo && "Código " + f.codigo_externo]
          .filter(Boolean)
          .join(" · ");
    return (
      <div className="overflow-hidden rounded-xl border border-primary/30">
        <button
          type="button"
          className="flex w-full items-center gap-2 bg-primary/5 p-3 text-left transition-colors hover:bg-primary/10 focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-primary sm:gap-3"
          aria-expanded={expanded}
          onClick={() => setOpen({ ...open, [title]: !expanded })}
        >
          <Icon aria-hidden className="hidden size-5 shrink-0 text-primary sm:block" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{title}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {summary ||
                (count
                  ? count + " de " + fields.length + " campos preenchidos"
                  : location
                    ? "CEP, rua, bairro e cidade"
                    : "Documentos, contatos e observações")}
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground">
            {expanded ? "Fechar" : count ? "Ver dados" : "Preencher"}
            <ChevronDown aria-hidden className={expanded ? "size-4 rotate-180" : "size-4"} />
          </span>
        </button>
        {open[title] && (
          <div className="grid gap-3 p-3 sm:grid-cols-2">
            {fields.map((k) => {
              const label =
                pj && k === "rg_ie"
                  ? "Inscrição Estadual"
                  : pj && k === "data_nascimento_fundacao"
                    ? "Data de fundação"
                    : labels[k];
              return (
                <div key={k} className={k === "observacoes" ? "sm:col-span-2" : ""}>
                  <Label htmlFor={"extra-" + k}>{label}</Label>
                  {k === "observacoes" ? (
                    <textarea
                      id={"extra-" + k}
                      className="w-full rounded-md border bg-background p-2"
                      maxLength={4000}
                      value={f[k]}
                      onChange={(e) => setF({ ...f, [k]: e.target.value })}
                    />
                  ) : (
                    <Input
                      id={"extra-" + k}
                      type={
                        k === "data_nascimento_fundacao"
                          ? "date"
                          : k === "email_financeiro"
                            ? "email"
                            : "text"
                      }
                      maxLength={k === "uf" ? 2 : k === "cep" ? 9 : 254}
                      value={f[k]}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (k === "cep") void changeCep(v);
                        else
                          setF({
                            ...f,
                            [k]:
                              k === "uf"
                                ? v.toUpperCase()
                                : k === "cpf_responsavel"
                                  ? documentMask(v)
                                  : k === "telefone_secundario"
                                    ? phoneMask(v)
                                    : v,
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
            })}
          </div>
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
          <DialogDescription>Dados do cliente</DialogDescription>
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
            <Button type="button" onClick={onClose}>
              Concluir
            </Button>
          </>
        ) : (
          <form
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
            {(
              [
                ["name", pj ? "Razão social" : "Nome completo"],
                ["document", "CPF / CNPJ"],
                ["phone", "Telefone principal"],
                ["whatsapp", "WhatsApp"],
                ["email", "E-mail principal"],
              ] as const
            ).map(([k, l]) => (
              <div key={k} className="space-y-1">
                <Label htmlFor={"customer-" + k}>
                  {l}
                  {k !== "whatsapp" ? " *" : " (opcional)"}
                </Label>
                <Input
                  id={"customer-" + k}
                  required={k !== "whatsapp"}
                  type={k === "email" ? "email" : "text"}
                  value={f[k]}
                  maxLength={k === "name" ? 160 : k === "email" ? 254 : 30}
                  onChange={(e) =>
                    setF({
                      ...f,
                      [k]:
                        k === "phone" || k === "whatsapp"
                          ? phoneMask(e.target.value)
                          : k === "document"
                            ? documentMask(e.target.value)
                            : e.target.value,
                    })
                  }
                />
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
                      setOpen({ ...open, "Dados complementares": true, Endereço: true });
                    }}
                  />
                )}
                {k === "whatsapp" && (
                  <>
                    {!f.whatsapp && (
                      <p className="text-xs text-muted-foreground">
                        Se ficar vazio, o botão usa o telefone principal.
                      </p>
                    )}
                    {validPhone(f.whatsapp || f.phone) ? (
                      <a
                        className="text-sm font-medium text-emerald-700"
                        target="_blank"
                        rel="noreferrer"
                        href={"https://wa.me/55" + localPhone(f.whatsapp || f.phone)}
                      >
                        Abrir WhatsApp
                      </a>
                    ) : (
                      f.whatsapp && (
                        <p className="text-sm text-destructive">WhatsApp ou DDD inválido</p>
                      )
                    )}
                  </>
                )}
                {k === "phone" && badPhone && f.phone && (
                  <p className="text-sm text-destructive">Telefone ou DDD inválido</p>
                )}
              </div>
            ))}
            <p className="text-sm">Situação · {initial?.active === false ? "Inativo" : "Ativo"}</p>
            {section("Dados complementares", details)}
            {section("Endereço", address)}
            {initial && <CustomerLines customer={initial} onSaved={() => onSaved(initial)} />}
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
          <CustomerLines customer={customer} onSaved={onSaved} />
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

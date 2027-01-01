import { messagingPhone } from "@/lib/messaging-phone";
import { StaffPhone, useDirectory } from "@/components/app/BellRules";
import { showPinSettings } from "@/components/app/PersonalPin";
import { saveFeedback } from "@/lib/save-feedback";
import { plural } from "@/lib/utils";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  Power,
  PowerOff,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import {
  staffAccessFn,
  createUserFn,
  listUsersFn,
  setActiveFn,
  updateUserFn,
  syncStatusFn,
  adminSetCpfFn,
  signupRequestsFn,
  approveSignupFn,
  rejectSignupFn,
} from "@/lib/api/app.functions";
import { can, type AppRole } from "@/lib/user-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { formatCpf } from "@/lib/cpf";
import { Spinner } from "@/components/app/Loading";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/_authenticated/usuarios")({
  beforeLoad: ({ context }) => {
    if (!can(context.me.role, "usuarios.gerenciar")) throw redirect({ to: "/painel" });
  },
  head: () => ({
    meta: [
      { title: "Usuários | CarBlock Chips M2M" },
      { name: "description", content: "Gestão de contas de administradores e colaboradores." },
      { property: "og:title", content: "Usuários | CarBlock Chips M2M" },
      {
        property: "og:description",
        content: "Gestão de contas de administradores e colaboradores.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: UsuariosPage,
});

type User = Awaited<ReturnType<typeof listUsersFn>>[number];
type FormState = {
  id?: string;
  username: string;
  full_name: string;
  email: string;
  role: AppRole;
  password: string;
  cpf: string;
};
const EMPTY: FormState = {
  username: "",
  full_name: "",
  email: "",
  role: "colaborador",
  password: "",
  cpf: "",
};

function UsuariosPage() {
  const { me } = Route.useRouteContext();
  const qc = useQueryClient();
  const list = useServerFn(listUsersFn);
  const create = useServerFn(createUserFn);
  const update = useServerFn(updateUserFn);
  const toggle = useServerFn(setActiveFn);
  const users = useQuery({ queryKey: ["usuarios"], queryFn: () => list() });
  const directory = useDirectory();
  const [phoneDraft, setPhoneDraft] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const contact = directory.list.data?.find(row => row.staff === form?.id);
  const inactive = users.data?.some(user => user.id === form?.id && !user.active);
  const [formError, setFormError] = useState<string | null>(null);
  const [repeatPassword, repeat] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [confirm, setConfirm] = useState<User | null>(null);
  const [cpfDe, setCpfDe] = useState<User | null>(null);
  const [cpfNovo, setCpfNovo] = useState("");
  const [cpfErro, setCpfErro] = useState<string | null>(null);
  const setCpf = useServerFn(adminSetCpfFn);

  const mCpf = useMutation({
    mutationFn: (v: { id: string; cpf: string }) => setCpf({ data: v }),
    onSuccess: () => {
      saveFeedback.success("CPF salvo.");
      setCpfDe(null);
      setCpfErro(null);
      qc.invalidateQueries({ queryKey: ["usuarios"] });
    },
    onError: (e: Error) => {
      saveFeedback.error(e);
      setCpfErro(e.message);
    },
  });

  const save = useMutation({
    mutationFn: async (f: FormState) => {
      const base = {
        username: f.username,
        full_name: f.full_name,
        email: f.email,
        role: f.role,
        cpf: f.cpf.replace(/[^0-9]/g, ""),
      };
      const phone = messagingPhone(phoneDraft ?? "");
      if (phoneDraft !== null && (phoneDraft.trim() || contact?.phone) && !phone)
        throw new Error("Informe um WhatsApp válido com DDD.");
      const user = f.id ? await update({
          data: { ...base, id: f.id, ...(f.password ? { password: f.password } : {}) },
        }) : await create({ data: { ...base, password: f.password } });
      if (phone && phone !== contact?.phone) {
        try {
          await directory.save.mutateAsync({rows: [{
            staff: user.id, name: user.full_name, email: user.email.trim(), phone,
            categories: contact?.categories ?? [], revision: contact?.revision ?? 0,
          }]});
        } catch {
          void directory.list.refetch();
          return false;
        }
      }
      return true;
    },
    onSuccess: (complete, f) => {
      if (!complete) toast.error("Usuário salvo. Confira o WhatsApp pelo atalho na lista e tente salvar o número novamente.");
      else saveFeedback.success(f.id ? "Usuário atualizado." : "Usuário criado.");
      setForm(null);
      qc.invalidateQueries({ queryKey: ["usuarios"] });
    },
    onError: (e) => {
      saveFeedback.error(e);
      setFormError(e instanceof Error ? e.message : "Erro ao salvar.");
    },
  });
  const status = useMutation({
    mutationFn: (u: User) => toggle({ data: { id: u.id, active: !u.active } }),
    onSuccess: (u) => {
      toast.success(u.active ? "Usuário reativado." : "Usuário desativado.");
      qc.invalidateQueries({ queryKey: ["usuarios"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro."),
    onSettled: () => {setConfirm(null); void qc.invalidateQueries({queryKey:["usuarios"]});},
  });

  function open(f: FormState) {
    setFormError(null);
    repeat("");
    setShowPwd(false);
    setPhoneDraft(null);
    setForm(f);
  }

  return (
    <div className="space-y-6">
      <PainelSincronizacao />
      <PainelAprovacao />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Usuários</h1>
          <p className="text-sm text-muted-foreground">
            Somente administradores ativos podem gerenciar contas.
          </p>
        </div>
        <AccessControl team={(users.data??[]).filter(u=>u.active && u.id!==me.id && u.role==="colaborador")}/>
        <Button onClick={() => open(EMPTY)}>
          <Plus className="mr-1.5 h-4 w-4" /> Novo usuário
        </Button>
      </div>

      {users.isLoading && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
      {users.error && (
        <Alert variant="destructive">
          <AlertDescription>{users.error.message}</AlertDescription>
        </Alert>
      )}
      {users.data && users.data.length === 0 && (
        <p className="text-muted-foreground">Nenhum usuário cadastrado.</p>
      )}

      <div className="grid gap-3">
        {users.data?.map((u) => (
          <Card key={u.id} className={u.active ? "" : "opacity-70"}>
            <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{u.full_name}</span>
                  <Badge variant={u.role === "administrador" ? "default" : "secondary"}>
                    {u.role === "administrador"
                      ? "Administrador"
                      : u.role === "colaborador"
                        ? "Colaborador"
                        : "Sem perfil"}
                  </Badge>
                  {!u.active && <Badge variant="destructive">Inativo</Badge>}
                  {u.id === me.id && <Badge variant="outline">Você</Badge>}
                </div>
                <div className="truncate text-sm text-muted-foreground">
                  @{u.username} · {u.email}
                </div>
                {u.active && <StaffPhone id={u.id}/>}
                <div className="text-xs">
                  {(u as { cpf?: string | null }).cpf ? (
                    <span className="text-muted-foreground">
                      CPF {formatCpf((u as { cpf?: string | null }).cpf!)}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="font-semibold text-primary underline underline-offset-4"
                      onClick={() => { setCpfNovo(""); setCpfErro(null); setCpfDe(u); }}
                    >
                      Informar CPF (falta)
                    </button>
                  )}
                </div>
                <div className="text-xs text-muted-foreground">
                  Atualizado em {formatDateTimeBR(u.updated_at)}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {u.id===me.id && <Button size="sm" variant="outline" onClick={()=>showPinSettings()}>Trocar meu PIN</Button>}
                {u.id!==me.id && u.role==="colaborador"&&<AccessControl user={u}/>}
                {u.id!==me.id && u.role==="colaborador"&&<Button size="sm" variant="outline" onClick={()=>showPinSettings(u.id,u.full_name)}>Redefinir PIN</Button>}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    open({
                      id: u.id,
                      username: u.username,
                      full_name: u.full_name,
                      cpf: (u as { cpf?: string | null }).cpf ?? "",
                      email: u.email,
                      role: u.role ?? "colaborador",
                      password: "",
                    })
                  }
                >
                  <Pencil className="mr-1.5 h-4 w-4" /> Editar
                </Button>
                {u.id !== me.id && (
                  <Button
                    variant={u.active ? "outline" : "secondary"}
                    size="sm"
                    onClick={() => setConfirm(u)}
                  >
                    {u.active ? (
                      <PowerOff className="mr-1.5 h-4 w-4" />
                    ) : (
                      <Power className="mr-1.5 h-4 w-4" />
                    )}
                    {u.active ? "Desativar" : "Reativar"}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form?.id ? "Editar usuário" : "Novo usuário"}</DialogTitle>
          </DialogHeader>
          {form && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                setFormError(null);
                if(form.password && form.password!==repeatPassword){setFormError("As senhas não coincidem.");return;}
                save.mutate(form);
              }}
            >
              {formError && (
                <Alert variant="destructive">
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              )}
              <div className="space-y-2">
                <Label htmlFor="f-name">Nome completo</Label>
                <Input
                  id="f-name"
                  value={form.full_name}
                  onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="f-cpf">CPF</Label>
                <Input
                  id="f-cpf"
                  inputMode="numeric"
                  maxLength={14}
                  placeholder="000.000.000-00"
                  value={form.cpf}
                  onChange={(e) => setForm({ ...form, cpf: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">
                  Obrigatório para descartes. O sistema confere o CPF cadastrado após validar o PIN.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="f-user">Usuário</Label>
                  <Input
                    id="f-user"
                    autoCapitalize="none"
                    value={form.username}
                    onChange={(e) => setForm({ ...form, username: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Perfil</Label>
                  <Select
                    value={form.role}
                    onValueChange={(v) => setForm({ ...form, role: v as AppRole })}
                    disabled={form.id === me.id}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="colaborador">Colaborador</SelectItem>
                      <SelectItem value="administrador">Administrador</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="f-email">E-mail</Label>
                <Input
                  id="f-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="f-whatsapp">Telefone WhatsApp com DDD</Label>
                <Input
                  id="f-whatsapp"
                  type="tel"
                  autoComplete="tel"
                  placeholder="(41) 99999-9999"
                  disabled={save.isPending || (!!form.id && !contact)}
                  value={phoneDraft ?? contact?.phone ?? ""}
                  onChange={e => setPhoneDraft(e.target.value)}
                  onBlur={() => {
                    const normalized = messagingPhone(phoneDraft ?? "");
                    if (normalized) setPhoneDraft(normalized);
                  }}
                />
                <p className="text-xs text-muted-foreground">
                  {inactive ? "Reative o usuário para editar o WhatsApp." :
                    form.id && !contact ? (directory.list.isPending ? "Consultando contato…" : "Contato indisponível. Atualize a página.") :
                    "O sistema inclui o código 55. Este número também será usado nos alertas da equipe."}
                </p>
                {phoneDraft && messagingPhone(phoneDraft) !== contact?.phone && (
                  <label key={messagingPhone(phoneDraft)} className="block text-sm">
                    <input type="checkbox" required /> Confirmei o número e a autorização para receber alertas.
                  </label>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="f-pwd">{form.id ? "Nova senha (opcional)" : "Senha inicial"}</Label>
                <div className="relative">
                  <Input
                    id="f-pwd"
                    type={showPwd ? "text" : "password"}
                    autoComplete="new-password"
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground"
                    aria-label={showPwd ? "Ocultar senha" : "Mostrar senha"}
                  >
                    {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Mínimo de 8 caracteres. Entregue a senha à pessoa por um canal seguro.
                </p>
              </div>
              {form.password && <label className="block text-sm">Confirmar senha
                <Input type="password" autoComplete="new-password" required value={repeatPassword} onChange={e=>repeat(e.target.value)}/>
                {repeatPassword && form.password!==repeatPassword && <span className="text-destructive">As senhas não coincidem.</span>}
              </label>}
              {form.id && <Button type="button" variant="outline" disabled={save.isPending} onClick={()=>{
                if(window.confirm("Fechar o formulário sem salvar as alterações e abrir a troca de PIN?")){
                  setForm(null);
                  showPinSettings(form.id===me.id?undefined:form.id,form.full_name);
                }
              }} className={form.id===me.id||form.role==="colaborador"?"":"hidden"}>{form.id===me.id?"Trocar meu PIN":"Redefinir PIN do colaborador"}</Button>}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setForm(null)}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={save.isPending || (!!form.password && form.password!==repeatPassword)}>
                  {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Salvar
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm?.active ? "Desativar usuário?" : "Reativar usuário?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.active
                ? `${confirm?.full_name} perderá o acesso imediatamente. Os registros são mantidos.`
                : `${confirm?.full_name} voltará a ter acesso ao sistema.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (confirm) status.mutate(confirm);
              }}
              disabled={status.isPending}
            >
              Confirmar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}


/** Mostra que cada colaborador ativo está ligado nos dois canais de aviso. */
function PainelSincronizacao() {
  const ler = useServerFn(syncStatusFn);
  const [somentePendentes, setSomentePendentes] = useState(false);
  const q = useQuery({
    queryKey: ["sync-colaboradores"],
    queryFn: () => ler({}),
    refetchInterval: 60_000,
  });
  const ativos = q.data?.colaboradores.filter(c => c.active) ?? [];
  const pendentes = ativos.filter(c => c.aparelhos === 0);
  const filtrar = somentePendentes && pendentes.length > 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Avisos dos colaboradores</CardTitle>
        <CardDescription>
          Cada colaborador precisa permitir notificações em cada navegador ou aplicativo instalado.
          O cadastro do aparelho não confirma a entrega de um aviso.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {q.isPending ? (
          <Spinner label="Conferindo…" />
        ) : q.isError ? (
          <p className="text-sm text-destructive">{(q.error as Error).message}</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                { n: q.data.resumo.total, l: "colaboradores ativos" },
                { n: q.data.resumo.com_email, l: "recebem e-mail" },
                { n: ativos.length - pendentes.length, l: "com aparelho registrado" },
                { n: q.data.resumo.sem_papel, l: "sem papel definido" },
              ].map(({ n, l }) => (
                <div key={l} className="rounded-lg border p-3 text-center">
                  <div className="text-2xl font-bold tabular-nums">{n}</div>
                  <div className="text-xs text-muted-foreground">{l}</div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/30 p-3 text-sm">
              <div className="min-w-0 flex-1 basis-60" role="status">
                {pendentes.length ? (
                  <>
                    <p className="font-semibold text-destructive">
                      {plural(pendentes.length, "colaborador", "colaboradores")} sem aparelho registrado
                    </p>
                    <p>Oriente cada pessoa a entrar no sistema, tocar em “Ativar notificações” e permitir os avisos.</p>
                  </>
                ) : ativos.length ? "Todos os colaboradores ativos têm aparelho registrado." : "Nenhum colaborador ativo."}
              </div>
              {pendentes.length > 0 && (
                <Button size="sm" variant="outline" aria-pressed={filtrar}
                  onClick={() => setSomentePendentes(!filtrar)}>
                  {filtrar ? "Mostrar todos" : "Ver sem aparelho"}
                </Button>
              )}
              <Button size="sm" variant="outline" disabled={q.isFetching} onClick={() => void q.refetch()}>
                {q.isFetching ? "Atualizando…" : "Atualizar"}
              </Button>
            </div>

            {q.data.resumo.sem_papel > 0 && (
              <div
                role="alert"
                className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
              >
                {plural(q.data.resumo.sem_papel, "colaborador ativo", "colaboradores ativos")} sem papel definido — não recebem
                avisos até o papel ser atribuído.
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th className="p-2">Colaborador</th>
                    <th className="p-2">Papel</th>
                    <th className="p-2">E-mail</th>
                    <th className="p-2">Aparelho</th>
                  </tr>
                </thead>
                <tbody>
                  {(filtrar ? pendentes : ativos)
                    .map((c) => (
                      <tr key={c.id} className="border-b">
                        <td className="p-2">{c.nome}</td>
                        <td className="p-2">
                          <Badge variant="secondary">{c.role}</Badge>
                        </td>
                        <td className="p-2">
                          {c.recebe_email ? (
                            <span className="flex items-center gap-1 text-green-700">
                              <CheckCircle2 className="h-3.5 w-3.5" /> ligado
                            </span>
                          ) : (
                            <span className="text-destructive">sem e-mail</span>
                          )}
                        </td>
                        <td className="p-2 text-muted-foreground">
                          {c.aparelhos > 0 ? plural(c.aparelhos, "aparelho") : <span className="font-medium text-destructive">Ativação pendente</span>}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** Gera o link de cadastro e mostra os convites já emitidos. */
/**
 * Fila de cadastros que pediram acesso. Nada entra no sistema antes daqui:
 * a conta existe, mas sem perfil e sem papel, então o login é recusado.
 */
function PainelAprovacao() {
  const qc = useQueryClient();
  const listar = useServerFn(signupRequestsFn);
  const aprovar = useServerFn(approveSignupFn);
  const recusar = useServerFn(rejectSignupFn);
  const [papel, setPapel] = useState<Record<string, AppRole>>({});
  const [motivo, setMotivo] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);

  const q = useQuery({ queryKey: ["cadastros"], queryFn: () => listar({}) });
  const pendentes = (q.data ?? []).filter((s) => s.status === "pendente");

  const recarregar = () => {
    qc.invalidateQueries({ queryKey: ["cadastros"] });
    qc.invalidateQueries({ queryKey: ["usuarios"] });
  };

  const mAprovar = useMutation({
    mutationFn: (v: { userId: string; role: AppRole }) => aprovar({ data: v }),
    onSuccess: (r) => {
      toast.success(
        r.email?.enviado
          ? "Aprovado. A pessoa já recebeu o e-mail de liberação."
          : "Aprovado. O e-mail de aviso não pôde ser enviado.",
      );
      setErro(null);
      recarregar();
    },
    onError: (e: Error) => setErro(e.message),
  });

  const mRecusar = useMutation({
    mutationFn: (v: { userId: string; note?: string | undefined }) => recusar({ data: v }),
    onSuccess: () => {
      toast.success("Cadastro recusado e a conta foi removida.");
      setErro(null);
      recarregar();
    },
    onError: (e: Error) => setErro(e.message),
  });

  if (q.isPending) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          Pedidos de acesso{" "}
          {pendentes.length > 0 && <Badge variant="destructive">{pendentes.length}</Badge>}
        </CardTitle>
        <CardDescription>
          {pendentes.length
            ? "Estas pessoas se cadastraram e esperam liberação. Enquanto não aprovar, não entram no sistema."
            : "Nenhum pedido esperando. O link de convite foi desativado: quem entra é criado por você aqui em Colaboradores. Se alguém se cadastrar pela tela de login, o pedido aparece nesta lista e só entra depois da sua aprovação."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {erro && (
          <Alert variant="destructive">
            <AlertDescription>{erro}</AlertDescription>
          </Alert>
        )}

        {pendentes.map((s) => (
          <div key={s.user_id} className="space-y-2 rounded-lg border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{s.full_name}</span>
                  {!s.tem_perfil && <Badge variant="secondary">sem acesso</Badge>}
                </div>
                <p className="truncate text-sm text-muted-foreground">
                  @{s.username} · {s.email}
                  {s.cpf ? " · CPF " + s.cpf : " · CPF não informado"}
                </p>
                <p className="text-xs text-muted-foreground">
                  Pedido em {formatDateTimeBR(s.created_at)}
                  {!s.tem_conta ? " · conta removida" : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={papel[s.user_id] ?? "colaborador"}
                  onValueChange={(v) => setPapel({ ...papel, [s.user_id]: v as AppRole })}
                >
                  <SelectTrigger className="w-[150px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="colaborador">Colaborador</SelectItem>
                    <SelectItem value="administrador">Administrador</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  disabled={mAprovar.isPending || !s.tem_conta}
                  onClick={() =>
                    mAprovar.mutate({
                      userId: s.user_id,
                      role: papel[s.user_id] ?? "colaborador",
                    })
                  }
                >
                  <CheckCircle2 className="mr-1.5 h-4 w-4" /> Aprovar
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={mRecusar.isPending}
                  onClick={() =>
                    mRecusar.mutate({ userId: s.user_id, note: motivo[s.user_id] || undefined })
                  }
                >
                  Recusar
                </Button>
              </div>
            </div>
            <Input
              placeholder="Motivo da recusa (opcional, vai no e-mail)"
              value={motivo[s.user_id] ?? ""}
              maxLength={200}
              onChange={(e) => setMotivo({ ...motivo, [s.user_id]: e.target.value })}
            />
          </div>
        ))}

        {(q.data ?? []).some((s) => s.status !== "pendente") && (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">
              Já analisados ({(q.data ?? []).filter((s) => s.status !== "pendente").length})
            </summary>
            <div className="mt-2 space-y-1">
              {(q.data ?? [])
                .filter((s) => s.status !== "pendente")
                .slice(0, 20)
                .map((s) => (
                  <p key={s.user_id} className="text-xs text-muted-foreground">
                    {s.full_name} · @{s.username} ·{" "}
                    <Badge variant="outline">
                      {s.status === "aprovado" ? "aprovado" : "recusado"}
                    </Badge>
                    {s.reviewed_at ? " em " + formatDateTimeBR(s.reviewed_at) : ""}
                  </p>
                ))}
            </div>
          </details>
        )}
      </CardContent>
    </Card>
  );
}

function AccessControl({ user, team = [] }: { user?: User; team?: User[] }) {
  const call = useServerFn(staffAccessFn);
  const cache = useQueryClient();
  const [open, setOpen] = useState(false);
  const [erase, setErase] = useState(false);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [confirmed, check] = useState(false);
  const [targets, select] = useState<User[]>([]);
  function clear() {
    setOpen(false);
    setPassword("");
    setRepeat("");
    setErase(false);
    check(false);
  }
  const save = useMutation({
    retry: false,
    mutationFn: () =>
      user
        ? call({ data: { op: "password", id: user.id, ...(erase ? {} : { password }) } })
        : call({ data: { op: "block", ids: targets.map((u) => u.id) } }),
    onSuccess: (r) => {
      if (r.pending)
        toast.warning(
          "Acesso ao painel bloqueado. Falha na sincronização de " +
            r.pending +
            " conta(s) com a autenticação.",
        );
      else
        toast.success(
          user
            ? erase
              ? "Senha invalidada. Defina outra para liberar o acesso."
              : "Senha redefinida."
            : "Colaboradores desativados.",
        );
      clear();
    },
    onError: (e) => toast.error(e.message),
    onSettled: () => cache.invalidateQueries({ queryKey: ["usuarios"] }),
  });
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        disabled={!user && !team.length}
        onClick={() => {
          select(team);
          setOpen(true);
        }}
      >
        {user ? "Redefinir senha" : "Bloquear todos os colaboradores"}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!v && !save.isPending) clear();
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-auto">
          <DialogHeader>
            <DialogTitle>
              {user
                ? "Senha de " + user.full_name
                : "Bloquear " + targets.length + " colaboradores?"}
            </DialogTitle>
          </DialogHeader>
          {user ? (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={erase}
                  onChange={(e) => {
                    setErase(e.target.checked);
                    check(false);
                    setPassword("");
                    setRepeat("");
                  }}
                />{" "}
                Invalidar senha sem definir outra
              </label>
              {erase ? (
                <p>O usuário precisará de uma nova senha definida pelo administrador.</p>
              ) : (
                <>
                  <label>
                    Nova senha (8 a 72 caracteres)
                    <Input
                      type="password"
                      autoComplete="new-password"
                      maxLength={72}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        check(false);
                      }}
                    />
                  </label>
                  <label>
                    Confirmar nova senha
                    <Input
                      type="password"
                      autoComplete="new-password"
                      maxLength={72}
                      value={repeat}
                      onChange={(e) => {
                        setRepeat(e.target.value);
                        check(false);
                      }}
                    />
                  </label>
                  {repeat && password !== repeat && <p role="alert">As senhas não coincidem.</p>}
                </>
              )}
              <p>As sessões no painel serão encerradas. O PIN será mantido.</p>
            </>
          ) : (
            <>
              <p>
                As contas listadas serão desativadas e perderão o acesso ao painel e aos alertas da
                equipe. Administradores mantêm o acesso. Reative cada pessoa em Usuários.
              </p>
              <ul>
                {targets.map((t) => (
                  <li key={t.id}>{t.full_name}</li>
                ))}
              </ul>
            </>
          )}
          <label>
            <input type="checkbox" checked={confirmed} onChange={(e) => check(e.target.checked)} />{" "}
            Confirmo esta alteração
          </label>
          <DialogFooter>
            <Button variant="outline" disabled={save.isPending} onClick={clear}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={
                !confirmed ||
                save.isPending ||
                (!!user && !erase && (password.length < 8 || password !== repeat))
              }
              onClick={() => save.mutate()}
            >
              {user ? (erase ? "Invalidar senha" : "Salvar senha") : "Bloquear acessos"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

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
  createUserFn,
  listUsersFn,
  setActiveFn,
  updateUserFn,
  createInviteFn,
  listInvitesFn,
  revokeInviteFn,
  syncStatusFn,
} from "@/lib/api/app.functions";
import { can, type AppRole } from "@/lib/user-rules";
import { formatDateTimeBR } from "@/lib/datetime";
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
  const [form, setForm] = useState<FormState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [showPwd, setShowPwd] = useState(false);
  const [confirm, setConfirm] = useState<User | null>(null);

  const save = useMutation({
    mutationFn: async (f: FormState) => {
      const base = {
        username: f.username,
        full_name: f.full_name,
        email: f.email,
        role: f.role,
        cpf: f.cpf.replace(/[^0-9]/g, ""),
      };
      if (f.id)
        return update({
          data: { ...base, id: f.id, ...(f.password ? { password: f.password } : {}) },
        });
      return create({ data: { ...base, password: f.password } });
    },
    onSuccess: (_d, f) => {
      toast.success(f.id ? "Usuário atualizado." : "Usuário criado.");
      setForm(null);
      qc.invalidateQueries({ queryKey: ["usuarios"] });
    },
    onError: (e) => setFormError(e instanceof Error ? e.message : "Erro ao salvar."),
  });
  const status = useMutation({
    mutationFn: (u: User) => toggle({ data: { id: u.id, active: !u.active } }),
    onSuccess: (u) => {
      toast.success(u.active ? "Usuário reativado." : "Usuário desativado.");
      qc.invalidateQueries({ queryKey: ["usuarios"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro."),
    onSettled: () => setConfirm(null),
  });

  function open(f: FormState) {
    setFormError(null);
    setShowPwd(false);
    setForm(f);
  }

  return (
    <div className="space-y-6">
      <PainelSincronizacao />
      <PainelConvite />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Usuários</h1>
          <p className="text-sm text-muted-foreground">
            Somente administradores ativos podem gerenciar contas.
          </p>
        </div>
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
                <div className="text-xs text-muted-foreground">
                  Atualizado em {formatDateTimeBR(u.updated_at)}
                </div>
              </div>
              <div className="flex gap-2">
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
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{form?.id ? "Editar usuário" : "Novo usuário"}</DialogTitle>
          </DialogHeader>
          {form && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                setFormError(null);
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
                  Obrigatório para concluir descartes: a pessoa digita o próprio CPF na hora.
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
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setForm(null)}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={save.isPending}>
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
  const q = useQuery({ queryKey: ["sync-colaboradores"], queryFn: () => ler({}) });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Avisos dos colaboradores</CardTitle>
        <CardDescription>
          Todo colaborador ativo recebe as tarefas e os alertas. Quem entra por convite já entra
          ligado — não precisa configurar nada.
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
                { n: q.data.resumo.com_aparelho, l: "com aparelho ligado" },
                { n: q.data.resumo.sem_papel, l: "sem papel definido" },
              ].map(({ n, l }) => (
                <div key={l} className="rounded-lg border p-3 text-center">
                  <div className="text-2xl font-bold tabular-nums">{n}</div>
                  <div className="text-xs text-muted-foreground">{l}</div>
                </div>
              ))}
            </div>

            {q.data.resumo.sem_papel > 0 && (
              <div
                role="alert"
                className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
              >
                {q.data.resumo.sem_papel} colaborador(es) ativo(s) sem papel definido — não recebem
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
                  {q.data.colaboradores
                    .filter((c) => c.active)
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
                          {c.aparelhos > 0 ? c.aparelhos + " aparelho(s)" : "nenhum ainda"}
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
function PainelConvite() {
  const qc = useQueryClient();
  const criar = useServerFn(createInviteFn);
  const listar = useServerFn(listInvitesFn);
  const revogar = useServerFn(revokeInviteFn);
  const [link, setLink] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const q = useQuery({ queryKey: ["convites"], queryFn: () => listar({}) });

  const m = useMutation({
    mutationFn: () => criar({ data: { dias: 7 } }),
    onSuccess: (r) => {
      const url = `${window.location.origin}/convite/${r.token}`;
      setLink(url);
      setErro(null);
      qc.invalidateQueries({ queryKey: ["convites"] });
      void navigator.clipboard?.writeText(url).catch(() => undefined);
    },
    onError: (e: Error) => setErro(e.message),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Link de cadastro de colaborador</CardTitle>
        <CardDescription>
          Gere um link, envie para a pessoa. Ela preenche os próprios dados, cria a senha e já entra
          no sistema como colaborador — com os avisos ligados. No fim, ela recebe um e-mail de
          confirmação com os dados de acesso, e você recebe um aviso de que ela entrou.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => m.mutate()} disabled={m.isPending}>
            <UserPlus className="mr-1.5 h-4 w-4" />
            {m.isPending ? "Gerando…" : "Gerar link de cadastro"}
          </Button>
          {link && (
            <Button
              variant="outline"
              onClick={() => navigator.clipboard?.writeText(link).catch(() => undefined)}
            >
              Copiar link
            </Button>
          )}
        </div>

        {link && (
          <div className="space-y-1 rounded-lg border bg-accent/40 p-3">
            <p className="text-xs text-muted-foreground">
              Link válido por 7 dias, uso único. Já copiado para a área de transferência:
            </p>
            <code className="block break-all text-xs">{link}</code>
          </div>
        )}

        {erro && <p className="text-sm text-destructive">{erro}</p>}

        {q.data?.length ? (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Convites emitidos
            </p>
            {q.data.slice(0, 6).map((i) => (
              <div
                key={i.token}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 text-sm"
              >
                <div className="min-w-0">
                  <code className="text-xs">{i.token.slice(0, 12)}…</code>
                  <p className="text-xs text-muted-foreground">
                    {i.usado_por
                      ? "usado por " + i.usado_por
                      : i.valido
                        ? "aguardando a pessoa"
                        : "expirado"}
                  </p>
                </div>
                {i.valido && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      revogar({ data: { token: i.token } }).then(() =>
                        qc.invalidateQueries({ queryKey: ["convites"] }),
                      )
                    }
                  >
                    Cancelar
                  </Button>
                )}
              </div>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

import { createFileRoute, redirect } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Eye, EyeOff, Loader2, Pencil, Plus, Power, PowerOff } from "lucide-react";
import { toast } from "sonner";
import { createUserFn, listUsersFn, setActiveFn, updateUserFn } from "@/lib/api/app.functions";
import { can, type AppRole } from "@/lib/user-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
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

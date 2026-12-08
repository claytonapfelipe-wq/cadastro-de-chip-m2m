import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, AlertTriangle, UserPlus } from "lucide-react";
import { inviteInfoFn, acceptInviteFn } from "@/lib/api/app.functions";
import { supabase } from "@/integrations/supabase/client";
import { Spinner } from "@/components/app/Loading";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Logo } from "@/components/app/Logo";

export const Route = createFileRoute("/convite/$token")({
  head: () => ({
    meta: [
      { title: "Entrar na equipe CarBlock" },
      { name: "description", content: "Cadastro de colaborador da CarBlock Rastreadores." },
    ],
  }),
  component: Convite,
});

export function Convite() {
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const infoFn = useServerFn(inviteInfoFn);
  const aceitarFn = useServerFn(acceptInviteFn);

  const q = useQuery({ queryKey: ["convite", token], queryFn: () => infoFn({ data: { token } }) });

  const [f, setF] = useState({
    full_name: "",
    username: "",
    email: "",
    cpf: "",
    password: "",
    confirmar: "",
  });
  const [erro, setErro] = useState<string | null>(null);
  const [pronto, setPronto] = useState(false);
  const [emailEnviado, setEmailEnviado] = useState(false);
  const [motivoEmail, setMotivoEmail] = useState<string | null>(null);

  const m = useMutation({
    mutationFn: () =>
      aceitarFn({
        data: {
          token,
          username: f.username,
          full_name: f.full_name,
          email: f.email,
          password: f.password,
          cpf: f.cpf || undefined,
        },
      }),
    onSuccess: async (r) => {
      const envio = (r as unknown as {
        email_confirmacao?: { enviado: boolean; motivo?: string };
      }).email_confirmacao;
      setEmailEnviado(envio?.enviado ?? false);
      setMotivoEmail(envio?.motivo ?? null);
      setPronto(true);
      // entra direto no sistema com a conta recém-criada
      const { error } = await supabase.auth.signInWithPassword({
        email: f.email,
        password: f.password,
      });
      if (!error) {
        setTimeout(() => navigate({ to: "/painel" }), 1200);
      } else {
        setErro("Conta criada. Entre com seu e-mail e senha na tela de login.");
      }
      void r;
    },
    onError: (e: Error) => setErro(e.message),
  });

  useEffect(() => {
    if (f.password && f.confirmar && f.password !== f.confirmar) {
      setErro("As duas senhas não são iguais.");
    } else if (erro === "As duas senhas não são iguais.") {
      setErro(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.password, f.confirmar]);

  if (q.isPending)
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Spinner label="Verificando o convite…" />
      </div>
    );

  if (q.isError || !q.data?.valido)
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <Card className="w-full max-w-md">
          <CardContent className="space-y-3 py-10 text-center">
            <AlertTriangle className="mx-auto h-10 w-10 text-amber-600" />
            <p className="font-semibold">Convite indisponível</p>
            <p className="text-sm text-muted-foreground">
              {q.isError ? (q.error as Error).message : q.data?.motivo}
            </p>
            <Button variant="outline" onClick={() => navigate({ to: "/auth" })}>
              Ir para o login
            </Button>
          </CardContent>
        </Card>
      </div>
    );

  if (pronto)
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <Card className="w-full max-w-md">
          <CardContent className="space-y-3 py-10 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-green-600" />
            <p className="font-semibold">Bem-vindo à equipe CarBlock</p>
            <p className="text-sm text-muted-foreground">
              Sua conta foi criada. Abrindo o sistema…
            </p>
            {emailEnviado ? (
              <p className="text-sm text-green-700">
                Enviamos um e-mail de confirmação para {f.email}. Confira também o spam.
              </p>
            ) : (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-left text-xs text-amber-900">
                <strong>A conta foi criada</strong>, mas o e-mail de confirmação não saiu
                {motivoEmail ? ": " + motivoEmail : "."} Guarde seu usuário e entre com a senha que
                você criou.
              </div>
            )}
            <Button onClick={() => navigate({ to: "/painel" })}>Entrar agora</Button>
          </CardContent>
        </Card>
      </div>
    );

  const senhasOk = f.password.length >= 8 && f.password === f.confirmar;
  const podeEnviar =
    f.full_name.trim().length >= 2 &&
    /^[a-z0-9._-]{3,32}$/.test(f.username.trim().toLowerCase()) &&
    f.email.includes("@") &&
    senhasOk;

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <div className="mb-3 flex items-center gap-3">
            <Logo />
            <div>
              <CardTitle className="text-base">Entrar na equipe CarBlock</CardTitle>
              <CardDescription>Preencha seus dados para criar seu acesso.</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="nome">Nome completo</Label>
            <Input
              id="nome"
              value={f.full_name}
              placeholder="Seu nome completo"
              onChange={(e) => setF({ ...f, full_name: e.target.value })}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="user">Usuário</Label>
              <Input
                id="user"
                value={f.username}
                placeholder="ex.: joao.silva"
                autoCapitalize="none"
                onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase() })}
              />
              <p className="text-xs text-muted-foreground">
                Letras minúsculas, números, ponto, hífen ou sublinhado.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="email">E-mail</Label>
              <Input
                id="email"
                type="email"
                value={f.email}
                placeholder="voce@carblock.com.br"
                onChange={(e) => setF({ ...f, email: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                É para cá que vão os avisos de tarefas.
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cpf">CPF (opcional agora)</Label>
            <Input
              id="cpf"
              inputMode="numeric"
              value={f.cpf}
              placeholder="000.000.000-00"
              onChange={(e) => setF({ ...f, cpf: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">
              Necessário para dar baixa (descarte) em chip. Pode ser preenchido depois.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="senha">Senha</Label>
              <Input
                id="senha"
                type="password"
                autoComplete="new-password"
                value={f.password}
                onChange={(e) => setF({ ...f, password: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="senha2">Repetir a senha</Label>
              <Input
                id="senha2"
                type="password"
                autoComplete="new-password"
                value={f.confirmar}
                onChange={(e) => setF({ ...f, confirmar: e.target.value })}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Mínimo de 8 caracteres.</p>

          {erro && (
            <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              {erro}
            </div>
          )}

          <Button
            className="w-full"
            onClick={() => {
              setErro(null);
              m.mutate();
            }}
            disabled={m.isPending || !podeEnviar}
          >
            <UserPlus className="mr-1.5 h-4 w-4" />
            {m.isPending ? "Criando seu acesso…" : "Criar meu acesso"}
          </Button>

          <p className="text-center text-xs text-muted-foreground">
            Este link é pessoal e vale uma vez só. Depois de criar, entre com seu e-mail e senha.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

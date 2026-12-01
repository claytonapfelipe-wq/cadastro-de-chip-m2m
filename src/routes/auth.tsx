import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { Eye, EyeOff, Loader2, LockKeyhole, UserRound, ShieldCheck } from "lucide-react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { loginFn } from "@/lib/api/app.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Logo } from "@/components/app/Logo";

export const Route = createFileRoute("/auth")({
  validateSearch: z.object({ motivo: z.string().optional() }),
  head: () => ({
    meta: [
      { title: "Entrar | CarBlock Chips M2M" },
      {
        name: "description",
        content: "Entre com seu usuário ou e-mail para acessar o sistema de chips M2M.",
      },
      { property: "og:title", content: "Entrar | CarBlock Chips M2M" },
      { property: "og:description", content: "Acesso restrito à equipe CarBlock Rastreadores." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const { motivo } = Route.useSearch();
  const navigate = useNavigate();
  const login = useServerFn(loginFn);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
  }, []);
  const [error, setError] = useState<string | null>(
    motivo === "inativo"
      ? "Sua conta não tem acesso liberado ou foi desativada. Procure um administrador."
      : null,
  );

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data.user && motivo !== "inativo") navigate({ to: "/painel" });
    });
  }, [motivo, navigate]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!hydrated || loading) return;
    setError(null);
    if (!identifier.trim() || !password) {
      setError("Informe usuário ou e-mail e senha.");
      return;
    }
    setLoading(true);
    try {
      const tokens = await login({ data: { identifier, password } });
      const { error: se } = await supabase.auth.setSession(tokens);
      if (se) throw new Error("Não foi possível iniciar a sessão.");
      setPassword("");
      navigate({ to: "/painel" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível entrar.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[3fr_2fr]">
      <aside className="relative hidden flex-col justify-between overflow-hidden login-institutional p-12 xl:p-16 lg:flex">
        <Logo inverted />
        <div className="relative z-10 max-w-md">
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-sidebar-foreground">
            Controle de chips M2M com segurança e rastreabilidade
          </h1>
          <span className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/20 px-3 py-1 text-xs text-white"><ShieldCheck className="h-4 w-4" /> Ambiente protegido</span>
          <p className="mt-4 text-sidebar-foreground/70">
            Gerencie linhas, clientes e conferências em um único ambiente, com segurança e histórico de cada operação.
          </p>
        </div>
        <p className="text-xs text-sidebar-foreground/50">Uso interno · CarBlock Rastreadores</p>
        <div className="pointer-events-none absolute -right-24 -bottom-24 h-96 w-96 rounded-full bg-sidebar-primary/20 blur-3xl" />
      </aside>
      <main className="flex items-center justify-center bg-card px-5 py-12 sm:px-10">
        <div className="w-full max-w-sm">
          <div className="mb-8">
            <Logo />
          </div>
          <div className="mb-6 flex h-11 w-11 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <LockKeyhole className="h-5 w-5" />
          </div>
          <p className="mb-2 text-xs font-semibold tracking-[0.2em] text-muted-foreground">BEM-VINDO</p>
          <h2 className="text-3xl font-bold tracking-tight">Acesse sua conta</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Use seu nome de usuário ou e-mail e sua senha.
          </p>
          <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate data-hydrated={hydrated ? "true" : "false"}>
            {error && (
              <Alert variant="destructive" role="alert">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-2">
              <Label htmlFor="identifier">Usuário ou e-mail</Label>
              <div className="relative"><UserRound aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="h-11 pl-10 bg-secondary/30"
                id="identifier"
                autoComplete="username"
                autoCapitalize="none"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                disabled={!hydrated || loading}
              /></div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Senha</Label>
              <div className="relative">
                <LockKeyhole aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="password"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={!hydrated || loading}
                  className="h-11 pl-10 pr-10 bg-secondary/30"
                />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
                  aria-label={show ? "Ocultar senha" : "Mostrar senha"}
                >
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <details className="text-sm"><summary className="cursor-pointer text-primary underline underline-offset-4">Esqueci minha senha</summary><p className="mt-2 text-muted-foreground">Solicite a redefinição da senha ao administrador responsável pelo sistema. Não compartilhe sua senha.</p></details>
            <Button type="submit" className="h-11 w-full" disabled={!hydrated || loading}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Entrar
            </Button>
          </form>
          <p className="mt-6 text-xs text-muted-foreground">
            Não há cadastro público. Contas são criadas por um administrador.
          </p>
        </div>
      </main>
    </div>
  );
}

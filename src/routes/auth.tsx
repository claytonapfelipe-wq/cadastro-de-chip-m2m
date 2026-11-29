import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { Eye, EyeOff, Loader2, LockKeyhole } from "lucide-react";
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
    <div className="grid min-h-screen lg:grid-cols-2">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-sidebar p-12 lg:flex">
        <Logo inverted />
        <div className="relative z-10 max-w-md">
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-sidebar-foreground">
            Controle de chips M2M da frota rastreada.
          </h1>
          <p className="mt-4 text-sidebar-foreground/70">
            Sistema interno da CarBlock Rastreadores. Acesso exclusivo para a equipe autorizada.
          </p>
        </div>
        <p className="text-xs text-sidebar-foreground/50">Uso interno · CarBlock Rastreadores</p>
        <div className="pointer-events-none absolute -right-24 -bottom-24 h-96 w-96 rounded-full bg-sidebar-primary/20 blur-3xl" />
      </aside>
      <main className="flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <div className="mb-6 flex h-11 w-11 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <LockKeyhole className="h-5 w-5" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight">Entrar</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Use seu nome de usuário ou e-mail e sua senha.
          </p>
          <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
            {error && (
              <Alert variant="destructive" role="alert">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-2">
              <Label htmlFor="identifier">Usuário ou e-mail</Label>
              <Input
                id="identifier"
                autoComplete="username"
                autoCapitalize="none"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Senha</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading}
                  className="pr-10"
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
            <Button type="submit" className="w-full" disabled={loading}>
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

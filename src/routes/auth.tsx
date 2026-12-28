import { recordInteraction } from "@/lib/session-idle";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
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
import { useMarca } from "@/lib/use-marca";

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
  const { marca } = useMarca();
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
    motivo === "inatividade"
      ? "Sessão encerrada após duas horas sem atividade. Entre novamente."
      : motivo === "inativo"
        ? "Sua conta não tem acesso liberado ou foi desativada. Procure um administrador."
        : null,
  );

  useEffect(() => {
    if (motivo === "inatividade") return;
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
      recordInteraction();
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
    <div className="relative min-h-screen overflow-hidden bg-[#07070f]">
      {/* Fundo: a imagem ocupa a tela toda. O painel de login fica por cima,
          translucido, entao o fundo continua aparecendo atras dele. */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-cover bg-center"
        style={{ backgroundImage: `url('${marca.fundo_login ?? "/login-fundo.jpg"}')` }}
      />
      <div aria-hidden="true" className="absolute inset-0 bg-[#07070f]/35" />

      <div className="relative z-10 flex min-h-screen flex-col lg:flex-row">
        {/* Lado da marca: texto ancorado embaixo, como o dono pediu. */}
        <aside className="flex flex-col justify-between p-8 lg:flex-1 lg:p-12 xl:p-16">
          <img
            src={marca.logo_login ?? "/carblock-logo.png"}
            alt={marca.nome_fantasia}
            width={84}
            height={84}
            className="h-[84px] w-[84px] object-contain rounded-2xl shadow-lg shadow-black/40"
          />
          <div className="mt-16 max-w-xl">
            <span className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/25 bg-black/20 px-3 py-1 text-xs text-white backdrop-blur-sm">
              <ShieldCheck className="h-4 w-4" /> Ambiente protegido
            </span>
            <h1 className="text-3xl font-extrabold leading-tight tracking-tight text-white drop-shadow-lg sm:text-4xl">
              Controle de chips M2M com segurança e rastreabilidade
            </h1>
            <p className="mt-4 max-w-md text-white/75">
              Gerencie linhas, clientes e conferências em um único ambiente, com segurança e histórico de cada operação.
            </p>
            <p className="mt-8 text-xs uppercase tracking-[0.2em] text-white/50">
              Uso interno · {marca.nome_fantasia}
            </p>
          </div>
        </aside>

        {/* Painel de login: mais estreito e translucido. */}
        <main className="flex items-center justify-center px-4 pb-10 lg:w-[30%] lg:min-w-[380px] lg:max-w-[460px] lg:px-6 lg:pb-0">
          <div className="w-full rounded-2xl border border-white/25 bg-white/70 px-6 py-8 shadow-2xl shadow-black/40 backdrop-blur-md sm:px-8">
            <div className="w-full">
          <div className="mb-6 flex items-center gap-2.5">
            <img src="/carblock-simbolo.png" alt="" width={36} height={36} className="h-9 w-9 shrink-0 object-contain" />
            <div className="leading-tight">
              <div className="text-sm font-extrabold tracking-tight">Carblock Rastreadores</div>
              <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Cadastro de Chips M2M
              </div>
            </div>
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
            <p className="mt-6 text-center text-xs text-muted-foreground">
              Não tem acesso?{" "}
              <Link
                to="/cadastro"
                className="font-semibold text-primary underline underline-offset-4"
              >
                Peça a liberação
              </Link>{" "}
              — um administrador aprova.
            </p>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

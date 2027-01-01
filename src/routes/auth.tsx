import { CodeCard, Recovery, PinField } from "@/components/app/PersonalPin";
import { acceptablePin } from "@/lib/pin";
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
  const [step, setStep] = useState<"create" | "enter" | "recover" | "password">("password");
  const [label, setLabel] = useState("");
  const [device, setDevice] = useState<{
    known: boolean;
    bootstrap: boolean;
    autoAdmin: boolean;
    agent: string;
  } | null>(null);
  const [pin, setPin] = useState("");
  const [repeat, setRepeat] = useState("");
  const [backup, setBackup] = useState<{
    code: string;
    tokens: { access_token: string; refresh_token: string };
  } | null>(null);
  function reset(username?: string) {
    setDevice(null);
    setLabel("");
    setPassword("");
    setPin("");
    setRepeat("");
    setStep("password");
    setError(null);
    setShow(false);
    if (username) {
      setIdentifier(username);
      setError("Acesso recuperado. Entre novamente para obter uma nova chave de recuperação.");
    }
  }
  useEffect(() => {
    if (step !== "enter" && step !== "create" && !backup) return;
    const timer = window.setTimeout(() => {
      setBackup(null);
      reset();
      setError("O tempo de confirmação expirou. Entre novamente.");
    }, 300000);
    return () => window.clearTimeout(timer);
  }, [step, backup]);
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
  }, []);
  const [error, setError] = useState<string | null>(
    motivo === "inatividade"
      ? "Sessão encerrada após duas horas sem atividade. Entre novamente."
      : motivo === "sessao"
        ? "Entre novamente e confirme seu PIN. Se o problema continuar, procure o administrador."
        : null,
  );

  useEffect(() => {
    if (motivo === "inatividade" || motivo === "sessao") return;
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
      if (step === "recover") return;
      if (
        step !== "password" &&
        (pin.length !== 6 || (step === "create" && (!acceptablePin(pin) || pin !== repeat)))
      ) {
        setError("Confira os seis números. Evite sequências e repetições simples.");
        return;
      }
      const result = await login({
        data: { identifier, password, ...(step === "password" ? {} : { step, pin, label }) },
      });
      if (result.step === "denied") {
        reset();
        setError(
          result.blocked
            ? "Este navegador está bloqueado para esta conta. Procure o administrador."
            : "Acesso pendente. Entre novamente com sua senha e PIN.",
        );
        return;
      }
      if (result.step !== "done") {
        setDevice({
          known: !!result.known,
          bootstrap: !!result.bootstrap,
          autoAdmin: !!result.autoAdmin,
          agent: result.agent,
        });

        setStep(result.step);
        setShow(false);
        return;
      }
      setPassword("");
      setPin("");
      setRepeat("");
      if (result.code) {
        setBackup({ code: result.code, tokens: result.tokens });
        return;
      }
      await enter(result.tokens);
    } catch (err) {
      setPin("");
      setRepeat("");
      setError(err instanceof Error ? err.message : "Não foi possível entrar.");
    } finally {
      setLoading(false);
    }
  }
  async function enter(tokens: { access_token: string; refresh_token: string }) {
    try {
      recordInteraction();
      const { error: se } = await supabase.auth.setSession(tokens);
      if (se) throw new Error("Não foi possível iniciar a sessão.");
      setBackup(null);
      navigate({ to: "/painel" });
    } catch (err) {
      setBackup(null);
      reset();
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
              Gerencie linhas, clientes e conferências em um único ambiente, com segurança e
              histórico de cada operação.
            </p>
            <p className="mt-8 text-xs uppercase tracking-[0.2em] text-white/50">
              Uso interno · {marca.nome_fantasia}
            </p>
          </div>
        </aside>

        <main className="flex items-center justify-center px-4 pb-10 lg:w-[clamp(480px,37vw,556px)] lg:shrink-0 lg:py-5 lg:px-6">
          <div className="w-full max-w-[508px] rounded-2xl border border-white/25 bg-white/95 px-5 py-7 sm:py-8 shadow-2xl shadow-black/40 backdrop-blur-md sm:px-9">
            <div className="w-full">
              <div className="mb-6 flex items-center gap-2.5">
                <img
                  src="/carblock-simbolo.png"
                  alt=""
                  width={36}
                  height={36}
                  className="h-11 w-11 shrink-0 object-contain"
                />
                <div className="leading-tight">
                  <div className="text-base font-extrabold tracking-tight">
                    Carblock Rastreadores
                  </div>
                  <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Cadastro de Chips M2M
                  </div>
                </div>
              </div>
              <div className="mb-6 flex h-11 w-11 items-center justify-center rounded-full bg-accent text-accent-foreground">
                <LockKeyhole className="h-5 w-5" />
              </div>
              <p className="mb-2 text-xs font-semibold tracking-[0.2em] text-muted-foreground">
                BEM-VINDO
              </p>
              <h2 className="text-3xl sm:text-[2rem] font-bold tracking-tight">
                {backup
                  ? "Proteja sua conta"
                  : step === "recover"
                    ? "Recuperar acesso"
                    : step === "create"
                      ? "Crie seu PIN"
                      : step === "enter"
                        ? "Confirme seu PIN"
                        : "Acesse sua conta"}
              </h2>
              <p className="mt-1 text-base text-slate-600">
                {step === "password"
                  ? "Use seu nome de usuário ou e-mail e sua senha."
                  : backup || step === "recover"
                    ? null
                    : step === "create"
                      ? "Escolha seis números pessoais. Evite sequências e repetições simples."
                      : "Digite os seis números do seu PIN. Cinco erros bloqueiam o acesso por 15 minutos."}
              </p>
              {backup ? (
                <div className="mt-5 space-y-4">
                  <CodeCard code={backup.code} />
                  <Button
                    disabled={loading}
                    onClick={() => {
                      setLoading(true);
                      void enter(backup.tokens);
                    }}
                  >
                    Guardei minha chave e quero entrar
                  </Button>
                </div>
              ) : step === "recover" ? (
                <Recovery back={reset} />
              ) : (
                <form
                  key={step}
                  id={step === "password" ? "account-login" : "pin-verification"}
                  autoComplete={step === "password" ? "on" : "off"}
                  onSubmit={onSubmit}
                  className="mt-6 space-y-4"
                  noValidate
                  data-hydrated={hydrated ? "true" : "false"}
                >
                  {error && (
                    <Alert variant="destructive" role="alert">
                      <AlertDescription>{error}</AlertDescription>
                    </Alert>
                  )}
                  {step === "password" ? (
                    <>
                      <div className="space-y-2">
                        <Label className="text-base" htmlFor="identifier">
                          Usuário ou e-mail
                        </Label>
                        <div className="relative">
                          <UserRound
                            aria-hidden="true"
                            className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                          />
                          <Input
                            className="h-12 md:text-base pl-10 bg-secondary/30"
                            id="identifier"
                            name="username"
                            autoComplete="username"
                            autoCapitalize="none"
                            value={identifier}
                            onChange={(e) => setIdentifier(e.target.value)}
                            disabled={!hydrated || loading}
                          />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label className="text-base" htmlFor="password">
                          Senha
                        </Label>
                        <div className="relative">
                          <LockKeyhole
                            aria-hidden="true"
                            className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                          />
                          <Input
                            id="password"
                            name="password"
                            type={show ? "text" : "password"}
                            autoComplete="current-password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            disabled={!hydrated || loading}
                            className="h-12 md:text-base pl-10 pr-10 bg-secondary/30"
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
                    </>
                  ) : (
                    <>
                      {device?.agent && (
                        <div className="rounded-xl border bg-background/80 p-3 text-sm">
                          <strong>
                            {device.known ? "Navegador cadastrado" : "Novo navegador"}
                          </strong>
                          <p>{device.agent}</p>
                          {!device.known && (
                            <>
                              <p className="my-2">
                                {device.bootstrap
                                  ? "Este será seu primeiro navegador administrativo. Use um perfil privado e guarde sua chave de recuperação."
                                  : device.autoAdmin
                                    ? "Confirme seu PIN de administrador para entrar e registrar este navegador."
                                    : "Ao confirmar seu PIN, você entra e registra este navegador na sua conta."}
                              </p>
                              <Label htmlFor="device-label">Nome do dispositivo (opcional)</Label>
                              <Input
                                id="device-label"
                                value={label}
                                onChange={(e) => setLabel(e.target.value)}
                                maxLength={64}
                                placeholder="Ex. Notebook do escritório"
                                autoComplete="off"
                              />
                            </>
                          )}
                        </div>
                      )}
                      <PinField
                        label={step === "create" ? "Novo PIN" : "PIN pessoal"}
                        value={pin}
                        set={setPin}
                      />
                      {step === "create" && (
                        <PinField label="Repita o PIN" value={repeat} set={setRepeat} />
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        disabled={loading}
                        onClick={() => reset()}
                      >
                        Voltar ao login
                      </Button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={loading}
                    className="text-base text-primary underline"
                    onClick={() => {
                      reset();
                      setStep("recover");
                    }}
                  >
                    Esqueci meu PIN ou minha senha
                  </button>
                  <Button
                    type="submit"
                    className="h-12 w-full text-base font-semibold"
                    disabled={!hydrated || loading}
                  >
                    {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {step === "password"
                      ? "Entrar"
                      : step === "create"
                        ? "Salvar PIN e continuar"
                        : "Confirmar acesso"}
                  </Button>
                </form>
              )}
              <p className="mt-6 text-center text-sm text-slate-600">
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

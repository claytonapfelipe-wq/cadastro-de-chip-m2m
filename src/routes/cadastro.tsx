import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ArrowLeft, Clock, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { registerSignupFn, signupSchema } from "@/lib/api/app.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";

export const Route = createFileRoute("/cadastro")({
  head: () => ({
    meta: [
      { title: "Pedir acesso | CarBlock Chips M2M" },
      {
        name: "description",
        content: "Peça seu acesso ao sistema de chips M2M da CarBlock Rastreadores.",
      },
    ],
  }),
  component: CadastroPage,
});

function CadastroPage() {
  const enviar = useServerFn(registerSignupFn);
  const [f, setF] = useState({
    full_name: "",
    username: "",
    email: "",
    password: "",
    password2: "",
    cpf: "",
  });
  const [show, setShow] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [feito, setFeito] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    if (f.password !== f.password2) {
      setErro("As duas senhas não são iguais.");
      return;
    }
    setEnviando(true);
    try {
      const parsed = signupSchema.parse({
        username: f.username,
        full_name: f.full_name,
        email: f.email,
        password: f.password,
        cpf: f.cpf || undefined,
      });
      await enviar({ data: parsed });
      setFeito(true);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não foi possível enviar o cadastro.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#07070f]">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-cover bg-center"
        style={{ backgroundImage: "url('/login-fundo.jpg')" }}
      />
      <div aria-hidden="true" className="absolute inset-0 bg-[#07070f]/45" />

      <div className="relative z-10 flex min-h-screen items-center justify-center px-4 py-10">
        <div className="w-full max-w-lg rounded-2xl border border-white/25 bg-white/85 p-6 shadow-2xl shadow-black/40 backdrop-blur-md sm:p-8">
          <img
            src="/carblock-simbolo.png"
            alt="CarBlock"
            width={44}
            height={44}
            className="mb-4 h-11 w-11 rounded-xl"
          />

          {feito ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <Clock className="h-5 w-5 text-primary" />
                <h1 className="text-xl font-bold">Cadastro enviado</h1>
              </div>
              <p className="text-sm text-muted-foreground">
                Seu pedido de acesso foi registrado e está <strong>aguardando a aprovação</strong>{" "}
                de um administrador da CarBlock. Você recebe um e-mail assim que for liberado.
              </p>
              <Alert>
                <AlertDescription>
                  Enquanto não for aprovado, não é possível entrar no sistema.
                </AlertDescription>
              </Alert>
              <Button asChild variant="outline" className="w-full">
                <Link to="/auth">
                  <ArrowLeft className="mr-1.5 h-4 w-4" /> Voltar para o login
                </Link>
              </Button>
            </div>
          ) : (
            <>
              <h1 className="text-xl font-bold tracking-tight">Pedir acesso ao sistema</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Preencha seus dados. O administrador da CarBlock analisa e libera o acesso.
              </p>

              <form className="mt-5 space-y-3" onSubmit={onSubmit}>
                {erro && (
                  <Alert variant="destructive">
                    <AlertDescription>{erro}</AlertDescription>
                  </Alert>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="c-nome">Nome completo</Label>
                  <Input
                    id="c-nome"
                    value={f.full_name}
                    onChange={(e) => setF({ ...f, full_name: e.target.value })}
                    required
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="c-user">Usuário</Label>
                    <Input
                      id="c-user"
                      autoCapitalize="none"
                      placeholder="ex.: joao.silva"
                      value={f.username}
                      onChange={(e) => setF({ ...f, username: e.target.value })}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="c-cpf">CPF (opcional)</Label>
                    <Input
                      id="c-cpf"
                      inputMode="numeric"
                      maxLength={14}
                      placeholder="000.000.000-00"
                      value={f.cpf}
                      onChange={(e) => setF({ ...f, cpf: e.target.value })}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="c-mail">E-mail</Label>
                  <Input
                    id="c-mail"
                    type="email"
                    autoCapitalize="none"
                    value={f.email}
                    onChange={(e) => setF({ ...f, email: e.target.value })}
                    required
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="c-senha">Senha</Label>
                    <div className="relative">
                      <Input
                        id="c-senha"
                        type={show ? "text" : "password"}
                        value={f.password}
                        onChange={(e) => setF({ ...f, password: e.target.value })}
                        minLength={8}
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShow((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground"
                        aria-label={show ? "Esconder senha" : "Mostrar senha"}
                      >
                        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="c-senha2">Repetir a senha</Label>
                    <Input
                      id="c-senha2"
                      type={show ? "text" : "password"}
                      value={f.password2}
                      onChange={(e) => setF({ ...f, password2: e.target.value })}
                      minLength={8}
                      required
                    />
                  </div>
                </div>

                <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Mínimo de 8 caracteres. O acesso só é liberado depois da aprovação.
                </p>

                <Button type="submit" className="w-full" disabled={enviando}>
                  {enviando ? "Enviando…" : "Enviar cadastro"}
                </Button>

                <Button asChild variant="ghost" className="w-full">
                  <Link to="/auth">
                    <ArrowLeft className="mr-1.5 h-4 w-4" /> Já tenho acesso
                  </Link>
                </Button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

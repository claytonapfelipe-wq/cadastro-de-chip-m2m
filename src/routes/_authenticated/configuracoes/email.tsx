import { saveFeedback } from "@/lib/save-feedback";
import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Mail, CheckCircle2, AlertTriangle, Send, Save } from "lucide-react";
import {
  smtpConfigFn,
  saveSmtpConfigFn,
  testSmtpFn,
  smtpTestResultFn,
} from "@/lib/api/settings.functions";
import { Spinner } from "@/components/app/Loading";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/configuracoes/email")({
  head: () => ({
    meta: [
      { title: "E-mail | CarBlock" },
      { name: "description", content: "Configuração do envio de e-mail da CarBlock." },
    ],
  }),
  component: PaginaEmail,
});

type Form = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  from: string;
  from_name: string;
  active: boolean;
};

const VAZIO: Form = {
  host: "smtp.hostinger.com",
  port: 465,
  secure: true,
  user: "",
  from: "",
  from_name: "",
  active: false,
};

export function PaginaEmail() {
  const lerConfig = useServerFn(smtpConfigFn);
  const salvar = useServerFn(saveSmtpConfigFn);
  const testar = useServerFn(testSmtpFn);
  const resultado = useServerFn(smtpTestResultFn);

  const q = useQuery({ queryKey: ["smtp-config"], queryFn: () => lerConfig({}) });

  const [form, setForm] = useState<Form>(VAZIO);
  const [senha, setSenha] = useState("");
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [destino, setDestino] = useState("");
  const [resultadoTeste, setResultadoTeste] = useState<string | null>(null);

  // preenche o formulário quando a configuração chega
  useEffect(() => {
    if (!q.data) return;
    setForm({
      host: q.data.host || "smtp.hostinger.com",
      port: q.data.port || 465,
      secure: q.data.secure ?? true,
      user: q.data.user || "",
      from: q.data.from || "",
      from_name: q.data.from_name || "",
      active: q.data.active ?? false,
    });
    setDestino((d) => d || q.data.user || "");
  }, [q.data]);

  const mSalvar = useMutation({
    mutationFn: () => salvar({ data: { ...form, password: senha } }),
    onSuccess: (r) => {
      r.avisos.length ? saveFeedback.warning("Configuração salva com pendências. Confira os avisos.") : saveFeedback.success("Configuração de e-mail salva.");
      setSenha("");
      q.refetch();
      if (r.avisos.length) {
        setMsg({ tipo: "erro", texto: "Salvo, mas ainda falta: " + r.avisos.join(" ") });
      } else {
        setMsg({ tipo: "ok", texto: "Configuração salva. Senha guardada no cofre." });
      }
    },
    onError: (e: Error) => {
      saveFeedback.error(e);
      setMsg({ tipo: "erro", texto: e.message });
    },
  });

  const mTestar = useMutation({
    mutationFn: () => testar({ data: { to: destino } }),
    onSuccess: async (r) => {
      setResultadoTeste("Enviando…");
      // a ponte responde em alguns segundos: consulta o resultado
      for (let i = 0; i < 12; i++) {
        await new Promise((res) => setTimeout(res, 1500));
        const st = await resultado({ data: { request: r.pedido } });
        if (st.estado !== "aguardando") {
          if (st.estado === "enviado") {
            setResultadoTeste(`E-mail enviado para ${r.destino}. Confira a caixa de entrada e o spam.`);
          } else {
            setResultadoTeste(`Não saiu. Resposta do servidor: ${st.resposta ?? st.codigo}`);
          }
          return;
        }
      }
      setResultadoTeste("O servidor demorou para responder. Confira se o e-mail chegou.");
    },
    onError: (e: Error) => setResultadoTeste(e.message),
  });

  if (q.isPending) return <Spinner label="Carregando configuração de e-mail…" />;
  if (q.isError)
    return (
      <p role="alert" className="text-sm text-destructive">
        {(q.error as Error).message}
      </p>
    );

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
          Configurações
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">E-mail</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Configurações exclusivas de CARBLOCK RASTREADORES.
        </p>
      </div>

      {msg && (
        <div
          role={msg.tipo === "erro" ? "alert" : "status"}
          className={
            "rounded-lg border p-3 text-sm " +
            (msg.tipo === "erro"
              ? "border-destructive/40 bg-destructive/10 text-destructive"
              : "border-green-300 bg-green-50 text-green-800")
          }
        >
          {msg.texto}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Configuração</CardTitle>
          <CardDescription>
            Servidor de saída, remetente e credencial. A senha fica cifrada no cofre do banco.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="host">Servidor SMTP</Label>
              <Input
                id="host"
                value={form.host}
                placeholder="smtp.hostinger.com"
                onChange={(e) => setForm({ ...form, host: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="porta">Porta</Label>
              <Input
                id="porta"
                inputMode="numeric"
                value={String(form.port)}
                onChange={(e) =>
                  setForm({ ...form, port: Number(e.target.value.replace(/\D/g, "")) || 0 })
                }
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Segurança</Label>
              <Select
                value={form.secure ? "ssl" : "nenhuma"}
                onValueChange={(v) => setForm({ ...form, secure: v === "ssl" })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ssl">SSL / TLS</SelectItem>
                  <SelectItem value="nenhuma">Nenhuma</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="usuario">Usuário SMTP</Label>
              <Input
                id="usuario"
                type="email"
                value={form.user}
                placeholder="financeiro@carblock.com.br"
                onChange={(e) => setForm({ ...form, user: e.target.value })}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="remetente">E-mail do remetente</Label>
              <Input
                id="remetente"
                type="email"
                value={form.from}
                placeholder="financeiro@carblock.com.br"
                onChange={(e) => setForm({ ...form, from: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nome">Nome do remetente</Label>
              <Input
                id="nome"
                value={form.from_name}
                placeholder="CarBlock Rastreadores - Financeiro"
                onChange={(e) => setForm({ ...form, from_name: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="senha">Senha SMTP</Label>
            <Input
              id="senha"
              type="password"
              autoComplete="new-password"
              value={senha}
              placeholder={q.data.senha_guardada ? "••••••••" : "informe a senha da caixa"}
              onChange={(e) => setSenha(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {q.data.senha_guardada
                ? "Credencial salva. Deixe em branco para manter a atual. Armazenamento criptografado; não será exibida novamente."
                : "Armazenamento criptografado; não será exibida novamente."}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
            <div>
              <div className="flex items-center gap-2">
                <Label htmlFor="ativar">Ativar canal</Label>
                {form.active ? (
                  <Badge className="bg-green-600">Ligado</Badge>
                ) : (
                  <Badge variant="secondary">Desligado</Badge>
                )}
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Desligado, o sistema não envia nenhum e-mail — nem o resumo diário.
              </p>
            </div>
            <Switch
              id="ativar"
              checked={form.active}
              onCheckedChange={(v) => setForm({ ...form, active: v })}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {q.data.senha_guardada ? (
                <span className="flex items-center gap-1 text-green-700">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Credencial salva
                </span>
              ) : (
                <span className="flex items-center gap-1 text-amber-700">
                  <AlertTriangle className="h-3.5 w-3.5" /> Sem credencial
                </span>
              )}
              <span>·</span>
              <span>
                Ponte de envio: {q.data.ponte_ligada ? "ligada" : "não ligada"}
              </span>
            </div>
            <Button onClick={() => mSalvar.mutate()} disabled={mSalvar.isPending}>
              <Save className="mr-1.5 h-4 w-4" />
              {mSalvar.isPending ? "Salvando…" : "Salvar configurações"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Testar canal</CardTitle>
          <CardDescription>
            Envia uma mensagem real só para o endereço informado.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="destino">E-mail de destino</Label>
            <Input
              id="destino"
              type="email"
              value={destino}
              placeholder="seu@email.com"
              onChange={(e) => setDestino(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Salve a configuração antes de testar. Este botão envia uma mensagem real apenas ao
              destino informado; não dispara mensagens aos clientes.
            </p>
          </div>

          {resultadoTeste && (
            <div
              role="status"
              className={
                "rounded-lg border p-3 text-sm " +
                (resultadoTeste.includes("enviado")
                  ? "border-green-300 bg-green-50 text-green-800"
                  : "bg-accent/40")
              }
            >
              {resultadoTeste}
            </div>
          )}

          <div className="flex justify-end">
            <Button
              variant="outline"
              onClick={() => mTestar.mutate()}
              disabled={mTestar.isPending || !destino.includes("@")}
            >
              <Send className="mr-1.5 h-4 w-4" />
              {mTestar.isPending ? "Enviando…" : "Enviar teste"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex items-start gap-3 p-4">
          <Mail className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <div className="text-xs text-muted-foreground">
            <p>
              <strong className="text-foreground">Por que existe uma ponte:</strong> o servidor do
              site não abre conexão SMTP. Quem fala com o servidor de e-mail é uma função do
              Supabase, chamada pelo banco. Você configura tudo aqui; a ponte só transporta.
            </p>
            <p className="mt-1">
              Se a Hostinger tiver verificação em duas etapas, a senha normal não funciona: crie uma
              “senha de aplicativo” no hPanel e cole aqui.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

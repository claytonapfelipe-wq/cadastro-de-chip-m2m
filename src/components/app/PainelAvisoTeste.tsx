import { notificationTTL } from "@/lib/notification-hours";
import { plural } from "@/lib/utils";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Send, Smartphone, Monitor, Mail, Users, User, BellRing, Check } from "lucide-react";
import { toast } from "sonner";
import {
  sendAdminNoticeFn,
  noticeTargetsFn,
  listAdminNoticesFn,
  pushSetupFn,
} from "@/lib/api/settings.functions";
import { formatDateTimeBR } from "@/lib/datetime";
import { tocarAviso, liberarSom } from "@/lib/realtime";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/app/Loading";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const CANAIS = [
  {
    id: "push" as const,
    label: "Celular",
    desc: "Notificação no aparelho, mesmo com o sistema fechado",
    Icon: Smartphone,
  },
  {
    id: "web" as const,
    label: "Sistema (web)",
    desc: "Aviso no sino do topo, para quem estiver no sistema",
    Icon: Monitor,
  },
  {
    id: "email" as const,
    label: "E-mail",
    desc: "Mensagem na caixa de e-mail da pessoa",
    Icon: Mail,
  },
];

/**
 * Aviso de teste do administrador.
 *
 * Pedido do dono: um botão, só para o administrador, para provar que o aviso
 * chega. Ele escolhe quem recebe (uma pessoa ou todos) e por onde (celular,
 * sistema, e-mail), escreve o texto e dispara na hora.
 */
export function PainelAvisoTeste() {
  const enviar = useServerFn(sendAdminNoticeFn);
  const alvosFn = useServerFn(noticeTargetsFn);
  const historicoFn = useServerFn(listAdminNoticesFn);
  const setupFn = useServerFn(pushSetupFn);
  const qc = useQueryClient();

  const [escopo, setEscopo] = useState<"todos" | "um">("todos");
  const [alvo, setAlvo] = useState("");
  const [titulo, setTitulo] = useState("Teste de notificação da CarBlock");
  const [texto, setTexto] = useState(
    "Se você está vendo este aviso, as notificações estão funcionando neste aparelho.",
  );
  const [canais, setCanais] = useState<("push" | "web" | "email")[]>(["push", "web"]);
  const [resultado, setResultado] = useState<string | null>(null);

  const alvos = useQuery({ queryKey: ["aviso-alvos"], queryFn: () => alvosFn({}) });
  const historico = useQuery({ queryKey: ["aviso-historico"], queryFn: () => historicoFn({}) });
  const setup = useQuery({ queryKey: ["push-setup"], queryFn: () => setupFn({}) });

  const quantosAparelhos =
    escopo === "todos"
      ? (alvos.data ?? []).reduce((s, a) => s + (a.aparelhos || 0), 0)
      : ((alvos.data ?? []).find((a) => a.id === alvo)?.aparelhos ?? 0);

  const m = useMutation({
    mutationFn: () =>
      enviar({
        data: {
          scope: escopo,
          target: escopo === "um" ? alvo : undefined,
          channels: canais,
          title: titulo,
          body: texto,
        },
      }),
    onSuccess: (r) => {
      const partes = [`Aviso registrado para ${plural(r.recebedores, "pessoa")}.`];
      if (r.push) {
        partes.push(
          `Celular: ${r.push.enviados} de ${r.push.enviados + (r.push.falhas?.quantidade ?? 0)} aparelhos receberam.`,
        );
        if (r.push.removidos) {
          partes.push(`${plural(r.push.removidos, "aparelho antigo", "aparelhos antigos")} ${r.push.removidos === 1 ? "foi descartado" : "foram descartados"}.`);
        }
      }
      if (r.aviso_push) partes.push(r.aviso_push);
      if (r.sem_aparelho) {
        partes.push(
          `${plural(r.sem_aparelho, "pessoa escolhida", "pessoas escolhidas")} ainda não autorizou o celular — vai só no sistema.`,
        );
      }
      setResultado(partes.join(" "));
      qc.invalidateQueries({ queryKey: ["aviso-historico"] });
      qc.invalidateQueries({ queryKey: ["avisos-admin"] });
      qc.invalidateQueries({ queryKey: ["alerts-feed"] });

      if (!notificationTTL()) return;
      // O administrador também é um dos que recebem: ele vê e ouve na hora,
      // do mesmo jeito que o colaborador. Assim dá para provar o caminho.
      if (canais.includes("web") || canais.includes("push")) {
        liberarSom();
        tocarAviso();
        toast(titulo, {
          description: texto,
          duration: 8000,
          action: { label: "Ver", onClick: () => window.location.assign("/painel") },
        });
      } else {
        toast.success("Aviso enviado.");
      }
    },
    onError: (e: Error) => setResultado(e.message),
  });

  function alternarCanal(c: "push" | "web" | "email") {
    setCanais((atual) =>
      atual.includes(c) ? atual.filter((x) => x !== c) : [...atual, c],
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <BellRing className="h-4 w-4" /> Aviso de teste
        </CardTitle>
        <CardDescription>
          Só o administrador vê. Serve para provar que o aviso chega: escolha quem recebe e por
          onde e envie. Fora do expediente, o aviso fica guardado para a próxima abertura.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* para quem */}
        <div className="space-y-2">
          <Label>Quem vai receber</Label>
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setEscopo("todos")}
              className={
                "rounded-lg border p-3 text-left text-sm transition " +
                (escopo === "todos" ? "border-primary bg-accent" : "hover:bg-secondary/40")
              }
            >
              <span className="flex items-center gap-2 font-semibold">
                <Users className="h-4 w-4" /> Todos os colaboradores
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {plural(alvos.data?.length ?? 0, "pessoa ativa", "pessoas ativas")} ·{" "}
                {plural(quantosAparelhos, "celular autorizado", "celulares autorizados")}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setEscopo("um")}
              className={
                "rounded-lg border p-3 text-left text-sm transition " +
                (escopo === "um" ? "border-primary bg-accent" : "hover:bg-secondary/40")
              }
            >
              <span className="flex items-center gap-2 font-semibold">
                <User className="h-4 w-4" /> Uma pessoa
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Escolha abaixo quem deve receber
              </span>
            </button>
          </div>

          {escopo === "um" && (
            <Select value={alvo} onValueChange={setAlvo}>
              <SelectTrigger>
                <SelectValue placeholder="Escolha a pessoa" />
              </SelectTrigger>
              <SelectContent>
                {(alvos.data ?? []).map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.nome} — {a.aparelhos > 0 ? `${a.aparelhos} celular(es)` : "sem celular"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        {/* por onde */}
        <div className="space-y-2">
          <Label>Por onde o aviso sai</Label>
          <div className="grid gap-2 sm:grid-cols-3">
            {CANAIS.map(({ id, label, desc, Icon }) => {
              const marcado = canais.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => alternarCanal(id)}
                  className={
                    "rounded-lg border p-3 text-left text-sm transition " +
                    (marcado ? "border-primary bg-accent" : "hover:bg-secondary/40")
                  }
                >
                  <span className="flex items-center justify-between gap-1 font-semibold">
                    <span className="flex items-center gap-1.5">
                      <Icon className="h-4 w-4" /> {label}
                    </span>
                    {marcado && <Check className="h-4 w-4 text-primary" />}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{desc}</span>
                </button>
              );
            })}
          </div>
          {canais.includes("push") && setup.data && !setup.data.envio_pronto && (
            <p className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
              O envio para celular ainda não está instalado no servidor: falta a conta de serviço do
              Firebase. O aviso sai no sistema e por e-mail normalmente.
            </p>
          )}
        </div>

        {/* texto */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="aviso-titulo">Título</Label>
            <Input
              id="aviso-titulo"
              value={titulo}
              maxLength={80}
              onChange={(e) => setTitulo(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="aviso-texto">Mensagem</Label>
            <Input
              id="aviso-texto"
              value={texto}
              maxLength={300}
              onChange={(e) => setTexto(e.target.value)}
            />
          </div>
        </div>

        {resultado && (
          <div role="status" className="rounded-lg border border-primary/30 bg-accent p-3 text-sm">
            {resultado}
          </div>
        )}

        <Button
          onClick={() => m.mutate()}
          disabled={
            m.isPending ||
            canais.length === 0 ||
            titulo.trim().length < 3 ||
            texto.trim().length < 3 ||
            (escopo === "um" && !alvo)
          }
        >
          <Send className="mr-1.5 h-4 w-4" />
          {m.isPending ? "Enviando…" : "Enviar aviso"}
        </Button>

        {/* histórico */}
        <div className="space-y-2 border-t pt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Últimos avisos
          </p>
          {historico.isPending ? (
            <Spinner label="Carregando…" />
          ) : !(historico.data ?? []).length ? (
            <p className="text-sm text-muted-foreground">Nenhum aviso enviado ainda.</p>
          ) : (
            <div className="space-y-1">
              {(historico.data ?? []).slice(0, 8).map((n) => (
                <div
                  key={n.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{n.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {n.scope === "todos" ? "Todos" : n.destino_nome} ·{" "}
                      {n.channels
                        .map((c) => (c === "push" ? "celular" : c === "web" ? "sistema" : "e-mail"))
                        .join(", ")}{" "}
                      · {n.lidos} de {n.recebedores} viram
                    </p>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {formatDateTimeBR(n.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

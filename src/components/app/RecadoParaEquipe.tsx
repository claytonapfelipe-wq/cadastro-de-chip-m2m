import { notificationTTL } from "@/lib/notification-hours";
import { plural } from "@/lib/utils";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Megaphone, Send, Smartphone, Monitor, Mail, Check, Users } from "lucide-react";
import { toast } from "sonner";
import { sendAdminNoticeFn, noticeTargetsFn } from "@/lib/api/settings.functions";
import { tocarAviso, liberarSom } from "@/lib/realtime";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const CANAIS = [
  {
    id: "web" as const,
    label: "Sistema (web)",
    desc: "Aviso no sino durante o expediente",
    Icon: Monitor,
  },
  {
    id: "push" as const,
    label: "Celular",
    desc: "Notificação no aparelho, mesmo com o sistema fechado",
    Icon: Smartphone,
  },
  {
    id: "email" as const,
    label: "E-mail",
    desc: "Mensagem na caixa de e-mail da pessoa",
    Icon: Mail,
  },
];

/**
 * Recado do administrador para a equipe.
 *
 * Pedido do dono: em vez de só "enviar teste", poder escrever uma mensagem e
 * mandar para todos os colaboradores de uma vez, chegando no sistema (sino),
 * no celular e no e-mail.
 *
 * Vai para TODOS os colaboradores ativos — é recado de equipe, não escolha
 * de pessoa. O histórico do que foi enviado fica logo abaixo.
 */
export function RecadoParaEquipe() {
  const enviar = useServerFn(sendAdminNoticeFn);
  const alvosFn = useServerFn(noticeTargetsFn);
  const qc = useQueryClient();

  const [titulo, setTitulo] = useState("");
  const [texto, setTexto] = useState("");
  const [canais, setCanais] = useState<("push" | "web" | "email")[]>([
    "web",
    "push",
    "email",
  ]);
  const [resultado, setResultado] = useState<string | null>(null);

  const alvos = useQuery({ queryKey: ["aviso-alvos"], queryFn: () => alvosFn({}) });
  const pessoas = alvos.data?.length ?? 0;
  const celulares = (alvos.data ?? []).reduce((s, a) => s + (a.aparelhos || 0), 0);

  const m = useMutation({
    mutationFn: () =>
      enviar({
        data: {
          scope: "todos",
          target: undefined,
          channels: canais,
          title: titulo,
          body: texto,
        },
      }),
    onSuccess: (r) => {
      const partes = [`Mensagem registrada para ${plural(r.recebedores, "pessoa")}.`];
      if (r.push) {
        partes.push(
          `Celular: ${plural(r.push.enviados, "aparelho")} receberam${r.push.falhas ? `, ${r.push.falhas.quantidade} falharam` : ""}.`,
        );
      }
      if (r.aviso_push) partes.push(r.aviso_push);
      if (r.sem_aparelho) {
        partes.push(`${plural(r.sem_aparelho, "pessoa")} ainda não autorizou o celular.`);
      }
      if (canais.includes("email")) partes.push("E-mail: entrou na fila de envio.");
      setResultado(partes.join(" "));

      qc.invalidateQueries({ queryKey: ["aviso-historico"] });
      qc.invalidateQueries({ queryKey: ["avisos-admin"] });
      qc.invalidateQueries({ queryKey: ["alerts-feed"] });

      setTitulo("");
      setTexto("");
      if (!notificationTTL()) return;
      liberarSom();
      tocarAviso();
      toast(titulo, {
        description: texto,
        duration: 9000,
        action: { label: "Ver", onClick: () => window.location.assign("/painel") },
      });
    },
    onError: (e: Error) => setResultado(e.message),
  });

  function alternar(c: "push" | "web" | "email") {
    setCanais((atual) => (atual.includes(c) ? atual.filter((x) => x !== c) : [...atual, c]));
  }

  const podeEnviar =
    !m.isPending && canais.length > 0 && titulo.trim().length >= 3 && texto.trim().length >= 3;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Megaphone className="h-4 w-4" /> Mandar mensagem para a equipe
        </CardTitle>
        <CardDescription>
          Escreva o recado e envie para todos os colaboradores de uma vez: chega no sistema (sino),
          no celular e por e-mail. Só o administrador vê esta caixa.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Users className="h-3.5 w-3.5" />
          {plural(pessoas, "pessoa ativa", "pessoas ativas")} vão receber ·{" "}
          {plural(celulares, "celular autorizado", "celulares autorizados")}
        </p>

        <div className="space-y-1.5">
          <Label htmlFor="recado-titulo">Assunto</Label>
          <Input
            id="recado-titulo"
            placeholder="Ex.: Inventário de chips na sexta"
            value={titulo}
            maxLength={80}
            onChange={(e) => setTitulo(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="recado-texto">Mensagem</Label>
          <textarea
            id="recado-texto"
            placeholder="Escreva aqui o que a equipe precisa saber."
            value={texto}
            maxLength={300}
            rows={3}
            onChange={(e) => setTexto(e.target.value)}
            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
          />
          <p className="text-right text-[11px] text-muted-foreground">{texto.length}/300</p>
        </div>

        <div className="space-y-2">
          <Label>Por onde a mensagem sai</Label>
          <div className="grid gap-2 sm:grid-cols-3">
            {CANAIS.map(({ id, label, desc, Icon }) => {
              const marcado = canais.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => alternar(id)}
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
        </div>

        {resultado && (
          <div role="status" className="rounded-lg border border-primary/30 bg-accent p-3 text-sm">
            {resultado}
          </div>
        )}

        <Button onClick={() => m.mutate()} disabled={!podeEnviar}>
          <Send className="mr-1.5 h-4 w-4" />
          {m.isPending ? "Enviando…" : "Enviar para todos"}
        </Button>
      </CardContent>
    </Card>
  );
}

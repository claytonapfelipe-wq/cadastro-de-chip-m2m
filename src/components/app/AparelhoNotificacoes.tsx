import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { testPushFn } from "@/lib/api/settings.functions";
import {
  ativarNotificacoes,
  desativarNotificacoes,
  estadoAtual,
  diagnostico,
  carregarConfigSeFaltar,
  type EstadoNotificacao,
} from "@/lib/notifications";

/**
 * "Este aparelho": liga e desliga as notificações no aparelho em que a pessoa
 * está. Vive no sino de avisos, que é o que TODO usuário vê — inclusive o
 * colaborador, que não abre Configurações.
 */
export function CartaoAparelho({ compacto = false }: { compacto?: boolean }) {
  const [estado, setEstado] = useState<EstadoNotificacao | "carregando">("carregando");
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [teste, setTeste] = useState<string | null>(null);
  const qc = useQueryClient();
  const testarFn = useServerFn(testPushFn);

  useEffect(() => {
    void estadoAtual().then(setEstado);
  }, []);

  async function ativar() {
    setErro(null);
    setOcupado(true);
    try {
      await ativarNotificacoes();
      setEstado("ligado");
      qc.invalidateQueries({ queryKey: ["dispositivos"] });
      // Prova na hora: dispara um aviso de teste para os aparelhos autorizados da conta.
      setTeste("Enviando um aviso de teste para os aparelhos autorizados da conta…");
      try {
        const r = await testarFn({});
        setTeste(
          r.enviados > 0
            ? "Ativado. O aviso de teste foi enviado — ele deve aparecer em alguns segundos. Se não aparecer, confira se o navegador não está com as notificações silenciadas."
            : "Ativado, mas o Firebase não confirmou a entrega do teste. Tente o botão “Enviar teste” logo abaixo.",
        );
      } catch (e) {
        setTeste(
          "Ativado neste aparelho. O teste não pôde ser enviado agora: " +
            (e as Error).message,
        );
      }
    } catch (e) {
      setErro((e as Error).message);
      setEstado(await estadoAtual());
    } finally {
      setOcupado(false);
    }
  }

  async function desativar() {
    setOcupado(true);
    try {
      await desativarNotificacoes();
      setEstado("desligado");
      qc.invalidateQueries({ queryKey: ["dispositivos"] });
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  const texto: Record<string, string> = {
    carregando: "Verificando este aparelho…",
    indisponivel: "Este navegador não permite notificações.",
    nao_configurado: "Configuração do Firebase não chegou a esta página.",
    bloqueado: "As notificações estão bloqueadas neste aparelho.",
    desligado: "Este aparelho ainda não recebe avisos.",
    ligado: "Este aparelho recebe os avisos do sistema.",
  };

  const [buscando, setBuscando] = useState(false);

  const ehIOS = typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent);
  const instalado =
    typeof window !== "undefined" &&
    (window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true);

  const corpo = (
    <>
        {ehIOS && !instalado && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <strong>No iPhone, instale primeiro.</strong> Toque em Compartilhar › Adicionar à Tela de
            Início. Só depois de abrir pelo ícone as notificações funcionam (iOS 16.4 ou superior).
          </div>
        )}
        {erro && (
          <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            {erro}
          </div>
        )}
        {teste && (
          <div className="rounded-lg border border-primary/30 bg-accent p-3 text-sm">
            {teste}
          </div>
        )}
        {estado === "nao_configurado" && (
          <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <p>{diagnostico()}</p>
            <Button
              size="sm"
              variant="outline"
              disabled={buscando}
              onClick={async () => {
                setBuscando(true);
                const achou = await carregarConfigSeFaltar();
                setBuscando(false);
                if (achou) {
                  setEstado(await estadoAtual());
                  toast.success("Chaves carregadas neste aparelho. Agora dá para ativar.");
                } else {
                  toast.error(
                    "O sistema não conseguiu buscar as chaves do aplicativo. Avise o administrador: em Configurações › Aplicativo ele confere se elas estão salvas.",
                  );
                }
              }}
            >
              {buscando ? "Buscando…" : "Buscar as chaves de novo"}
            </Button>
          </div>
        )}
        <div className="flex gap-2">
          {estado === "ligado" ? (
            <>
              <Button variant="outline" onClick={desativar} disabled={ocupado}>
                Desativar neste aparelho
              </Button>
              <Button
                variant="secondary"
                disabled={ocupado}
                onClick={async () => {
                  setOcupado(true);
                  setTeste("Enviando…");
                  try {
                    const r = await testarFn({});
                    setTeste(
                      r.enviados > 0
                        ? `Envios aceitos pelo Firebase — ${r.enviados} de ${r.total}. Confira o aviso no celular.`
                        : "O Firebase não confirmou a entrega. Confira se o aparelho continua autorizado.",
                    );
                  } catch (e) {
                    setTeste((e as Error).message);
                  } finally {
                    setOcupado(false);
                  }
                }}
              >
                Enviar teste agora
              </Button>
            </>
          ) : (
            <Button onClick={ativar} disabled={ocupado || estado === "carregando"}>
              {ocupado ? "Ativando…" : "Ativar notificações"}
            </Button>
          )}
        </div>
    </>
  );

  // Dentro do sino o cartão não tem moldura: já está dentro de um painel.
  if (compacto) return corpo;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Este aparelho</CardTitle>
        <CardDescription>{texto[estado]}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">{corpo}</CardContent>
    </Card>
  );
}

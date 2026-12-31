import { useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { whatsappFn } from "@/lib/api/whatsapp.functions";
import { Button } from "@/components/ui/button";
import { decide } from "@/lib/decision";

export function WhatsAppSettings() {
  const call = useServerFn(whatsappFn);
  const status = useQuery({
    queryKey: ["whatsapp-config"],
    queryFn: () => call({ data: { operation: "status" } }),
    retry: false,
    refetchInterval: 60000,
  });
  const check = useMutation({
    mutationFn: (data: { operation: "connect" | "verify" | "test"; expected?: string }) =>
      call({ data: { ...data, provider: status.data?.provider ?? "zernio" } }),
    onSettled: () => {
      void status.refetch();
    },
    gcTime: 0,
    retry: false,
  });
  const s = status.data;
  const { reset, data } = check;
  useEffect(() => {
    if (data?.qr) {
      const t = setTimeout(reset, 30000);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [data, reset]);
  if (!s) return <p role="status">{status.error?.message ?? "Consultando configuração…"}</p>;
  const outcomes: Record<string, string> = {
    test_failed:
      "A Wappfly registrou falha após colocar a mensagem na fila. Confira o destinatário e a sessão.",
    test_queued:
      "Na fila da Wappfly. Acompanhamento por até 30 minutos. Confira o histórico antes de repetir.",
    test_delivered: "Entrega confirmada pela Wappfly.",
    test_accepted: "Envio aceito. Entrega ainda não confirmada.",
    test_unknown: "Resultado incerto. Confira a Wappfly antes de repetir.",
    test_refused: "A Wappfly recusou o teste.",
  };
  const vendor = s.wapi ? "W-API" : s.fly ? "Wappfly" : s.evo ? "Evolution API" : "Zernio";
  const ready = (!s.evo || s.hasUrl) && s.hasPhone && s.hasToken && (s.fly || s.hasProfile);
  const verified =
    ready &&
    check.data?.provider === s.provider &&
    check.data?.number &&
    check.data.recipient === s.recipient;
  return (
    <section className="max-w-2xl rounded-2xl border bg-card p-5 space-y-4 text-sm">
      <div>
        <h2 className="font-semibold text-lg">WhatsApp do financeiro</h2>
        <p className="text-muted-foreground">
          {s.wapi
            ? "W-API · WhatsApp financeiro"
            : s.fly
              ? "Wappfly · Pareamento externo"
              : s.evo
                ? "Evolution API · Conexão não oficial por QR Code"
                : "Zernio · API oficial da Meta"}{" "}
          · Somente testes internos
        </p>
      </div>
      <p role="status" className="rounded-lg bg-muted p-3 font-medium">
        {verified
          ? "Número verificado · " + check.data?.number
          : ready
            ? "Credenciais cadastradas · verificação pendente"
            : "Configuração pendente"}
      </p>
      <p>
        Cadastre os dados do financeiro no Vault do Supabase. Somente o servidor consulta os
        valores.
      </p>
      <ul className="divide-y">
        {[
          ...(s.evo
            ? [
                ["CARBLOCK_EVO_URL", "Servidor HTTPS", s.hasUrl],
                ["CARBLOCK_EVO_INSTANCE", "Instância dedicada", s.hasProfile],
              ]
            : []),
          ...(s.wapi
            ? [["CARBLOCK_WAPI_INSTANCE", "ID da instância financeira", s.hasProfile]]
            : s.evo || s.fly
              ? []
              : [["CARBLOCK_ZERNIO_PROFILE", "ID do perfil financeiro na Zernio", s.hasProfile]]),
          ["CARBLOCK_WA_NUMBER", "WhatsApp Business com DDI e DDD, somente dígitos", s.hasPhone],
          [
            s.wapi
              ? "CARBLOCK_WAPI_TOKEN"
              : s.fly
                ? "CARBLOCK_WAPPFLY_TOKEN"
                : s.evo
                  ? "CARBLOCK_EVO_KEY"
                  : "CARBLOCK_ZERNIO_KEY",
            "Chave de API da " + vendor,
            s.hasToken,
          ],
          [
            "CARBLOCK_WA_TEST_NUMBER",
            "Celular interno com DDI e DDD, somente dígitos",
            !!s.recipient,
          ],
        ].map(([key, description, ok]) => (
          <li key={String(key)} className="py-2 flex flex-wrap justify-between gap-2">
            <div>
              <strong className="block">{description}</strong>
              <code className="text-xs">{key}</code>
            </div>
            <span>{ok ? "Cadastrado" : "Pendente"}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          onClick={() => {
            check.reset();
            void status.refetch();
          }}
        >
          Atualizar
        </Button>
        {s.fly ? (
          <Button asChild>
            <a href="https://wappfly.com/" target="_blank" rel="noopener noreferrer">
              Abrir Wappfly
            </a>
          </Button>
        ) : (
          <Button
            disabled={!ready || check.isPending}
            onClick={() => check.mutate({ operation: "connect" })}
          >
            {s.evo || s.wapi ? "Gerar QR Code" : "Conectar WhatsApp Business"}
          </Button>
        )}
        <Button
          disabled={!ready || check.isPending}
          onClick={() => check.mutate({ operation: "verify" })}
        >
          Verificar conexão
        </Button>
      </div>
      {s.wapi && (
        <p>
          <a
            className="text-primary underline"
            target="_blank"
            rel="noopener noreferrer"
            href="https://painel.w-api.app/"
          >
            Abrir painel W-API ↗
          </a>{" "}
          · Se já conectou o celular, clique em Verificar conexão.
        </p>
      )}
      {(s.evo || s.wapi) && check.data?.provider === s.provider && check.data?.qr && (
        <div>
          <img width="280" src={check.data.qr} alt="QR Code temporário de conexão" />
          <p>
            No WhatsApp Business, abra Aparelhos conectados, toque em Conectar um aparelho e leia o
            código. Depois clique em Verificar conexão. Não compartilhe o código.
          </p>
        </div>
      )}
      {!s.wapi && !s.fly && !s.evo && check.data?.authUrl && (
        <div className="space-y-2 rounded-lg border p-3">
          <p>
            Selecione a opção de manter o WhatsApp Business no celular. Se for solicitada a exclusão
            da conta ou migração do número, interrompa o processo.
          </p>
          <a
            className="font-semibold text-primary underline"
            href={check.data.authUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Autorizar na Zernio e na Meta ↗
          </a>
          <p>Depois volte e clique em Verificar conexão.</p>
        </div>
      )}
      {s.fly && (
        <div className="border-t pt-4 space-y-2">
          <h3 className="font-semibold">
            {check.data?.usage
              ? check.data.usage.plan +
                " · " +
                check.data.usage.left +
                " de " +
                check.data.usage.limit +
                " solicitações disponíveis na verificação"
              : "Wappfly · Verifique a conexão para consultar a cota"}
          </h3>
          <p>
            No painel da Wappfly, selecione Show QR e leia o código em Aparelhos conectados no
            WhatsApp Business. Salve o token no Vault e clique em Atualizar e Verificar conexão.
          </p>
          <p>Mensagens recebidas e enviadas consomem a cota. Consultar a conexão é gratuito.</p>
        </div>
      )}
      <div className="border-t pt-4 space-y-2">
        <h3 className="font-semibold">
          Mensagem de teste {s.recipient && "· final " + s.recipient}
        </h3>
        <p>
          {s.wapi || s.evo || s.fly
            ? "Mensagem de teste da CarBlock."
            : "Modelo hello_world em inglês. Use um destinatário interno autorizado na Meta."}{" "}
          Nenhum envio automático para clientes.
        </p>
        <p className="text-muted-foreground">
          {s.wapi || s.personal
            ? "Teste interno disponível 24 horas, inclusive fins de semana e feriados."
            : (s.open ? "Horário permitido" : "Fora do horário") +
              " · Dias úteis, das 9h às 18h de Brasília."}{" "}
          {s.wapi
            ? "Para testar outro número, acesse Mensageria → Teste."
            : "Intervalo mínimo de 5 minutos."}
        </p>
        <Button
          variant="outline"
          disabled={
            check.data?.usage?.left === 0 ||
            !verified ||
            (!s.wapi && !s.open) ||
            !s.recipient ||
            check.isPending
          }
          onClick={async () => {
            if (
              s.recipient &&
              (await decide(
                "Enviar um teste para o final " + s.recipient + "?",
                "Confirme que é um celular interno autorizado. Pode haver tarifas do provedor.",
              ))
            )
              check.mutate({ operation: "test", expected: s.recipient });
          }}
        >
          Enviar teste interno
        </Button>
      </div>
      {check.isPending && <p role="status">Consultando {vendor}…</p>}
      {check.error && (
        <p role="alert" className="text-destructive">
          {check.error.message}
        </p>
      )}
      {s.fly && s.lastTest && (
        <p
          role="status"
          className={
            ["test_failed", "test_refused"].includes(s.lastTest)
              ? "text-destructive"
              : "text-muted-foreground"
          }
        >
          Último teste · {outcomes[s.lastTest]}
        </p>
      )}
      {check.data?.provider === s.provider &&
        check.data?.accepted &&
        (!s.fly || !s.lastTest || status.isFetching) && (
          <p role="status">
            {check.data.queued
              ? "Teste na fila da Wappfly. Aguarde sem reenviar."
              : "Pedido de teste aceito pela " + vendor + ". Confira a entrega no celular."}
          </p>
        )}
    </section>
  );
}

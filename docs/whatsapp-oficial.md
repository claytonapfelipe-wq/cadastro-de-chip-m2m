# WhatsApp Business do financeiro via Zernio

Somente administradores com sessão e PIN validados. A conexão usa a API oficial e solicita coexistência para manter o aplicativo no celular. Não há envio automático para clientes.

## Preparação

1. No [painel da Zernio](https://zernio.com/dashboard/home), crie ou escolha um perfil exclusivo para o financeiro. Copie o **Profile ID** de 24 caracteres. Confirme que o plano oferece WhatsApp e Inbox, além das tarifas aplicáveis.
2. Em **API Keys**, gere uma chave restrita ao perfil com acesso às contas, conexão do WhatsApp, leitura do número e mensagens. Não compartilhe a chave em chats, prints ou GitHub.
3. No [Supabase Vault](https://supabase.com/dashboard/project/zebkdaihkkcjikndaduo/integrations/vault/secrets), use **Add new secret** para cada item.

| Nome | Valor |
|---|---|
| CARBLOCK_ZERNIO_KEY | Chave de API da Zernio, sem o prefixo Bearer |
| CARBLOCK_ZERNIO_PROFILE | ID do perfil financeiro na Zernio |
| CARBLOCK_WA_NUMBER | WhatsApp Business do financeiro com 55, DDD e número, somente dígitos |
| CARBLOCK_WA_TEST_NUMBER | Outro celular interno autorizado, no mesmo formato. Opcional até o teste |

## Autorização

1. Em **Configurações → WhatsApp**, clique em **Atualizar**. Caso o número já esteja conectado na Zernio, use **Verificar conexão** primeiro.
2. Para nova conexão, clique em **Conectar WhatsApp Business → Autorizar na Zernio e na Meta**. O link de autorização é privado e temporário.
3. Entre com o administrador da empresa na Meta. Escolha conectar o WhatsApp Business existente. Siga a confirmação no celular, incluindo QR Code quando oferecido. Se o fluxo exigir apagar a conta, desinstalar o aplicativo ou migrar o número, interrompa e confirme a elegibilidade para coexistência com a Zernio.
4. Volte ao Chip M2M e clique em **Verificar conexão**. Confira o número e teste se o aplicativo continua funcionando no celular. A consulta verifica o número conectado e o estado da conta. Ela não confirma o funcionamento do aplicativo no aparelho.

## Teste interno

Confirme que o modelo hello_world em inglês en_US está disponível na conta. Confira o final do destinatário interno e use **Enviar teste interno**. Pode haver tarifas. O intervalo mínimo é de cinco minutos nos dias úteis entre 9h e 18h de Brasília, com as exceções do calendário do sistema. Aceitação não comprova entrega. Confira o celular antes de repetir em caso de resultado incerto.

Para interromper o acesso do M2M, revogue a chave na Zernio. Isso não desconecta a conta da plataforma. A comunicação com clientes e os reajustes em lote precisam de uma etapa posterior com consentimento, modelos, fila de envio e acompanhamento de entrega.

[Especificação da conexão](https://github.com/zernio-dev/zernio-python/blob/HEAD/openapi.yaml) · [Mensagens](https://github.com/zernio-dev/zernio-api/blob/HEAD/rules/inbox.md)

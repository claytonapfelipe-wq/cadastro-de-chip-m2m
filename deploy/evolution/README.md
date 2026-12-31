# WhatsApp financeiro • Evolution API

O servidor precisa ficar ligado. Para serviço gerenciado, solicite uma instância dedicada da API v2 compatível com Baileys, QR em PNG base64, connectionState, fetchInstances com ownerJid e sendText. O provedor terá acesso à sessão do WhatsApp. Avalie retenção, LGPD e controle de acesso. Não reutilize instâncias de atendimento nem altere seus webhooks.

## Instalação própria opcional

Em host com Docker Compose, nesta pasta, crie uma única vez um arquivo privado fora do repositório com SERVER_URL (origem HTTPS pública), API_SECRET e DB_SECRET (cada um gerado separadamente com openssl rand -hex 32). Use permissões 600. Execute docker compose --env-file /caminho/privado up -d. Configure proxy reverso HTTPS para 127.0.0.1:18080, restrinja o Manager e os endpoints administrativos ao operador, preserve volumes e backups criptografados. Ative a licença pelo Manager conforme a versão 2.4.0. Nunca publique a chave global.

## Ativação

1. No Manager, crie a instância carblock-financeiro do tipo WHATSAPP-BAILEYS. Use chave exclusiva da instância. Não habilite sincronização integral do histórico, bots ou webhooks.
2. No Vault do Supabase, adicione CARBLOCK_EVO_URL (https://dominio sem caminho), CARBLOCK_EVO_INSTANCE (carblock-financeiro) e CARBLOCK_EVO_KEY (chave da instância). Preserve CARBLOCK_WA_NUMBER e CARBLOCK_WA_TEST_NUMBER.
3. Após atualizar o aplicativo, defina CARBLOCK_WA_PROVIDER como evolution. Para voltar à integração anterior use zernio. A troca não encerra sessões externas.
4. Como administrador abra Configurações → WhatsApp → Atualizar → Gerar QR Code. Leia com o WhatsApp Business financeiro em Aparelhos conectados → Conectar um aparelho. O QR é privado e some em 30 segundos. Se expirar, verifique a conexão antes de gerar outro.
5. Clique em Verificar conexão. Confira o número. Enviar teste interno precisa de confirmação em horário comercial. Confira a entrega no celular. Não há envio a clientes.

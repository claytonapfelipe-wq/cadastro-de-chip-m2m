# Hostinger Mail — Cadastro de Chips M2M

Status: preparação; SMTP ainda não ativado. Não aplicar em produção antes da homologação.

## Supabase Auth (projeto QA independente)

No painel Authentication > Emails > SMTP Settings, habilitar SMTP personalizado e preencher:

- Sender email: financeiro@carblock.com.br
- Sender name: CarBlock | Cadastro de Chips M2M
- Host: smtp.hostinger.com
- Port: 587 (STARTTLS)
- Username: financeiro@carblock.com.br
- Password: inserir diretamente no painel, nunca no GitHub ou frontend.

Preservar as políticas de cadastro, confirmação de email, URLs e permissões existentes. Configurar Site URL e Redirect URLs exclusivamente para o frontend QA. A branch QA ainda referencia o projeto de produção em supabase/config.toml; não executar config push ou deploy até isolar o ambiente.

## Modelo de recuperação de senha

Assunto: CarBlock | Redefinição de senha

```html
<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#16243a"><div style="background:#0a192f;color:white;padding:24px;text-align:center"><h2>CarBlock Rastreadores</h2><p>Cadastro de Chips M2M</p></div><div style="padding:24px"><h2>Redefinição de senha</h2><p>Recebemos uma solicitação para redefinir sua senha.</p><p><a style="display:inline-block;background:#2563eb;color:white;padding:14px 20px;text-decoration:none;border-radius:6px" href="{{ .ConfirmationURL }}">Redefinir minha senha</a></p><p>Caso não tenha solicitado essa alteração, ignore esta mensagem.</p><hr><p>Mensagem automática — CarBlock Rastreadores.</p></div></div>
```

## Homologação

- Criar ou localizar projeto QA isolado e vincular frontend QA exclusivamente a ele.
- Registrar configurações anteriores para reversão sem copiar segredos.
- Configurar SMTP e modelo no painel QA.
- Testar recuperação, convite e confirmação (se habilitada) com contas de teste autorizadas; confirmar entrega, URL QA e validade do token.
- Conferir SPF, DKIM e DMARC nos cabeçalhos recebidos; verificar spam e logs.
- Notificações operacionais são etapa separada: backend autenticado, credencial própria da API Hostinger em segredo, destinatários autorizados, idempotência, limites, logs sem conteúdo sensível e testes. Não expor endpoint de envio arbitrário ao frontend.
- Produção somente após aprovação explícita, com configuração anterior registrada e plano de reversão.

Referência: https://supabase.com/docs/guides/auth/auth-smtp

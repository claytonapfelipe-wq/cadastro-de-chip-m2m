# Etapa 1 — Provisionamento do primeiro administrador

Não existe credencial padrão, cadastro público nem endpoint de bootstrap/promoção.
O primeiro administrador é criado manualmente por quem tem acesso ao painel do Supabase
(projeto `nixzalsoybgnnasddwyw`). **Nunca envie senhas por chat, e-mail ou commit.**

## 1. Bloquear cadastro público (ação manual obrigatória)
Supabase → Authentication → Sign In / Providers → desmarque **Allow new users to sign up**.
(Mesmo sem isso, contas sem perfil ativo são recusadas pelo login e pelo banco.)

## 2. Criar o usuário de autenticação
Supabase → Authentication → Users → **Add user → Create new user**:
- e-mail real do administrador;
- senha forte digitada pela própria pessoa (ou "Send invitation");
- marque **Auto Confirm User**.
Copie o **UID** do usuário criado.

## 3. Criar perfil e papel (SQL Editor)
Substitua os valores entre `<>` (não há senha aqui):

```sql
begin;
insert into public.profiles (id, username, full_name, email)
values ('<UID>', '<usuario_minusculo>', '<Nome Completo>', '<email@dominio>');
insert into public.user_roles (user_id, role) values ('<UID>', 'administrador');
insert into public.audit_log (actor_id, action, target_user_id, after_data)
values (null, 'administrador_provisionado_manual', '<UID>',
        jsonb_build_object('username', '<usuario_minusculo>', 'role', 'administrador'));
commit;
```

## 4. Validar
Entre no app com o usuário ou e-mail. Demais contas são criadas pela tela **Usuários**.

## Testes
- `bunx vitest run` — regras de permissão, limites, datas.
- `bunx vitest run -c vitest.integration.config.ts` — testes reais contra o Supabase
  (precisa de `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` no ambiente do servidor;
  cria contas temporárias `t_*@example.com` e as remove; os eventos de auditoria gerados ficam, por ser append-only).

## Reversão
Código: `git restore --source=001b7f8 -- .` (commit anterior à etapa 1).
Banco: `drop table public.audit_log, public.login_attempts, public.user_roles, public.profiles cascade;
drop function public.has_role, public.is_active_admin, public.is_active_user, public.guard_last_admin,
public.audit_log_append_only, public.update_updated_at_column; drop type public.app_role;`
(executar só com aprovação — apaga dados das contas).

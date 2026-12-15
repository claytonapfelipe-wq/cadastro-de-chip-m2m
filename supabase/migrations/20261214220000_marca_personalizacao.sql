-- ============================================================================
-- Personalização da marca: nome, cores, logos e favicon
--
-- O sistema passa a ter a identidade da empresa guardada no banco, trocada
-- pela tela de Configurações › Personalização, sem mexer no código.
--
-- A cor do app sai de variáveis CSS (--primary, --sidebar, …), então o
-- frontend só reescreve essas variáveis: nada de recompilar para trocar de cor.
--
-- Segurança:
--   * get_settings/save_settings continuam restritos a administrador ativo;
--   * marca_publica é aberta ao anônimo de propósito: a tela de entrada
--     precisa mostrar a logo antes de qualquer login, e ela só devolve nome,
--     cores e endereços de imagem — nada sensível.
--   * o bucket `marca` é público para leitura (é imagem de marca) e só
--     administrador pode escrever.
-- ============================================================================

-- 1. save_settings passa a aceitar a seção 'marca', validando as cores
create or replace function public.save_settings(p_section text, p_value jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_uid uuid;
begin
  v_uid := auth.uid();
  if v_uid is null or not public.is_active_admin(v_uid) then
    raise exception 'Apenas administradores alteram as configurações.';
  end if;

  if p_section not in ('notificacoes','email','firebase','tarefas','marca') then
    raise exception 'Seção de configuração desconhecida: %', p_section;
  end if;

  -- na marca, valida a cor antes de gravar: aceita só #RRGGBB
  if p_section = 'marca' then
    if p_value ? 'cor_primaria'
       and p_value->>'cor_primaria' !~ '^#[0-9A-Fa-f]{6}$' then
      raise exception 'Cor primária inválida: use o formato #RRGGBB.';
    end if;
    if p_value ? 'cor_menu'
       and p_value->>'cor_menu' !~ '^#[0-9A-Fa-f]{6}$' then
      raise exception 'Cor do menu inválida: use o formato #RRGGBB.';
    end if;
  end if;

  insert into public.app_settings (key, value, updated_at, updated_by)
  values (p_section, p_value, now(), v_uid)
  on conflict (key) do update
    set value=excluded.value, updated_at=now(), updated_by=v_uid;
end $function$;

revoke execute on function public.save_settings(text, jsonb) from public, anon;
grant execute on function public.save_settings(text, jsonb) to authenticated;

-- 2. Valores padrão da marca (a CarBlock como está hoje)
create or replace function public.marca_padrao()
returns jsonb
language sql
immutable
as $function$
  select '{
    "nome_fantasia": "Carblock Rastreadores",
    "subtitulo": "Cadastro de Chips M2M",
    "cor_primaria": "#161622",
    "cor_menu": "#101A38",
    "logo_interno": null,
    "logo_login": null,
    "fundo_login": null,
    "favicon": null
  }'::jsonb;
$function$;

revoke execute on function public.marca_padrao() from public, anon;
grant execute on function public.marca_padrao() to authenticated;

-- 3. get_settings devolve a marca junto das outras seções
create or replace function public.get_settings()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v jsonb;
begin
  if auth.uid() is null or not public.is_active_admin(auth.uid()) then
    raise exception 'Acesso restrito a administradores.';
  end if;

  select jsonb_object_agg(key, value) into v from public.app_settings;

  return coalesce(v,'{}'::jsonb) || jsonb_build_object(
    'notificacoes', coalesce(v->'notificacoes','{
      "push_ativo": false, "email_ativo": false, "resumo_diario": true,
      "hora_resumo": "08:00", "avisar_tarefa_atrasada": true
    }'::jsonb),
    'email', coalesce(v->'email','{
      "remetente": "", "nome_remetente": "CarBlock Rastreadores",
      "assunto_resumo": "Suas tarefas de hoje — CarBlock"
    }'::jsonb),
    'firebase', coalesce(v->'firebase','{"projeto": "", "ativo": false}'::jsonb),
    'tarefas', coalesce(v->'tarefas','{"gerar_automatico": true, "avisar_colaborador": true}'::jsonb),
    'marca', coalesce(v->'marca', public.marca_padrao()),
    'smtp', coalesce(v->'smtp','{}'::jsonb));
end $function$;

revoke execute on function public.get_settings() from public, anon;
grant execute on function public.get_settings() to authenticated;

-- 4. marca_publica: a marca para qualquer tela, inclusive antes do login
create or replace function public.marca_publica()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v jsonb;
begin
  -- sem exigir login: a tela de entrada também mostra a marca
  select value into v from public.app_settings where key = 'marca';
  return public.marca_padrao() || coalesce(v, '{}'::jsonb);
end $function$;

revoke execute on function public.marca_publica() from public;
grant execute on function public.marca_publica() to anon, authenticated;

-- 5. Semeia a marca com o padrão se ainda não existir
insert into public.app_settings (key, value)
select 'marca', public.marca_padrao()
where not exists (select 1 from public.app_settings where key = 'marca');

-- 6. Bucket das imagens da marca: leitura livre, escrita só de administrador
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('marca', 'marca', true, 8388608,
        array['image/png','image/jpeg','image/webp','image/svg+xml','image/x-icon','image/vnd.microsoft.icon'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "marca leitura publica" on storage.objects;
create policy "marca leitura publica" on storage.objects
  for select using (bucket_id = 'marca');

drop policy if exists "marca escrita admin" on storage.objects;
create policy "marca escrita admin" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'marca' and public.is_active_admin(auth.uid()));

drop policy if exists "marca atualiza admin" on storage.objects;
create policy "marca atualiza admin" on storage.objects
  for update to authenticated
  using (bucket_id = 'marca' and public.is_active_admin(auth.uid()));

drop policy if exists "marca apaga admin" on storage.objects;
create policy "marca apaga admin" on storage.objects
  for delete to authenticated
  using (bucket_id = 'marca' and public.is_active_admin(auth.uid()));

-- ============================================================================
-- Tela de Tarefas: as pendências do próprio sistema em quadro separado
--
-- O dono pediu (15/12/2026) para ver "o que falta fazer dentro do sistema"
-- sem que isso se misture com as rotinas da equipe.
--
-- 1. my_tasks devolve `source_key` e `personal`, e aceita situacao='sistema'
-- 2. gerar_tarefas_pendentes FECHA a tarefa quando o problema acabou
--    (antes ficava aberta dizendo "São 0 linha(s)...")
-- 3. contador `do_sistema` para o cartão do topo
-- ============================================================================

create or replace function public.my_tasks(p_filter jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid   uuid := auth.uid();
  v_show  text := coalesce(p_filter->>'situacao','abertas');
  v_rows  jsonb;
  v_counts jsonb;
begin
  if v_uid is null or not public.is_active_user(v_uid) then
    raise exception 'Acesso negado.';
  end if;

  select coalesce(jsonb_agg(x order by x.due_date, x.created_at), '[]'::jsonb) into v_rows
  from (
    select t.id, t.title, t.detail, t.kind::text, t.status::text,
           t.due_date, t.chip_id, t.done_note, t.created_at,
           t.assigned_to,
           coalesce(pa.full_name, pa.username) as assigned_name,
           t.claimed_by,
           coalesce(pc.full_name, pc.username) as claimed_name,
           t.done_by,
           coalesce(pd.full_name, pd.username) as done_by_name,
           t.done_at,
           (t.claimed_by = v_uid) as claimed_by_me,
           t.source_key,
           t.personal,
           c.iccid, c.msisdn,
           ca.name as carrier_name
    from public.daily_tasks t
    left join public.profiles pa on pa.id = t.assigned_to
    left join public.profiles pc on pc.id = t.claimed_by
    left join public.profiles pd on pd.id = t.done_by
    left join public.chips c on c.id = t.chip_id
    left join public.carriers ca on ca.id = c.carrier_id
    where case v_show
            when 'abertas'    then t.status = 'pendente'
            when 'concluidas' then t.status = 'concluida'
            when 'minhas'     then t.claimed_by = v_uid and t.status = 'pendente'
            when 'sistema'    then t.status = 'pendente' and t.source_key like 'sistema:%'
            else true
          end
  ) x;

  select jsonb_build_object(
    'pendentes', count(*) filter (where t.status='pendente'),
    'atrasadas', count(*) filter (where t.status='pendente' and t.due_date < current_date),
    'hoje',      count(*) filter (where t.status='pendente' and t.due_date = current_date),
    'comigo',    count(*) filter (where t.status='pendente' and t.claimed_by = v_uid),
    'sem_dono',  count(*) filter (where t.status='pendente' and t.claimed_by is null),
    'do_sistema', count(*) filter (where t.status='pendente' and t.source_key like 'sistema:%'),
    'concluidas_hoje', count(*) filter (where t.status='concluida'
                          and t.done_at >= current_date)
  ) into v_counts
  from public.daily_tasks t;

  return jsonb_build_object(
    'rows', v_rows, 'counts', v_counts,
    'is_admin', public.is_active_admin(v_uid));
end $function$;

revoke execute on function public.my_tasks(jsonb) from public, anon;
grant execute on function public.my_tasks(jsonb) to authenticated;

-- ---------------------------------------------------------------- gerador --
create or replace function public.gerar_tarefas_pendentes(p_actor uuid default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_actor uuid := coalesce(p_actor, auth.uid());
  v_criadas int := 0;
  v_atualizadas int := 0;
  v_fechadas int := 0;
  v_row record;
  v_sem_venda int;
  v_sem_imei int;
  v_imei_rep int;
  v_prazos int;
  v_sem_cpf text;
  v_aberta uuid;
begin
  if v_actor is null or not public.is_active_user(v_actor) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;

  select (public.chips_sem_venda()->>'total')::int into v_sem_venda;

  -- só as ATIVAS sem IMEI: é o que a pessoa consegue preencher vinculando.
  -- As canceladas e inativas não têm o que preencher.
  select count(*) into v_sem_imei from public.chips
    where status='ativo' and btrim(coalesce(imei,''))='';

  select count(*) into v_imei_rep from (
    select imei from public.chips
    where btrim(coalesce(imei,''))<>'' and status not in ('cancelado','descartado')
    group by imei having count(*)>1) x;

  select count(*) into v_prazos from public.chips
    where status='aguardando_ativacao' and activation_deadline is not null
      and activation_deadline < current_date;

  select string_agg(coalesce(nullif(btrim(full_name),''), username), ', ')
    into v_sem_cpf
    from public.profiles
   where active and btrim(coalesce(cpf,''))='';

  for v_row in
    select * from (values
      ('sistema:valor-de-venda',
       'Colocar valor de venda nas linhas vinculadas',
       format('São %s linha(s) ativas em uso que ainda não têm valor mensal de venda. Sem ele o lucro não fecha no painel. Abra a linha e preencha o valor de venda.', v_sem_venda),
       v_sem_venda),
      ('sistema:imei-faltando',
       'Preencher o IMEI das linhas ativas',
       format('São %s linha(s) ativas sem IMEI. Preencher conforme for possível — as que não der ficam assim, sem problema.', v_sem_imei),
       v_sem_imei),
      ('sistema:imei-repetido',
       'Conferir IMEIs repetidos',
       format('São %s IMEI(s) que aparecem em mais de uma linha. Confira se é o mesmo aparelho em linha trocada ou erro de digitação na planilha do fornecedor.', v_imei_rep),
       v_imei_rep),
      ('sistema:prazo-ativacao',
       'Linhas aguardando ativação com prazo vencido',
       format('São %s linha(s) cujo prazo de ativação já passou. Verifique com o fornecedor se ainda dá para ativar ou se vira cancelamento.', v_prazos),
       v_prazos),
      ('sistema:cpf-colaboradores',
       'Cadastrar o CPF dos colaboradores',
       format('Sem CPF no cadastro: %s. O CPF é exigido em ações que pedem identificação, como o descarte de chip. Cadastrar em Colaboradores.', coalesce(v_sem_cpf,'ninguém')),
       case when v_sem_cpf is null then 0 else 1 end)
    ) as t(chave, titulo, detalhe, quantidade)
  loop
    select id into v_aberta
      from public.daily_tasks
     where source_key = v_row.chave and status = 'pendente'
     limit 1;

    if coalesce(v_row.quantidade, 0) > 0 then
      if v_aberta is not null then
        update public.daily_tasks
           set title = v_row.titulo, detail = v_row.detalhe
         where id = v_aberta;
        v_atualizadas := v_atualizadas + 1;
      else
        insert into public.daily_tasks
          (title, detail, kind, status, due_date, source_key, created_by, personal)
        values
          (v_row.titulo, v_row.detalhe, 'manual', 'pendente', current_date,
           v_row.chave, v_actor, false);
        v_criadas := v_criadas + 1;
      end if;
    else
      if v_aberta is not null then
        update public.daily_tasks
           set status = 'concluida',
               done_at = now(),
               done_by = v_actor,
               done_note = 'Resolvido: o sistema conferiu e não há mais pendência.'
         where id = v_aberta;
        v_fechadas := v_fechadas + 1;
      end if;
    end if;
  end loop;

  return jsonb_build_object(
    'criadas', v_criadas, 'atualizadas', v_atualizadas, 'fechadas', v_fechadas,
    'sem_venda', v_sem_venda, 'sem_imei', v_sem_imei,
    'imei_repetido', v_imei_rep, 'prazo_vencido', v_prazos,
    'sem_cpf', v_sem_cpf);
end $function$;

revoke execute on function public.gerar_tarefas_pendentes(uuid) from public, anon;
grant execute on function public.gerar_tarefas_pendentes(uuid) to authenticated;

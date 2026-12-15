-- ============================================================================
-- O vínculo agora grava IMEI, modelo e placa no mesmo passo
--
-- Dois bugs reais, encontrados antes do Clayton começar a vincular:
--
-- 1. MODELO E PLACA ERAM DESCARTADOS. A regra era:
--      vehicle_model = CASE WHEN p_customer IS DISTINCT FROM r.client_id
--                           THEN r.vehicle_model   -- o valor ANTIGO
--                           ELSE model END
--    Ao vincular um chip que ainda não tinha cliente, p_customer difere de
--    r.client_id (nulo), então a função mantinha o valor antigo — vazio — e
--    jogava fora o que a pessoa tinha digitado. Só gravava quando o chip JÁ
--    era daquele cliente. O dado sumia em silêncio, sem erro na tela.
--
-- 2. O IMEI NÃO PASSAVA PELO VÍNCULO. Era preciso sair, abrir o chip, editar,
--    salvar e voltar — para cada uma das milhares de linhas.
--
-- A versão de 7 argumentos é DROPADA antes de criar a de 8: com
-- `create or replace` as duas passariam a existir e toda chamada falharia
-- com "could not choose the best candidate function" (já aconteceu com
-- save_service_item e user_cpfs).
--
-- IMEI nunca bloqueia: só avisa no log quando foge dos 15 dígitos. A regra do
-- sistema é não barrar edição ou correção.
-- ============================================================================

drop function if exists public.assign_chip(uuid, integer, uuid, uuid, text, text, boolean);

create or replace function public.assign_chip(
  p_chip uuid,
  p_revision integer,
  p_expected_customer uuid,
  p_customer uuid,
  p_model text default null,
  p_plate text default null,
  p_confirm boolean default false,
  p_imei text default null
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  r public.chips;
  b jsonb;
  n jsonb;
  action text;
  plate text := nullif(upper(regexp_replace(coalesce(p_plate,''),'[ -]','','g')),'');
  model text := nullif(btrim(p_model),'');
  imei_novo text := nullif(regexp_replace(coalesce(p_imei,''), '[^0-9]', '', 'g'), '');
begin
  if not public.is_active_user(auth.uid()) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;

  select * into r from public.chips where id = p_chip for update;
  if not found then
    raise exception 'Chip não encontrado' using errcode='P0002';
  end if;

  if r.revision is distinct from p_revision
     or r.client_id is distinct from p_expected_customer then
    raise exception 'Vínculo alterado por outro usuário; atualize.' using errcode='40001';
  end if;

  if not coalesce(p_confirm, false) then
    raise exception 'Confirme explicitamente o vínculo ou transferência.' using errcode='22023';
  end if;

  perform 1 from public.customers where id in (r.client_id, p_customer) order by id for update;

  if p_customer is not null and r.reseller_id is not null then
    raise exception 'Chip esta com o revendedor %. Desvincule antes de passar ao cliente.',
      coalesce((select coalesce(trade_name, legal_name, name) from public.resellers where id = r.reseller_id), 'desconhecido')
      using errcode='22023';
  end if;

  if p_customer is not null
     and not exists (select 1 from public.customers where id = p_customer and active) then
    raise exception 'Selecione cliente ativo.' using errcode='22023';
  end if;

  if length(model) > 120
     or (plate is not null and plate !~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$') then
    raise exception 'Modelo muito longo ou placa inválida.' using errcode='22023';
  end if;

  if imei_novo is not null and length(imei_novo) <> 15 then
    raise warning 'IMEI com % dígitos (o normal é 15). Gravando assim mesmo.', length(imei_novo);
  end if;

  action := case
    when p_customer is null then 'chip_desvinculado'
    when r.client_id is null then 'chip_vinculado'
    when r.client_id = p_customer then 'veiculo_editado'
    else 'chip_transferido' end;

  b := to_jsonb(r);
  perform set_config('app.chip_action', action, true);

  update public.chips
     set client_id = p_customer,
         vehicle_model = model,
         vehicle_plate = plate,
         imei = coalesce(imei_novo, imei)
   where id = p_chip
  returning to_jsonb(chips.*) into n;

  if r.client_id is not null then
    perform public.customer_event(r.client_id, p_chip, action, b, n);
  end if;
  if p_customer is not null and p_customer is distinct from r.client_id then
    perform public.customer_event(p_customer, p_chip, action, b, n);
  end if;
end $function$;

revoke execute on function public.assign_chip(uuid,integer,uuid,uuid,text,text,boolean,text) from public, anon;
grant execute on function public.assign_chip(uuid,integer,uuid,uuid,text,text,boolean,text) to authenticated;

-- ----------------------------------------------------------------------------
-- "Este IMEI já está em outro chip?" — só responde, quem decide é a pessoa
--
-- Hoje 117 chips dividem IMEI com outro. Não há índice único (de propósito:
-- a regra é não barrar), então este aviso na tela evita repetir por engano.
-- Ignora cancelados e descartados: o IMEI pode ser reaproveitado.
-- ----------------------------------------------------------------------------

create or replace function public.imei_em_uso(p_imei text, p_chip uuid default null)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  with alvo as (
    select regexp_replace(coalesce(p_imei,''), '[^0-9]', '', 'g') as numero
  ),
  achados as (
    select c.id, c.iccid, c.msisdn, c.status,
           cu.name as cliente,
           s.company_name as fornecedor,
           ca.name as operadora
    from public.chips c
    left join public.customers cu on cu.id = c.client_id
    left join public.suppliers s on s.id = c.supplier_id
    left join public.carriers ca on ca.id = c.carrier_id
    cross join alvo a
    where a.numero <> ''
      and regexp_replace(coalesce(c.imei,''), '[^0-9]', '', 'g') = a.numero
      and (p_chip is null or c.id <> p_chip)
      and c.status not in ('cancelado','descartado')
  )
  select jsonb_build_object(
    'em_uso', (select count(*) from achados),
    'chips', coalesce((select jsonb_agg(jsonb_build_object(
        'iccid', iccid, 'msisdn', msisdn, 'status', status,
        'cliente', cliente, 'fornecedor', fornecedor, 'operadora', operadora
      )) from achados), '[]'::jsonb)
  );
$function$;

revoke execute on function public.imei_em_uso(text, uuid) from public, anon;
grant execute on function public.imei_em_uso(text, uuid) to authenticated;

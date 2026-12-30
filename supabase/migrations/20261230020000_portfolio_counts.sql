create or replace function public.clientes_resumo()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare first_day timestamptz:=date_trunc('month',now(),'America/Sao_Paulo');
begin
 if not public.is_active_user(auth.uid()) then raise insufficient_privilege; end if;
 return (with lines as (
   select client_id,status,nullif(btrim(imei),'') imei from public.chips where client_id is not null
 ), tags as (select * from public.customer_tag_counts())
 select jsonb_build_object(
 'total',count(*),'ativos',count(*) filter(where active),
 'carteira',count(*) filter(where active and (id in (select client_id from lines where status='ativo') or id in (select owner_id from tags))),
 'alertas',count(*) filter(where not active and id in (select client_id from lines where status='ativo')),
 'reativados',(select count(distinct customer_id) from public.customer_history where action='cliente_reativado' and created_at>=first_day),
 'desativados',(select count(distinct customer_id) from public.customer_history where action='cliente_inativado' and created_at>=first_day),
 'com_chip',(select count(distinct client_id) from lines),
 'sem_chip',count(*)-(select count(distinct client_id) from lines),
 'novos_mes',count(*) filter(where created_at>=first_day),
 'chips',(select count(*) from lines),
 'rastreadores',(select count(distinct imei) from lines),
 'com_rastreador',(select count(distinct client_id) from lines where imei is not null),
 'airtags',(select coalesce(sum(tags.tags),0) from tags),
 'com_airtag',(select count(*) from tags)
 ) from public.customers);
end $$;
notify pgrst,'reload schema';

-- Normalizar cada alternativa antes de escolher. Contato pode ser apenas um nome.
create or replace function cb_msg.phone(c public.customers) returns text language sql immutable as $$
 select coalesce(nullif(cb_msg.phone_br(c.whatsapp),''),cb_msg.phone_br(c.phone))
$$;
create function cb_msg.reseller_phone(primary_phone text, contact text) returns text language sql immutable as $$
 select coalesce(nullif(cb_msg.phone_br(primary_phone),''),cb_msg.phone_br(contact))
$$;
revoke all on function cb_msg.reseller_phone(text,text) from public,anon,authenticated,service_role;
create or replace view cb_msg.people as
with stats as (
 select client_id,reseller_id,grouping(client_id,reseller_id) g,
 count(*) chips_total,count(*) filter(where status='ativo') chips_ativos,
 count(distinct nullif(regexp_replace(upper(vehicle_plate),'[^A-Z0-9]','','g'),'')) filter(where status='ativo') veiculos_ativos,
 count(*) filter(where status='em_cancelamento') cancelamentos,count(*) filter(where status='reativacao_solicitada') reativacoes
 from public.chips group by grouping sets ((client_id),(reseller_id),())
), people as (
 select id,name,cb_msg.phone(c) phone,btrim(email) email,'cliente' kind from public.customers c where active and stopped_at is null
 union all select id,coalesce(nullif(btrim(trade_name),''),nullif(btrim(legal_name),''),name),cb_msg.reseller_phone(phone,contact_name),btrim(email),'revendedor' from public.resellers where active
 union all select id,full_name,'',btrim(email),'equipe' from public.profiles where active
)
select p.*,jsonb_build_object('empresa_nome','CarBlock Rastreadores','data_atual',to_char(now() at time zone 'America/Sao_Paulo','DD/MM/YYYY'),
 case kind when 'cliente' then 'cliente_nome' when 'revendedor' then 'revendedor_nome' else 'colaborador_nome' end,name,
 'competencia',to_char(now() at time zone 'America/Sao_Paulo','MM/YYYY'),
 'veiculos_entrada',coalesce(mov.ent,0)::text,'veiculos_saida',coalesce(mov.sai,0)::text,
 'chips_total',coalesce(chips_total,0)::text,'chips_ativos',coalesce(chips_ativos,0)::text,'veiculos_ativos',coalesce(veiculos_ativos,0)::text,
 'cancelamentos',coalesce(cancelamentos,0)::text,'reativacoes',coalesce(reativacoes,0)::text) vars
from people p left join stats s on case kind when 'cliente' then g=1 and client_id=id when 'revendedor' then g=2 and reseller_id=id else g=3 end
 left join (select reseller_id rid,sum(quantity) filter(where kind='entrada') ent,sum(quantity) filter(where kind='saida') sai
 from public.reseller_vehicle_movements where competence=to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM') group by reseller_id) mov
 on p.kind='revendedor' and mov.rid=p.id;

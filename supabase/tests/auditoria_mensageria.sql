begin;
-- Nenhum acesso aos provedores. Teste do preparo, enfileiramento e processamento.
create or replace function cb_msg.wapi(op text,dest text default null,body text default null) returns jsonb language plpgsql as $$
begin
 assert exists(select from cb_msg.queue q where q.phone=dest and q.body=$3 and q.campaign is not null);
 return '{"state":"accepted"}';
end $$;
create or replace function cb_msg.email(q cb_msg.queue) returns text language plpgsql as $$
begin
 assert exists(select from cb_msg.people p where p.id=q.recipient and p.phone=q.phone and p.email=q.email and p.name=q.client);
 return 'aceito';
end $$;
create or replace function cb_msg.ready(t timestamptz) returns boolean language sql as $$ select true $$;
create temp table audit_result (audience text,n int);
do $$
declare p cb_msg.people; x jsonb; expected record; u uuid; m cb_msg.models; ids jsonb; payload jsonb; prev jsonb; cid uuid; item cb_msg.queue; k text; expected_amount numeric;
begin
 select id into strict u from public.profiles where public.is_active_admin(id) limit 1;
 for p in select * from cb_msg.people where kind in ('cliente','revendedor') loop
 x:=cb_msg.extra(p,(select string_agg('{{'||code||'}}',' ') from cb_msg.variables where active and kind=p.kind));
 assert (x->>(p.kind||'_telefone')) is not distinct from p.phone;
 assert (x->>(p.kind||'_email')) is not distinct from p.email;
 assert p.vars->>(p.kind||'_nome')=p.name;
 select count(*) n,
 string_agg(coalesce(nullif(msisdn,''),'[faltando linha]'),chr(10) order by vehicle_plate,msisdn,id) line,
 string_agg(iccid,chr(10) order by vehicle_plate,msisdn,id) iccids,
 string_agg(coalesce(nullif(trim(imei),''),'[faltando imei]'),chr(10) order by vehicle_plate,msisdn,id) imeis,
 string_agg(coalesce(nullif(trim(vehicle_plate),''),'[faltando placa]'),chr(10) order by vehicle_plate,msisdn,id) plates,
 string_agg(coalesce(nullif(trim(vehicle_model),''),'[faltando veiculo]'),chr(10) order by vehicle_plate,msisdn,id) vehicles,
 string_agg(coalesce(nullif(trim(tracker_model),''),'[faltando rastreador]'),chr(10) order by vehicle_plate,msisdn,id) trackers
 into expected from public.chips where status='ativo' and ((p.kind='cliente' and client_id=p.id) or (p.kind='revendedor' and reseller_id=p.id));
 assert expected.n=(p.vars->>'chips_ativos')::int;
 assert (x->>'linha') is not distinct from expected.line;
 assert (x->>'iccid') is not distinct from expected.iccids;
 assert (x->>'imei') is not distinct from expected.imeis;
 assert (x->>'placa') is not distinct from expected.plates;
 assert (x->>'veiculo') is not distinct from expected.vehicles;
 assert (x->>'rastreador') is not distinct from expected.trackers;
 if p.kind='cliente' and x->>'valor_atual' is not null then
 select round(sum(coalesce(plan_cents,sale_cents)::numeric/coalesce(plan_months,1))) into expected_amount from public.chips where client_id=p.id and status='ativo';
 assert replace(replace(substr(x->>'valor_atual',4),'.',''),',','.')::numeric*100=expected_amount;
 end if;
 end loop;
 foreach k in array array['revendedor','cliente'] loop
 select * into strict m from cb_msg.models where name like 'Feliz Ano Novo%' and kind=k and active;
 select jsonb_agg(id) into ids from (select distinct on(a.phone) a.id from cb_msg.people a where a.kind=k and a.phone~'^55[1-9][0-9]{9,10}$' and a.email~'^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$'
 and (k='revendedor' or not exists(select from cb_msg.people b where b.kind='revendedor' and b.phone=a.phone and b.email like '%@%.%')) order by a.phone,a.name,a.id) t;
 cid:=gen_random_uuid();
 payload:=jsonb_build_object('op','preview','model',m.id,'body',m.body,'subject',m.subject,'ids',ids,'revision',m.revision);
 prev:=public.msg_campaign(u,payload);
 assert jsonb_array_length(prev->'rows')=jsonb_array_length(ids);
 assert not exists(select from jsonb_array_elements(prev->'rows') r where r->>'reason' is not null or strpos(r->>'body',r->>'name')=0 or r->>'body' ~ '[{}]');
 perform public.msg_campaign(u,payload||jsonb_build_object('op','schedule','id',cid,'title','Simulação','consent',true,'snapshot',prev->>'snapshot','date','2099-01-01T12:00'));
 assert (select count(*) from cb_msg.queue q join cb_msg.people a on a.id=q.recipient and a.kind=k where q.campaign=cid and a.email=q.email and a.phone=q.phone and a.name=q.client and q.body=cb_msg.render(m.body,a.vars))=jsonb_array_length(ids);
 select * into strict item from cb_msg.queue where campaign=cid limit 1;
 perform cb_msg.finish(item);
 assert exists(select from cb_msg.queue where id=item.id and state='sent');
 insert into audit_result values(k,jsonb_array_length(ids));
 end loop;
end $$;
select * from audit_result;
rollback;

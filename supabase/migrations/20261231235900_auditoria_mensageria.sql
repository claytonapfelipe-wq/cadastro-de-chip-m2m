create or replace function cb_msg.resolve(v cb_msg.variables,c cb_msg.people) returns text language plpgsql stable set search_path='' as $$
declare result text; total numeric; unit_price numeric; row_data record; item text; k text; val text;
begin
 if c.kind is distinct from v.kind or c.id is null then raise invalid_parameter_value;end if;
 if v.mode='texto' then return v.pattern;end if;
 if v.mode='campo' then
 return case v.source when 'nome' then c.name when 'email' then c.email when 'telefone' then c.phone when 'documento' then
 case when c.kind='cliente' then (select document from public.customers where id=c.id) else (select document from public.resellers where id=c.id) end end;
 end if;
 if v.mode='soma' and c.kind='revendedor' then
 select chip_unit_cents into unit_price from public.resellers where id=c.id;
 end if;
 if v.mode in ('quantidade','soma') then
 select case when v.mode='quantidade' and v.source='placas' then count(distinct nullif(regexp_replace(upper(vehicle_plate),'[^A-Z0-9]','','g'),''))
 when v.mode='quantidade' then count(*)
 when c.kind='revendedor' then count(*)*unit_price
 when count(*)>0 and bool_and(coalesce(plan_cents,sale_cents,0)>0 and coalesce(plan_months,1)>0) then round(sum(coalesce(plan_cents,sale_cents)::bigint*(12/coalesce(plan_months,1)))/12.0) end
 into total from public.chips where (case when c.kind='cliente' then client_id else reseller_id end)=c.id and (v.filter='todos' or status::text=v.filter);
 if v.mode='quantidade' then return total::text;end if;
 if total is null or total<=0 then return null;end if;
 return 'R$ '||translate(to_char(total/100,'FM999,999,999,990.00'),',.','.,');
 end if;
 for row_data in select jsonb_build_object('indice',row_number() over(order by vehicle_plate,msisdn,id),'placa',vehicle_plate,'veiculo',vehicle_model,'linha',msisdn,'imei',imei,'iccid',iccid,'rastreador',tracker_model,'status',replace(status::text,'_',' ')) fields
 from public.chips where (case when c.kind='cliente' then client_id else reseller_id end)=c.id and (v.filter='todos' or status::text=v.filter) order by vehicle_plate,msisdn,id loop
 item:=v.pattern;
 for k,val in select * from jsonb_each_text(row_data.fields) loop
 if strpos(item,'{{'||k||'}}')>0 then
 if nullif(btrim(val),'') is null or val~'[{}]' then val:='[faltando '||k||']';end if;
 item:=replace(item,'{{'||k||'}}',val);
 end if;
 end loop;
 result:=concat_ws(case v.separator when 'linha' then chr(10) when 'bloco' then chr(10)||chr(10) else ', ' end,result,item);
 end loop;
 return result;
end $$;
insert into cb_msg.variables(kind,code,title,mode,source,filter,pattern,separator,active)
values ('revendedor','revendedor_email','E-mail','campo','email','todos','','linha',true),
 ('revendedor','revendedor_telefone','WhatsApp','campo','telefone','todos','','linha',true)
on conflict (kind,code) do nothing;
-- Uma linha por chip. Nunca escolher arbitrariamente um equipamento do titular.
insert into cb_msg.variables(kind,code,title,mode,source,filter,pattern,separator,active)
select kind,code,title,'lista','chips','ativo',pattern,'linha',true
from (values ('cliente'),('revendedor')) k(kind)
cross join (values ('linha','Linha dos chips ativos','{{linha}}'),('iccid','ICCID dos chips ativos','{{iccid}}'),
 ('imei','IMEI dos chips ativos','{{imei}}'),('veiculo','Modelo dos veículos ativos','{{veiculo}}'),
 ('placa','Placas dos veículos ativos','{{placa}}'),('rastreador','Modelo dos rastreadores ativos','{{rastreador}}'),
 ('linhas_e_chips','Linha e ICCID por chip','{{linha}} · ICCID {{iccid}}'),
 ('veiculo_e_chip','Veículo e chip por linha','{{veiculo}} · {{placa}} · Linha {{linha}} · IMEI {{imei}} · ICCID {{iccid}}')
) t(code,title,pattern)
on conflict (kind,code) do nothing;

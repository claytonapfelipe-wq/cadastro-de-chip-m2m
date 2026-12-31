begin;
do $$
declare u uuid; c cb_msg.people; v cb_msg.variables; x jsonb; y jsonb; m cb_msg.models; j jsonb; expected text; n int:=0;
begin
 select id into strict u from public.profiles where public.is_active_admin(id) limit 1;
 assert not has_function_privilege('authenticated','public.msg_variables(uuid,jsonb)','execute');
 begin
 perform public.msg_variables(null,'{}');
 raise exception 'admin guard';
 exception when insufficient_privilege then null;end;
 for c in select * from cb_msg.people where kind='revendedor' loop
 n:=n+1;
 select string_agg(msisdn,chr(10) order by vehicle_plate,msisdn,id) into expected from public.chips where reseller_id=c.id and status='ativo';
 assert cb_msg.extra(c,'{{lista_linhas}}')->>'lista_linhas' is not distinct from expected;
 end loop;
 assert n>0;
 select * into strict c from cb_msg.people where kind='cliente' and phone ~ '^55[0-9]{10,11}$' and email like '%@%.%' limit 1;
 select * into strict v from cb_msg.variables where code='lista_imeis' and kind=c.kind;
 v.code:='teste_privado';v.mode:='texto';v.pattern:='CarBlock';v.revision:=0;
 x:=jsonb_build_object('op','save','variable',v);
 perform public.msg_variables(u,x);
 assert public.msg_variables(u,x||jsonb_build_object('op','preview','recipient',c.id))->>'value'='CarBlock';
 assert cb_msg.extra(c,'{{teste_privado}}')->>'teste_privado'='CarBlock';
 insert into cb_msg.models(name,kind,subject,body,active) values('Teste variável','cliente','Assunto','Olá {{teste_privado}}',true) returning * into m;
 j:=jsonb_build_object('op','add','recipient',c.id,'model',m.id,'revision',m.revision,'email',c.email,'phone',c.phone,'subject',m.subject,'body','Olá CarBlock','consent',true);
 perform public.msg_admin(u,j);
 assert exists(select from cb_msg.queue where model=m.id and body='Olá CarBlock');
 v.revision:=1;v.active:=false;
 perform public.msg_variables(u,jsonb_build_object('op','save','variable',v));
 assert not (cb_msg.extra(c,'{{teste_privado}}')?'teste_privado');
 assert jsonb_array_length(public.msg_variables(u,jsonb_build_object('op','history','kind',v.kind,'code',v.code)))=2;
 begin
 perform public.msg_admin(u,j);
 raise exception 'inactive variable';
 exception when invalid_parameter_value then null;end;
 v.revision:=2;v.active:=true;v.mode:='lista';v.pattern:='{{senha}}';
 begin
 perform public.msg_variables(u,jsonb_build_object('op','save','variable',v));
 raise exception 'invalid source';
 exception when check_violation then null;end;
 v.pattern:='{{placa}}';v.kind:='revendedor';
 begin
 perform cb_msg.resolve(v,c);
 raise exception 'wrong kind';
 exception when invalid_parameter_value then null;end;
 update cb_msg.models set body='{{lista_linhas}}' where id=m.id;
 begin
 perform public.msg_admin(u,j||'{"body":"outra linha"}');
 raise exception 'preview mismatch';
 exception when invalid_parameter_value then null;end;
 for c in select * from cb_msg.people where kind in ('cliente','revendedor') and (vars->>'chips_ativos')::int>0 limit 12 loop
 for v in select * from cb_msg.variables where kind=c.kind loop
 perform cb_msg.resolve(v,c);
 end loop;
 end loop;
end $$;
select 'ok' as result;
rollback;

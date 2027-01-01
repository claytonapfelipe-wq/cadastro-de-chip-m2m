-- Rodar em transação isolada antes da primeira execução diária.
begin;
do $$
declare u uuid; target uuid; t record; before_count int; report jsonb;
begin
 select id into strict u from public.profiles where active and public.is_active_admin(id) limit 1;
 assert not exists(select from cb_msg.storage_runs where day=(now() at time zone 'America/Sao_Paulo')::date);
 for t in select * from (values
 ('sent','festa',9,false),('sent','festa',10,true),('sent','alerta',60,true),
 ('sent','relatorio',179,false),('sent','relatorio',180,true),('sent','financeiro',364,false),
 ('sent','financeiro',365,true),('failed','festa',59,false),('failed','outro',60,true),
 ('pending','festa',600,false),('unknown','alerta',500,false),('queued','financeiro',500,false),
 ('failed','documento',700,false),('sent','documento',700,false),('sent','outro',700,false)
 ) as cases(status,policy,age,expected) loop
 insert into cb_msg.queue(client,phone,body,actor,author,due,state,attempted)
 values('Teste','554100000000','Teste '||gen_random_uuid(),u,'Teste',now(),t.status,now()-make_interval(days=>t.age))
 returning id into target;
 update cb_msg.queue set retention=t.policy where id=target;
 assert exists(select from cb_msg.expired where id=target)=t.expected;
 end loop;
 select count(*) into before_count from cb_msg.expired;
 perform cb_msg.clean_daily();
 perform cb_msg.clean_daily();
 report:=public.msg_storage(u,'{}');
 assert (report->'runs'->0->>'cleaned')::int=before_count;
 assert (report->>'eligible')::int=0;
 assert not exists(select from cb_msg.queue where cleaned_at is not null and (phone is not null or email is not null or state not in ('sent','failed')));
end $$;
rollback;

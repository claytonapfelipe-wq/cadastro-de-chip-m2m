begin;
update cb_msg.settings set enabled=true,start_at='09:00',end_at='18:00',days=array[1,2,3,4,5],gap=5,last_sample=null;
do $$
declare t timestamptz:='2026-12-31 23:47:00-03'; candidate timestamptz;
begin
 assert not cb_msg.ready(t);
 assert not cb_msg.ready('2027-01-01 09:00:00-03');
 assert not cb_msg.ready('2027-01-02 09:00:00-03');
 assert cb_msg.ready('2027-01-04 09:00:00-03');
 candidate:=(cb_msg.campaign_window(greatest(t,now()))->>'opening')::timestamptz;
 assert candidate>now() and cb_msg.ready(candidate);
 update cb_msg.settings set enabled=false;
 assert cb_msg.campaign_window(t)->>'reason'='Fila pausada';
end $$;
create or replace function cb_msg.wapi(op text,dest text default null,body text default null) returns jsonb language plpgsql as $$
begin assert op='send';return '{"state":"accepted"}';end $$;
create or replace function cb_msg.send_email(q cb_msg.queue,manual boolean) returns text language plpgsql as $$
begin assert manual;return 'aceito';end $$;
do $$
declare a cb_msg.campaigns; q cb_msg.queue; j jsonb;
begin
 select * into a from cb_msg.campaigns ca where exists(select from cb_msg.queue where campaign=ca.id and state='pending') limit 1;
 if a.id is null then return;end if;
 j:=jsonb_build_object('op','outside','id',a.id,'enabled',true,'consent',true);
 perform public.msg_campaign(a.actor,j);
 assert not cb_msg.outside_ok(a.id);
 update cb_msg.settings set enabled=true;
 assert cb_msg.outside_ok(a.id) and not cb_msg.outside_ok(gen_random_uuid());
 assert exists(select from jsonb_array_elements(public.msg_campaign(a.actor,'{"op":"list"}')) r where r->>'outside'='true');
 select * into strict q from cb_msg.queue where campaign=a.id and state='pending' limit 1;
 perform cb_msg.finish(q);
 assert (select state='sent' from cb_msg.queue where id=q.id);
 perform public.msg_campaign(a.actor,j||'{"enabled":false}');
 assert not cb_msg.outside_ok(a.id);
end $$;
rollback;

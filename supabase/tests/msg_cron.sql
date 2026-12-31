begin;
do $$ declare a uuid; c public.customers; result jsonb; begin
 select id into a from public.profiles where public.is_active_admin(id) limit 1;
 select * into c from public.customers cc where active and stopped_at is null and cb_msg.phone(cc)~'^55[0-9]{10,11}$' limit 1;
 result:=public.msg_admin(a,jsonb_build_object('op','add','customer',c.id,'phone',cb_msg.phone(c),'body','TEST','consent',true,'date','2099-01-01T12:00'));
 assert result#>>'{counts,pending}'='1';
 perform public.msg_admin(a,jsonb_build_object('op','cancel','id',result#>>'{rows,0,id}'));
 assert not cb_msg.allowed('2027-01-05 11:00-03');
 perform public.msg_admin(a,'{"op":"settings","enabled":true,"start":"09:00","end":"18:00","gap":5}');
 assert cb_msg.allowed('2027-01-05 09:00-03');
 assert not cb_msg.allowed('2027-01-05 18:00-03');
 assert not cb_msg.allowed('2027-01-09 11:00-03');
 assert not cb_msg.allowed('2027-01-01 11:00-03');
end $$;
select 'ok';
rollback;

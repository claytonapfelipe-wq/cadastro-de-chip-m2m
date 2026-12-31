begin;
do $$ declare a uuid; begin
 select id into strict a from public.profiles where public.is_active_admin(id) limit 1;
 perform public.msg_admin(a,'{"op":"settings","enabled":false,"start":"09:00","end":"18:00","gap":5,"days":[1,2,3,4,5]}');
 assert not cb_msg.allowed('2027-01-05 11:00-03');
 perform public.msg_admin(a,'{"op":"settings","enabled":true,"start":"09:00","end":"18:00","gap":5,"days":[1,2,3,4,5]}');
 assert cb_msg.allowed('2027-01-05 09:00-03');
 assert cb_msg.ready('2027-01-05 17:58:00-03');
 assert not cb_msg.ready('2027-01-05 17:59:01-03');
 assert not cb_msg.allowed('2027-01-05 18:00-03');
 assert not cb_msg.allowed('2027-01-09 11:00-03');
 assert not cb_msg.allowed('2027-01-01 11:00-03');
end $$;
select 'ok';
rollback;

begin;
do $$
declare cid uuid; t timestamptz; n int;
begin
 assert array(select cb_msg.rotation(i) from generate_series(0,9) i)=array[0,2,4,3,1,2,4,3,1,2];
 assert (select sum(cb_msg.rotation(i)) from generate_series(1,13) i)=32;
 select campaign,attempted into cid,t from cb_msg.queue where attempted is not null order by attempted desc limit 1;
 if cid is not null then
 update cb_msg.settings set last_sample=null;
 select count(*) into n from cb_msg.queue where campaign=cid and attempted is not null;
 assert cb_msg.next_slot(cid)=date_trunc('minute',t)+make_interval(mins=>cb_msg.rotation(n));
 assert cb_msg.next_slot(null)=t+make_interval(mins=>(select gap from cb_msg.settings));
 end if;
end $$;
rollback;

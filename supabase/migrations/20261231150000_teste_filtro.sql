-- PostgREST exige WHERE mesmo para a tabela de configuração com linha única.
do $migration$
declare
 definition text:=pg_get_functiondef('public.msg_campaign(uuid,jsonb)'::regprocedure);
 original constant text:='update cb_msg.settings set last_sample=clock_timestamp();';
begin
 if strpos(definition,original)=0 then raise exception 'Versão de msg_campaign inesperada';end if;
 execute replace(definition,original,'update cb_msg.settings set last_sample=clock_timestamp() where singleton is true;');
end $migration$;

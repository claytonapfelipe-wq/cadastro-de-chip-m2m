-- Pair with the GitHub recovery tag backup/pre-dispositivos-7ff8254.
-- Execute once as project owner. Retain history, PINs and recovery keys.
begin;
do $$begin
 if to_regprocedure('carblock_security.pin_before_devices(jsonb)') is null then
   raise exception 'A versão anterior do PIN não está disponível';
 end if;
end$$;
drop function public.carblock_devices(text,uuid,integer);
drop function public.carblock_pin(jsonb);
alter function carblock_security.pin_before_devices(jsonb) rename to carblock_pin;
alter function carblock_security.carblock_pin(jsonb) set schema public;
revoke all on function public.carblock_pin(jsonb) from public,anon,authenticated;
grant execute on function public.carblock_pin(jsonb) to service_role;
delete from carblock_security.sessions where device_id is not null;
notify pgrst,'reload schema';
commit;

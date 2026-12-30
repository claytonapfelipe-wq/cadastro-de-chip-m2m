-- Executar uma única vez como proprietário, antes da Fase 1.
begin isolation level repeatable read;
create schema recovery_b370233;
revoke all on schema recovery_b370233 from public, anon, authenticated, service_role;
do $$
declare t text;
begin
 for t in select tablename from pg_tables where schemaname='public' loop
  execute format('create table recovery_b370233.%I as table public.%I',t,t);
 end loop;
end $$;
create table recovery_b370233.routines as
 select oid::regprocedure::text signature, pg_get_functiondef(oid) definition
 from pg_proc where pronamespace='public'::regnamespace and prokind in ('f','p');
revoke all on all tables in schema recovery_b370233 from public, anon, authenticated, service_role;
commit;

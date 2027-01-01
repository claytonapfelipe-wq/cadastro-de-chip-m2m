-- Executar via psql imediatamente antes da migração. Nenhuma alteração persiste.
begin isolation level repeatable read;
do $$begin perform set_config('request.jwt.claim.sub',(select id::text from public.profiles where active and public.is_active_admin(id) limit 1),true);end$$;
create temporary view panel_results as
select public.alerts_feed() alerts,public.my_tasks() tasks,public.stock_board() stock,
 public.dashboard_geral() dashboard,public.list_conferences() conferences,public.audit_directory() directory;
create temporary view deadlines as
select d,h,public.business_deadline(d,h) cancellation,public.reactivation_deadline(d) reactivation
from unnest(array['2026-12-30 14:04-03','2027-01-01 00:00-03','2026-12-25 10:00-03','2026-08-07 18:00-03',
'2026-09-04 15:30-03','2028-02-29 09:00-03',null]::timestamptz[]) d cross join unnest(array[1,24,72,100]) h;
create temporary table before_panel as select * from panel_results;
create temporary table before_dates as select * from deadlines;
\ir ../migrations/20270101050000_consultas_painel.sql
do $$
begin
 if exists(select * from before_panel except select * from panel_results) then raise exception 'Alteração no painel';end if;
 if exists(select * from before_dates except select * from deadlines) then raise exception 'Alteração nos prazos';end if;
end$$;
rollback;

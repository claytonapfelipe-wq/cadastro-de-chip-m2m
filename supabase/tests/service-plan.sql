begin;
create temp table trial_plan (client_id uuid,plan_customer uuid,tracker_mode text,plan_months int,plan_cents int,plan_start date,plan_due date,sale_cents int);
create trigger test_guard before update on trial_plan for each row execute function public.guard_chip_plan();
do $$
declare c uuid:=gen_random_uuid();
begin
insert into trial_plan values(c,c,'locacao',3,13500,current_date,current_date,4500);
begin
 update trial_plan set sale_cents=13500;
 raise exception 'Falhou a proteção de mensalidade';
exception when invalid_parameter_value then null;
end;
update trial_plan set client_id=gen_random_uuid();
if exists(select from trial_plan where plan_cents is not null or tracker_mode is not null) then raise exception 'Contrato indevido'; end if;
end $$;
rollback;

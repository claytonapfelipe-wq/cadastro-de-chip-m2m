create or replace function public.carblock_pin_check() returns void
language plpgsql security definer set search_path='' as $$
declare
  u uuid := auth.uid();
  s uuid := (auth.jwt()->>'session_id')::uuid;
  path text := current_setting('request.path',true);
begin
  if auth.role() is distinct from 'authenticated' then return; end if;
  if not (select enforce from carblock_security.rollout where id)
    and not exists(select 1 from carblock_security.pins where uid=u) then return; end if;
  if not exists(select 1 from carblock_security.sessions a join carblock_security.pins b using(uid)
    where a.uid=u and a.sid=s and (b.locked_until is null or b.locked_until<=now())) then
    raise insufficient_privilege using message='Entre novamente e confirme o PIN.';
  end if;
  if path ~ '^/rpc/(cancel_chips_bulk|resend_cancellation|cancel_customer_line)/?$'
     and (nullif(current_setting('request.headers',true),'')::jsonb->>'x-carrier-confirmed') is distinct from 'yes'
  then raise exception 'Confirme o envio à operadora antes de registrar.'; end if;
  if path ~ '^/rpc/(approve_signup|reject_signup|admin_set_cpf|discard_chip|revert_inactive_to_canceled|cancel_chips_bulk|resend_cancellation|cancel_customer_line|transfer_reseller_chip)/?$' then
    update carblock_security.sessions set proof=null,expires=null
    where uid=u and sid=s and expires>now() and proof::text=nullif(current_setting('request.headers',true),'')::jsonb->>'x-pin-proof';
    if not found then raise insufficient_privilege using message='Confirme o PIN para esta operação.'; end if;
    perform set_config('app.action_verified','yes',true);
  end if;
end $$;

-- Check the actual previous owner, including bulk changes and alternate RPCs.
create or replace function public.check_line_operation() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 headers jsonb:=nullif(current_setting('request.headers',true),'')::jsonb;
 sending boolean:=new.status='em_cancelamento' and
  (old.status is distinct from new.status or old.cancellation_sent_at is distinct from new.cancellation_sent_at);
begin
 if auth.role() is distinct from 'authenticated' then return new; end if;
 if sending and headers->>'x-carrier-confirmed' is distinct from 'yes' then
   raise exception 'Confirme o envio à operadora.';
 end if;
 if current_setting('app.action_verified',true) is distinct from 'yes' and (
   (old.client_id is not null and old.client_id is distinct from new.client_id)
   or (old.reseller_id is not null and old.reseller_id is distinct from new.reseller_id)
   or sending or (new.status in ('cancelado','descartado') and old.status is distinct from new.status)
   or current_setting('app.chip_action',true)='chip_nao_cancelado'
 ) then
   update carblock_security.sessions set proof=null,expires=null
   where uid=auth.uid() and sid=(auth.jwt()->>'session_id')::uuid
     and expires>now() and proof::text=headers->>'x-pin-proof';
   if not found then raise insufficient_privilege using message='Confirme o PIN para esta operação.'; end if;
   perform set_config('app.action_verified','yes',true);
 end if;
 return new;
end $$;
revoke all on function public.check_line_operation() from public,anon,authenticated;
drop trigger if exists zzz_check_line_operation on public.chips;
create trigger zzz_check_line_operation before update on public.chips for each row execute function public.check_line_operation();

alter table public.audit_log add column if not exists actor_label text;
create or replace function public.record_carrier_confirmation() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.actor_id is not null then
   select p.full_name||' (@'||p.username||')' into new.actor_label from public.profiles p where p.id=new.actor_id;
 end if;
 if new.entity_type='chip' and nullif(current_setting('request.headers',true),'')::jsonb->>'x-carrier-confirmed'='yes'
 and new.after_data->>'status'='em_cancelamento' then
  new.after_data:=new.after_data||jsonb_build_object('envio_confirmado_pelo_colaborador',true);
 end if;
 return new;
end $$;
drop trigger if exists carrier_confirmation on public.audit_log;
create trigger carrier_confirmation before insert on public.audit_log for each row execute function public.record_carrier_confirmation();
create or replace function public.manage_airtags(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid();
 op text:=p->>'op';
 a public.airtags;
 prev public.airtags;
 dest uuid:=(p->>'customer_id')::uuid;
begin
 if u is null or not public.is_active_user(u) then raise insufficient_privilege; end if;
 if op='list' then
 return (select coalesce(jsonb_agg(to_jsonb(t)||jsonb_build_object('customer',c.name) order by t.updated_at desc),'[]'::jsonb)
 from public.airtags t left join public.customers c on c.id=t.customer_id where t.status<>'excluida');
 end if;
 if op is null or op not in ('create','link','edit') then
 update carblock_security.sessions set proof=null,expires=null
 where uid=u and sid=(auth.jwt()->>'session_id')::uuid and expires>now() and proof::text=nullif(current_setting('request.headers',true),'')::jsonb->>'x-pin-proof';
 if not found then raise insufficient_privilege; end if;
 end if;
 if op='create' then
 insert into public.airtags(name,serial) values(btrim(p->>'name'),btrim(p->>'serial')) returning * into a;
 else
 select * into a from public.airtags where id=(p->>'id')::uuid for update;
 if not found or a.revision is distinct from (p->>'revision')::int or a.status='excluida' then raise exception 'Atualize a lista de AirTags.'; end if;
 prev:=a;
 end if;
 if op in ('create','edit','link','transfer') then
 if a.status='descartada' or (op='edit' and dest is distinct from a.customer_id)
 or (op='transfer' and (a.status<>'ativa' or dest is null or dest=a.customer_id))
 or (op='link' and (a.status='ativa' or dest is null)) then raise exception 'Vínculo inválido.'; end if;
 if dest is not null then
 perform 1 from public.customers where id=dest and active for update;
 if not found then raise exception 'Selecione um cliente ativo.'; end if;
 a.status:='ativa';
 end if;
 a.customer_id:=dest;
 if op in ('edit','create') then
 a.name:=btrim(p->>'name'); a.serial:=btrim(p->>'serial');
 end if;
 if op='transfer' and p->>'keep'='true' then
 a.plan_due:=coalesce((p->>'plan_due')::date,a.plan_due);
 else
 a.plan_months:=(p->>'plan_months')::int;
 a.plan_cents:=(p->>'plan_cents')::int;
 a.plan_due:=(p->>'plan_due')::date;
 end if;
 elsif op in ('inativa','cancelada') and a.status='ativa' then
 a.status:=op; a.customer_id:=null; a.plan_due:=null;
 elsif op in ('descartada','excluida') and a.status in ('inativa','cancelada') then
 a.status:=op;
 else raise exception 'Operação indisponível para esta AirTag.';
 end if;
 update public.airtags set name=a.name,serial=a.serial,customer_id=a.customer_id,status=a.status,
 plan_months=a.plan_months,plan_cents=a.plan_cents,plan_due=a.plan_due,revision=revision+1,updated_at=now()
 where id=a.id returning * into a;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,before_data,after_data)
 values(u,'airtag_'||op,'airtag',a.id,to_jsonb(prev),to_jsonb(a));
 return jsonb_build_object('id',a.id);
end$$;
revoke all on function public.manage_airtags(jsonb) from public,anon,authenticated;
grant execute on function public.manage_airtags(jsonb) to authenticated;
notify pgrst,'reload schema';

-- Reflect the AirTag event in both affected customer files without duplicating the global log.
create or replace function public.airtag_customer_timeline() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.customer_history(customer_id,action,actor_id,actor_name,before_data,after_data)
 select distinct owner_id,new.action,new.actor_id,coalesce(p.full_name,'Sistema'),new.before_data,new.after_data
 from (values ((new.before_data->>'customer_id')::uuid),((new.after_data->>'customer_id')::uuid)) v(owner_id)
 left join public.profiles p on p.id=new.actor_id where owner_id is not null;
 return new;
end $$;
revoke all on function public.airtag_customer_timeline() from public,anon,authenticated;
drop trigger if exists tag_customer_timeline on public.audit_log;
create trigger tag_customer_timeline after insert on public.audit_log for each row
 when (new.entity_type='airtag') execute function public.airtag_customer_timeline();

-- Operational partner records only. Never include credentials, sessions or personal tasks.
create or replace function public.partner_record_log() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 b jsonb:=case when tg_op<>'INSERT' then to_jsonb(old) end;
 a jsonb:=case when tg_op<>'DELETE' then to_jsonb(new) end;
 omitted text[]:=array['document','phone','email','contact_name','service_order','breakdown'];
begin
 if a is distinct from b then
 insert into public.audit_log(actor_id,entity_type,entity_id,action,before_data,after_data)
 values(auth.uid(),tg_table_name,coalesce(new.id,old.id),
 case tg_op when 'INSERT' then 'registro_inserido' when 'UPDATE' then 'registro_alterado' else 'registro_removido' end,
 b-omitted,a-omitted);
 end if;
 return null;
end $$;
revoke all on function public.partner_record_log() from public,anon,authenticated;
do $$
declare tab text;
begin
 foreach tab in array array['resellers','reseller_vehicle_movements','reseller_vehicle_counts','reseller_charges','reseller_invoices','reseller_manual_charges','reseller_installments','reseller_installment_plans','reseller_service_orders'] loop
 execute format('drop trigger if exists partner_record_log on public.%I',tab);
 execute format('create trigger partner_record_log after insert or update or delete on public.%I for each row execute function public.partner_record_log()',tab);
 end loop;
end $$;

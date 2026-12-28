create table public.airtags (
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(btrim(name)) between 1 and 120),
 serial text not null check(length(btrim(serial)) between 1 and 100),
 customer_id uuid references public.customers(id),
 status text not null default 'inativa' check(status in ('ativa','inativa','cancelada','descartada','excluida')),
 plan_cents integer check(plan_cents>0),
 plan_months integer not null default 1 check(plan_months in (1,3,6,12)),
 plan_due date,
 revision integer not null default 1,
 updated_at timestamptz not null default now(),
 check ((status='ativa')=(customer_id is not null)),
 check (customer_id is null or (plan_cents is not null and plan_due is not null))
);
create unique index airtag_serial on public.airtags(lower(regexp_replace(serial,'[[:space:]]','','g'))) where status<>'excluida';
create index airtag_owner on public.airtags(customer_id);
alter table public.airtags enable row level security;
revoke all on public.airtags from public,anon,authenticated,service_role;
create trigger airtags_no_delete before delete on public.airtags for each row execute function public.no_physical_delete();

create function public.check_customer_airtags() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not new.active and exists(select from public.airtags where customer_id=new.id) then
 raise exception 'Resolva as AirTags vinculadas antes de inativar o cliente.';
 end if;
 return new;
end$$;
revoke all on function public.check_customer_airtags() from public,anon,authenticated;
create trigger check_customer_airtags before update of active on public.customers for each row execute function public.check_customer_airtags();

create function public.manage_airtags(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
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
 update carblock_security.sessions set proof=null,expires=null
 where uid=u and sid=(auth.jwt()->>'session_id')::uuid and expires>now() and proof::text=current_setting('request.headers',true)::jsonb->>'x-pin-proof';
 if not found then raise insufficient_privilege; end if;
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

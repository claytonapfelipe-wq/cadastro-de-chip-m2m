alter table public.chips add column if not exists operational_review text
  check (operational_review in ('emEstoque','interno','identificar','avaliarCancelamento'));

create or replace function public.clear_line_review() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.status <> 'ativo' or new.client_id is not null or new.reseller_id is not null then
    new.operational_review := null;
  end if;
  return new;
end $$;
drop trigger if exists chips_zzz_review on public.chips;
create trigger chips_zzz_review before update on public.chips
for each row when (old.operational_review is not null) execute function public.clear_line_review();

create or replace function public.classify_free_line(p_id uuid,p_revision integer,p_kind text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not public.is_active_admin(auth.uid()) then raise insufficient_privilege; end if;
  if p_kind is null or p_kind not in ('semRevisao','emEstoque','interno','identificar','avaliarCancelamento')
    then raise invalid_parameter_value; end if;
  perform 1 from public.chips where id=p_id and revision=p_revision and status='ativo'
    and client_id is null and reseller_id is null for update;
  if not found then raise exception 'Linha alterada. Atualize a lista.'; end if;
  perform set_config('app.chip_action','chip_editado',true);
  update public.chips set operational_review=nullif(p_kind,'semRevisao') where id=p_id;
end $$;
revoke all on function public.classify_free_line(uuid,integer,text) from public,anon;
grant execute on function public.classify_free_line(uuid,integer,text) to authenticated;
notify pgrst,'reload schema';

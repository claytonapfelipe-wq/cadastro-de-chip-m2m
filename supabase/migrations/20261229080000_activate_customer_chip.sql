-- Runs after chips_validate checks the original assignment and before audit/history.
create function public.activate_new_customer_chip() returns trigger
language plpgsql set search_path='' as $$
declare
  linked_on date := (statement_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
  if new.client_id is not null and new.reseller_id is null
     and (tg_op='INSERT' or new.client_id is distinct from old.client_id)
     and new.status='aguardando_ativacao'
     and new.cancellation_effective_at is null and new.cancellation_sent_at is null
     and new.reactivation_requested_at is null and new.disposed_at is null then
    if new.purchase_date > linked_on then
      raise exception 'A ativação não pode ser anterior à compra.' using errcode='22023';
    end if;
    new.status := 'ativo';
    new.activation_date := linked_on;
  end if;
  return new;
end $$;
revoke all on function public.activate_new_customer_chip() from public,anon,authenticated;
create trigger chips_zz_activate_customer before insert or update of client_id on public.chips
for each row execute function public.activate_new_customer_chip();

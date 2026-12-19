-- Vinculou ao revendedor -> a linha vira ATIVA.
--
-- Regra do dono (19/12/2026): a CarBlock vende a linha ao revendedor como
-- ATIVA. "Aguardando ativacao" e "inativo" so existem enquanto a linha esta
-- no estoque, sem dono. Ao vincular a um revendedor a linha esta em operacao
-- e passa a ser cobrada no mes seguinte, entao o proprio banco ativa.
--
-- Data de ativacao: a da compra quando existir, senao a de hoje. Nunca no
-- futuro. O historico fica por conta do trigger chips_audit (AFTER).
create or replace function public.chips_ativar_no_vinculo_revendedor()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_data date;
begin
  if new.reseller_id is not null
     and (old.reseller_id is distinct from new.reseller_id)
     and new.status in ('aguardando_ativacao', 'inativo')
  then
    v_data := coalesce(new.purchase_date, v_hoje);
    if v_data > v_hoje then
      v_data := v_hoje;
    end if;

    new.status := 'ativo';
    new.activation_date := coalesce(new.activation_date, v_data);
  end if;

  return new;
end $function$;

comment on function public.chips_ativar_no_vinculo_revendedor() is
  'Vinculou a linha a um revendedor: ativa na hora (regra do dono, 19/12/2026).';

drop trigger if exists trg_chips_ativar_vinculo_revendedor on public.chips;
create trigger trg_chips_ativar_vinculo_revendedor
before update of reseller_id on public.chips
for each row execute function public.chips_ativar_no_vinculo_revendedor();

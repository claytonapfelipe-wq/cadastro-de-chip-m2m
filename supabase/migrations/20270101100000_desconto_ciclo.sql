create or replace function public.enforce_customer_monthly_minimum() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.client_id is not null and new.reseller_id is null and new.status='ativo'
   and coalesce(new.plan_months,1)=1 and coalesce(new.plan_cents,new.sale_cents,0)<3500
   -- Somente o ajuste de plano com preço bruto e desconto explícito pode reduzir o líquido.
   and not (current_setting('app.plan_edit',true) is not distinct from 'yes'
            and coalesce(new.gross_cents,0)>=3500 and coalesce(new.plan_cents,0)>0
            and new.gross_cents > new.plan_cents and new.sale_cents is not distinct from new.plan_cents
            and new.client_id is not distinct from old.client_id)
   and (new.client_id,new.sale_cents,new.plan_months,new.plan_cents)
    is distinct from (old.client_id,old.sale_cents,old.plan_months,old.plan_cents)
 then raise exception 'O plano mensal exige no mínimo R$ 35,00 por veículo.' using errcode='22023'; end if;
 return new;
end $$;

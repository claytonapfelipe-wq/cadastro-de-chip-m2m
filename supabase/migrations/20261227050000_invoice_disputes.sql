-- O histórico é imutável. Só uma atualização pode consumir a mesma revisão.
create unique index if not exists invoice_dispute_revision
on public.audit_log(entity_id, (after_data->>'revision'))
where entity_type='contestacao_fatura';
-- A referência identifica a cobrança inclusive se a planilha for conferida novamente.
create unique index if not exists invoice_dispute_reference
on public.audit_log((after_data->>'supplier'), (after_data->>'month'), lower(after_data->>'reference'))
where entity_type='contestacao_fatura' and after_data->>'revision'='1';

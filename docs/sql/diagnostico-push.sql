-- Somente leitura. Os resultados do pg_net são temporários.
-- Aceite pelo Firebase não confirma exibição no aparelho.
select t.issued_at at time zone 'America/Sao_Paulo' as horario_sp,
       t.consumed_at is not null as autorizado,
       r.status_code as http,
       r.timed_out as tempo_esgotado,
       case when r.id is null then 'Resposta ausente ou expirada'
            when r.timed_out then 'Tempo esgotado'
            when r.status_code = 200 then 'Processado'
            when r.status_code = 502 then 'Falha de envio'
            else 'Verificar chamada' end as resultado,
       d.body->'reservados' as reservados,
       d.body->'falhas' as falhas,
       d.body->'motivos' as motivos,
       d.body->'desativados' as desativados,
       d.body->'erroLimpeza' as erro_limpeza
from public.reminder_ticks t
left join net._http_response r on r.id=t.request_id
cross join lateral (
  select case when r.content like '{%"reservados"%' and pg_input_is_valid(r.content,'jsonb')
              then r.content::jsonb end as body
) d
order by t.issued_at desc limit 20;

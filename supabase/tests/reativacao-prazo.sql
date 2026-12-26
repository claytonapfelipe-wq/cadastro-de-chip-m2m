-- Calendário padrão nacional, horários de São Paulo.
begin;
do $$
begin
  if exists (
    select from (values
      ('2026-12-25 19:00-03'::timestamptz, '2027-01-07 10:00-03'::timestamptz),
      ('2026-12-28 07:00-03', '2027-01-07 10:00-03'),
      ('2026-12-28 12:15-03', '2027-01-07 14:15-03'),
      ('2026-12-28 16:00-03', '2027-01-07 18:00-03'),
      ('2026-12-28 18:00-03', '2027-01-08 10:00-03')
    ) v(inicio,esperado)
    where public.reactivation_deadline(inicio) is distinct from esperado
  ) then raise exception 'Prazo de reativação inesperado'; end if;
end $$;
select true as ok;
rollback;

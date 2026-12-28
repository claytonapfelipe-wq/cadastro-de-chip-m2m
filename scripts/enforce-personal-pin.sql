-- After deploying the PIN-enabled application and confirming admin enrollment.
do $$
begin
  if not exists (
    select 1 from carblock_security.pins p where public.is_active_admin(p.uid)
    and p.rescue is not null and p.fingerprint is not null and not p.recovering
  ) then raise exception 'Primeiro confirme a entrada de um administrador com chave de recuperação.';
  end if;
  update carblock_security.rollout set enforce=true where id;
end $$;

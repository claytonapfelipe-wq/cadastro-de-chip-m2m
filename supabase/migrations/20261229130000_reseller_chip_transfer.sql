-- Only a current active line can move directly between partners.
create function public.transfer_reseller_chip(p_chip uuid,p_revision integer,p_source uuid,p_target uuid,p_rate integer)
returns void language plpgsql security definer set search_path='' as $$
declare
 line public.chips;
 dest public.resellers;
begin
 if auth.uid() is null or not public.is_active_user(auth.uid()) then raise insufficient_privilege; end if;
 if p_source is null or p_target is null or p_source=p_target then
   raise exception 'Escolha outro revendedor.' using errcode='22023';
 end if;
 select * into line from public.chips where id=p_chip for update;
 if not found or line.reseller_id is distinct from p_source or line.client_id is not null
    or line.revision is distinct from p_revision or line.status<>'ativo' then
   raise exception 'Confira o vínculo e a situação da linha antes de transferir.' using errcode='40001';
 end if;
 perform 1 from public.resellers where id in (p_source,p_target) order by id for update;
 select * into dest from public.resellers where id=p_target and active;
 if not found or dest.chip_unit_cents is distinct from p_rate or coalesce(p_rate,-1)<0 then
   raise exception 'Confira o cadastro e o preço da linha no destino.' using errcode='22023';
 end if;
 perform set_config('app.chip_action','chip_transferido',true);
 update public.chips set reseller_id=p_target,updated_by=auth.uid(),updated_at=now() where id=p_chip;
 perform set_config('app.chip_action','',true);
end $$;
revoke all on function public.transfer_reseller_chip(uuid,integer,uuid,uuid,integer) from public,anon;
grant execute on function public.transfer_reseller_chip(uuid,integer,uuid,uuid,integer) to authenticated;
CREATE OR REPLACE FUNCTION public.set_reseller_chips(p_reseller uuid, p_chips uuid[], p_vinculo boolean)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_count integer := 0;
  v_chip public.chips;
BEGIN
  IF NOT public.is_active_user(v_user) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.resellers WHERE id = p_reseller) THEN
    RAISE EXCEPTION 'Revendedor nao encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF coalesce(array_length(p_chips, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Selecione ao menos um chip.' USING ERRCODE = '22023';
  END IF;
  IF array_length(p_chips, 1) > 500 THEN
    RAISE EXCEPTION 'Envie no maximo 500 chips por vez.' USING ERRCODE = '22023';
  END IF;

  IF coalesce(p_vinculo, false) THEN
    IF NOT EXISTS(SELECT FROM public.resellers WHERE id=p_reseller AND active) THEN
      RAISE EXCEPTION 'Revendedor inativo.' USING ERRCODE='22023';
    END IF;
    PERFORM set_config('app.chip_action', 'chip_vinculado', true);
    FOR v_chip IN
      SELECT * FROM public.chips WHERE id = ANY(p_chips) ORDER BY id FOR UPDATE
    LOOP
      IF v_chip.reseller_id = p_reseller THEN
        CONTINUE;
      END IF;
      IF v_chip.reseller_id IS NOT NULL THEN
        RAISE EXCEPTION 'Chip % ja esta com outro revendedor. Desvincule antes.', v_chip.iccid
          USING ERRCODE = '22023';
      END IF;
      IF v_chip.client_id IS NOT NULL THEN
        RAISE EXCEPTION 'Chip % esta vinculado a um cliente (%). Desvincule antes de passar ao revendedor.',
          v_chip.iccid, coalesce(public.chip_holder_label(v_chip.client_id, NULL), 'cliente')
          USING ERRCODE = '22023';
      END IF;

      IF v_chip.status NOT IN ('ativo','aguardando_ativacao') THEN
        RAISE EXCEPTION 'Selecione apenas linhas ativas ou novas aguardando ativação.' USING ERRCODE='22023';
      END IF;
      UPDATE public.chips
         SET reseller_id = p_reseller, updated_by = v_user, updated_at = now()
       WHERE id = v_chip.id;
      v_count := v_count + 1;
    END LOOP;
    PERFORM set_config('app.chip_action', '', true);
  ELSE
    PERFORM set_config('app.chip_action', 'chip_desvinculado', true);
    PERFORM 1 FROM public.chips WHERE id=ANY(p_chips) ORDER BY id FOR UPDATE;
    IF (SELECT count(*) FROM public.chips WHERE id=ANY(p_chips) AND reseller_id=p_reseller
        AND status NOT IN ('em_cancelamento','reativacao_solicitada')) <> cardinality(p_chips) THEN
      RAISE EXCEPTION 'Vínculo alterado ou operação pendente. Confira as linhas.' USING ERRCODE='22023';
    END IF;
    UPDATE public.chips
       SET reseller_id = NULL, updated_by = v_user, updated_at = now()
     WHERE id = ANY(p_chips) AND reseller_id = p_reseller;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    PERFORM set_config('app.chip_action', '', true);
  END IF;

  RETURN v_count;
END $function$;
notify pgrst,'reload schema';

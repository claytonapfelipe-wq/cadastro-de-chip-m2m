-- Descarte só de chip desvinculado; impede titular preso em registro terminal.
CREATE OR REPLACE FUNCTION public.discard_chip(p_id uuid, p_revision integer, p_reason text, p_note text DEFAULT NULL::text, p_cpf text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare u uuid := auth.uid(); r public.chips; meu text; digitado text; motivo text;
begin
  if u is null or not public.is_active_user(u) then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  -- Motivo proprio: a tela manda o texto e o banco cria/reaproveita.
  motivo := nullif(btrim(coalesce(p_reason,'')), '');
  if motivo is not null and not exists (select 1 from public.disposal_reasons where code = motivo and active) then
    motivo := public.add_disposal_reason(motivo);
  end if;
  if motivo is null then
    raise exception 'Informe o motivo do descarte.' using errcode = '22023';
  end if;

  -- Conferencia do CPF: e a trava contra descarte por acidente.
  select cpf into meu from public.profiles where id = u;
  if meu is null then
    raise exception 'Cadastre seu CPF antes de concluir um descarte.' using errcode = '22023';
  end if;
  digitado := regexp_replace(coalesce(p_cpf,''), '[^0-9]', '', 'g');
  if digitado = '' then
    raise exception 'Digite seu CPF para concluir o descarte.' using errcode = '22023';
  end if;
  if digitado <> meu then
    raise exception 'O CPF digitado nao confere com o CPF do seu cadastro.' using errcode = '22023';
  end if;

  select * into r from public.chips where id = p_id for update;
  if not found then raise exception 'Chip nao encontrado.' using errcode = 'P0002'; end if;
  if r.revision is distinct from p_revision then
    raise exception 'Registro alterado por outro usuario. Atualize e tente novamente.' using errcode = '40001';
  end if;
  if r.status = 'descartado' then
    raise exception 'Chip ja descartado.' using errcode = '22023';
  end if;

  -- Não deixar vínculo preso para sempre em chip descartado.
  if r.client_id is not null or r.reseller_id is not null then
    raise exception 'Desvincule o chip do cliente ou revendedor antes do descarte definitivo.'
      using errcode='22023';
  end if;

  perform set_config('app.chip_action', 'chip_descartado', true);
  update public.chips set
    status = 'descartado',
    disposal_reason = motivo,
    disposed_at = now(),
    disposed_by = u,
    notes = case when nullif(btrim(coalesce(p_note, '')), '') is null then notes
                 else left(concat_ws(' | ', notes, 'Descarte: ' || btrim(p_note)), 2000) end
  where id = p_id;
  return p_id;
end $function$;

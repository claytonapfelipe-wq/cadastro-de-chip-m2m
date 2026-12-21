-- Obriga motivo nos novos pedidos de cancelamento, preservando históricos anteriores.
-- O campo note existente guarda Motivo e Observação; nenhuma coluna adicional.
CREATE OR REPLACE FUNCTION public.cancel_chips_bulk(p_chip_ids uuid[], p_note text DEFAULT NULL::text, p_send_email boolean DEFAULT false, p_actor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_actor uuid := coalesce(p_actor, auth.uid());
  v_sup uuid; v_qtd int := 0; v_batch uuid; v_email text; v_nome text;
  v_email_status text := 'nao_enviado'; v_erro text;
  v_corpo text; v_txt_linhas text; v_puladas int := 0;
begin
  if v_actor is null or not public.is_active_user(v_actor) then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  -- Motivo obrigatório, inclusive quando a RPC é chamada fora da interface.
  -- O motivo fica registrado no campo note do lote e no histórico de auditoria.
  if p_note is null or btrim(p_note) !~ '^Motivo: [^[:cntrl:]]{1,200}($|[[:cntrl:]])' then
    raise exception 'Informe o motivo do cancelamento.' using errcode='22023';
  end if;
  if length(p_note) > 1250 then
    raise exception 'O motivo e a observação excedem o tamanho permitido.' using errcode='22023';
  end if;

  if p_chip_ids is null or array_length(p_chip_ids,1) is null then
    raise exception 'Selecione pelo menos uma linha.';
  end if;
  if (select count(distinct supplier_id) from public.chips where id = any(p_chip_ids)) > 1 then
    raise exception 'Selecione linhas de um fornecedor só por pedido.';
  end if;

  select distinct supplier_id into v_sup from public.chips where id = any(p_chip_ids);
  if v_sup is null then raise exception 'Linha não encontrada.'; end if;

  select company_name, cancellation_email into v_nome, v_email
    from public.suppliers where id = v_sup;

  -- linha em uso não pode sair sem desvincular, senão o cliente/revendedor
  -- continua apontando para uma linha cancelada
  select count(*) into v_puladas
    from public.chips
   where id = any(p_chip_ids)
     and (client_id is not null or reseller_id is not null);
  if v_puladas > 0 then
    raise exception 'Desvincule do cliente/revendedor antes de cancelar: % linha(s) em uso.', v_puladas
      using errcode = '22023';
  end if;

  perform set_config('app.chip_action', 'chip_cancelamento_enviado', true);

  insert into public.cancellation_batches (supplier_id, asked_by, total_lines, note, email_to)
  values (v_sup, v_actor, 0, p_note, v_email)
  returning id into v_batch;

  update public.chips
     set status = 'em_cancelamento',
         cancellation_sent_at = now(),
         cancellation_batch_id = v_batch,
         updated_by = v_actor, updated_at = now()
   where id = any(p_chip_ids)
     and status in ('ativo','aguardando_ativacao','inativo')
     and client_id is null and reseller_id is null;
  get diagnostics v_qtd = row_count;

  if v_qtd = 0 then
    raise exception 'Nenhuma linha pôde ir para cancelamento (já estão em cancelamento, canceladas ou vinculadas a cliente).';
  end if;

  update public.cancellation_batches set total_lines = v_qtd where id = v_batch;

  if p_send_email and coalesce(v_email,'') <> '' then
    select string_agg(coalesce(c.msisdn, c.iccid), chr(10) order by coalesce(c.msisdn,c.iccid))
      into v_txt_linhas
      from public.chips c where c.cancellation_batch_id = v_batch;

    v_corpo := 'Olá,' || chr(10) || chr(10) ||
      'Solicitamos o cancelamento das linhas abaixo:' || chr(10) || chr(10) ||
      v_txt_linhas || chr(10) || chr(10) ||
      'Total: ' || v_qtd || ' linha(s).' || chr(10) ||
      coalesce(chr(10) || 'Motivo e observações: ' || p_note || chr(10), '') ||
      chr(10) || 'Aguardamos a confirmação do cancelamento.' || chr(10) || chr(10) ||
      'CarBlock Rastreadores';

    begin
      insert into public.notification_outbox (channel, user_id, title, body, data)
      values ('email', v_actor,
              'Cancelamento de ' || v_qtd || ' linha(s) — ' || v_nome, v_corpo,
              jsonb_build_object('tipo','cancelamento_lote','lote',v_batch,
                                 'para',v_email,'fornecedor',v_nome));
      v_email_status := 'na_fila';
    exception when others then
      v_erro := SQLERRM; v_email_status := 'falhou';
    end;
  elsif p_send_email then
    v_email_status := 'sem_email_cadastrado';
  end if;

  update public.cancellation_batches
     set email_status = v_email_status, email_error = v_erro where id = v_batch;

  insert into public.audit_log (actor_id, action, entity_type, entity_id, after_data)
  values (v_actor, 'cancelamento_em_massa', 'supplier', v_sup,
          jsonb_build_object('lote', v_batch, 'linhas', v_qtd,
                             'email', v_email, 'email_status', v_email_status, 'nota', p_note));

  return jsonb_build_object('ok', true, 'batch_id', v_batch, 'linhas', v_qtd,
    'supplier_name', v_nome, 'email', v_email, 'email_status', v_email_status);
end $function$;

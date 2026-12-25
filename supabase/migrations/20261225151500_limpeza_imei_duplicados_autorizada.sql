-- Correção controlada de IMEIs de testes repetidos, autorizada pelo proprietário.
-- NUNCA apaga chips, vínculos, status, ICCID ou histórico.
-- Preserva todos os dados anteriores em schema NÃO exposto à API.
-- Guarda cópia integral da linha de cada grupo duplicado antes da alteração.
CREATE SCHEMA IF NOT EXISTS carblock_maintenance;
REVOKE ALL ON SCHEMA carblock_maintenance FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS carblock_maintenance.imei_cleanup_20261225 (
 chip_id uuid PRIMARY KEY,
 iccid text NOT NULL,
 old_imei text NOT NULL,
 old_revision integer NOT NULL,
 old_status text NOT NULL,
 old_client_id uuid,
 old_reseller_id uuid,
 original_row jsonb NOT NULL,
 keep_primary boolean NOT NULL,
 cleared boolean NOT NULL,
 protected boolean NOT NULL,
 reason text NOT NULL,
 captured_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON carblock_maintenance.imei_cleanup_20261225 FROM PUBLIC, anon, authenticated;

DO $body$
DECLARE v_actor uuid; v_snap integer; v_to_clear integer; v_cleared integer;
        v_protected integer; v_remaining integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('carblock:imei-correction:20261225',0));
  LOCK TABLE public.chips IN SHARE ROW EXCLUSIVE MODE;
  SELECT r.user_id INTO v_actor
   FROM public.user_roles r JOIN public.profiles p ON p.id=r.user_id
   WHERE r.role='administrador' AND p.active ORDER BY r.user_id LIMIT 1;
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Não há administrador ativo para validar a alteração.'; END IF;
  -- Identidade autorizadora: a auditoria complementar identifica a execução técnica.
  PERFORM set_config('request.jwt.claim.sub',v_actor::text,true);
  PERFORM set_config('app.chip_action','chip_editado',true);
  WITH ranked AS (
   SELECT c.*,
    row_number() OVER (
      PARTITION BY lower(btrim(c.imei))
      ORDER BY
        CASE WHEN c.client_id IS NOT NULL THEN 0
             WHEN c.reseller_id IS NOT NULL THEN 1
             WHEN c.status='ativo' THEN 2
             WHEN c.status='inativo' THEN 3
             WHEN c.status='cancelado' THEN 4 ELSE 5 END,
        c.last_connection_at DESC NULLS LAST,
        c.activation_date DESC NULLS LAST,
        c.updated_at DESC,
        c.id
    ) AS pos,
    count(*) OVER (PARTITION BY lower(btrim(c.imei))) AS grp_count
   FROM public.chips c WHERE nullif(btrim(c.imei),'') IS NOT NULL
  )
  INSERT INTO carblock_maintenance.imei_cleanup_20261225
   (chip_id,iccid,old_imei,old_revision,old_status,old_client_id,old_reseller_id,
    original_row,keep_primary,cleared,protected,reason)
  SELECT id,iccid,imei,revision,status::text,client_id,reseller_id,
         to_jsonb(ranked),pos=1,
         pos>1 AND client_id IS NULL AND reseller_id IS NULL AND status<>'descartado',
         (client_id IS NOT NULL OR reseller_id IS NOT NULL OR status='descartado'),
         CASE WHEN pos=1 THEN 'Principal preservado pelo critério operacional'
              WHEN client_id IS NOT NULL THEN 'Preservado: vínculo de cliente'
              WHEN reseller_id IS NOT NULL THEN 'Preservado: vínculo de revendedor'
              WHEN status='descartado' THEN 'Preservado: descarte definitivo'
              ELSE 'IMEI de teste repetido limpo; chip mantido integralmente' END
    FROM ranked WHERE grp_count>1
  ORDER BY id;
  GET DIAGNOSTICS v_snap=ROW_COUNT;
  SELECT count(*) INTO v_to_clear FROM carblock_maintenance.imei_cleanup_20261225 WHERE cleared;
  SELECT count(*) INTO v_protected FROM carblock_maintenance.imei_cleanup_20261225
    WHERE NOT keep_primary AND protected;
  IF v_snap<>117 OR v_to_clear<>60 OR v_protected<>2 THEN
    RAISE EXCEPTION 'Situação dos IMEIs mudou: encontrados %, previstos 117; limpeza %/60; protegidos %/2. Nada alterado.',
       v_snap,v_to_clear,v_protected;
  END IF;
  UPDATE public.chips c
     SET imei=NULL
    FROM carblock_maintenance.imei_cleanup_20261225 b
   WHERE c.id=b.chip_id AND b.cleared
     AND c.imei=b.old_imei AND c.revision=b.old_revision
     AND c.client_id IS NOT DISTINCT FROM b.old_client_id
     AND c.reseller_id IS NOT DISTINCT FROM b.old_reseller_id
     AND c.status::text=b.old_status;
  GET DIAGNOSTICS v_cleared=ROW_COUNT;
  IF v_cleared<>v_to_clear THEN
    RAISE EXCEPTION 'Conflito de revisão ou alteração concorrente: alterados % de %. Transação cancelada.',
      v_cleared,v_to_clear;
  END IF;
  INSERT INTO public.audit_log(actor_id,action,entity_type,entity_id,before_data,after_data)
  SELECT NULL,'imei_duplicado_limpeza_aprovada','chip',b.chip_id,
    jsonb_build_object('imei',b.old_imei,'revision',b.old_revision),
    jsonb_build_object('imei',null,'origem','manutencao_tecnica_autorizada',
      'aprovacao','proprietario_do_sistema','backup','carblock_maintenance.imei_cleanup_20261225')
  FROM carblock_maintenance.imei_cleanup_20261225 b WHERE b.cleared;
  SELECT count(*) INTO v_remaining FROM (
    SELECT lower(btrim(imei)) k FROM public.chips
    WHERE nullif(btrim(imei),'') IS NOT NULL
    GROUP BY 1 HAVING count(*)>1
  ) d;
  IF v_remaining<>2 THEN
    RAISE EXCEPTION 'Verificação final diferente do previsto: % grupos restantes (esperado 2). Nada alterado.',
      v_remaining;
  END IF;
END $body$;

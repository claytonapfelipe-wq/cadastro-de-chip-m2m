-- Fluxo completo de revendedor: criacao, faixas obrigatorias, minimo,
-- chips, relancamento da competencia e concorrencia otimista.
-- Nao grava dados: a excecao final desfaz tudo.
DO $teste$
DECLARE
  u uuid := '22222222-2222-4222-8222-222222222222';
  v_id uuid; v_total integer; v_prev jsonb; v_rev int;
BEGIN
  INSERT INTO auth.users (id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
  VALUES (u,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','teste-rev@local.test','x',now(),'{"provider":"email","providers":["email"]}','{}',now(),now());
  INSERT INTO public.profiles (id,username,full_name,email,active) VALUES (u,'teste_rev','Teste Rev','teste-rev@local.test',true);
  INSERT INTO public.user_roles (user_id,role) VALUES (u,'administrador');
  PERFORM set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
  PERFORM set_config('role','authenticated',true);

  BEGIN
    PERFORM public.save_reseller(NULL,0,jsonb_build_object('name','Sem faixas','active',true,'band_cents','[]'::jsonb));
    RAISE EXCEPTION 'FALHA A: aceitou ativar sem as seis faixas';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;

  v_id := public.save_reseller(NULL,0,jsonb_build_object('name','Rev Teste','active',false,'band_cents','[]'::jsonb));
  IF v_id IS NULL THEN RAISE EXCEPTION 'FALHA B: nao criou inativo'; END IF;

  v_id := public.save_reseller(v_id,1,jsonb_build_object(
    'name','Rev Teste','active',true,
    'band_cents','[400,300,250,220,200,170]'::jsonb,
    'minimum_cents',20000,'chip_unit_cents',500));

  SELECT revision INTO v_rev FROM public.resellers WHERE id=v_id;
  IF v_rev <> 2 THEN RAISE EXCEPTION 'FALHA C: revision=% (esperado 2)', v_rev; END IF;
  IF (SELECT band_cents FROM public.resellers WHERE id=v_id) <> array[400,300,250,220,200,170] THEN
    RAISE EXCEPTION 'FALHA D: faixas gravadas erradas';
  END IF;

  v_prev := public.preview_reseller_count(v_id, 51, 10);
  IF (v_prev->>'vehicles_subtotal_cents')::int <> 20300 THEN
    RAISE EXCEPTION 'FALHA E: subtotal % (esperado 20300)', v_prev->>'vehicles_subtotal_cents';
  END IF;
  IF (v_prev->>'chips_cents')::int <> 5000 THEN
    RAISE EXCEPTION 'FALHA F: chips % (esperado 5000)', v_prev->>'chips_cents';
  END IF;
  IF (v_prev->>'total_cents')::int <> 25300 THEN
    RAISE EXCEPTION 'FALHA G: total % (esperado 25300)', v_prev->>'total_cents';
  END IF;

  v_prev := public.preview_reseller_count(v_id, 10, 0);
  IF (v_prev->>'vehicles_subtotal_cents')::int <> 20000 THEN
    RAISE EXCEPTION 'FALHA H: minimo nao aplicado: %', v_prev->>'vehicles_subtotal_cents';
  END IF;
  IF (v_prev->>'minimum_applied')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'FALHA I: flag de minimo falsa';
  END IF;

  v_total := public.save_reseller_count(v_id,'2026-12',51,10,'contagem teste');
  IF v_total <> 25300 THEN RAISE EXCEPTION 'FALHA J: total gravado %', v_total; END IF;

  v_total := public.save_reseller_count(v_id,'2026-12',100,0,NULL);
  IF (SELECT count(*) FROM public.reseller_vehicle_counts WHERE reseller_id=v_id AND competence='2026-12') <> 1 THEN
    RAISE EXCEPTION 'FALHA K: duplicou a competencia';
  END IF;
  IF v_total <> 35000 THEN RAISE EXCEPTION 'FALHA L: 100 veiculos = % (esperado 35000)', v_total; END IF;

  BEGIN
    PERFORM public.save_reseller(v_id,1,jsonb_build_object('name','Outro','active',true,'band_cents','[400,300,250,220,200,170]'::jsonb));
    RAISE EXCEPTION 'FALHA M: aceitou revisao velha';
  EXCEPTION WHEN SQLSTATE '40001' THEN NULL;
  END;

  RAISE EXCEPTION 'REVENDEDOR_FLUXO_OK (A-M: faixas obrigatorias, minimo, chips, relancamento e concorrencia)';
END $teste$;

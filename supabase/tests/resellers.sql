-- Calculo progressivo dos revendedores conferido contra src/lib/reseller-calculator.ts.
-- Nao grava dados: a excecao final desfaz tudo.
DO $teste$
DECLARE
  b integer[] := array[400,300,250,220,200,170];
  esperado integer[] := array[0,4000,20000,20300,35000,35250,60000,60220,126000,126200,186000,186170,220000];
  qtd integer[] := array[0,10,50,51,100,101,200,201,500,501,800,801,1000];
  i integer;
  obtido integer;
BEGIN
  for i in 1..array_length(qtd,1) loop
    obtido := public.reseller_vehicles_subtotal(qtd[i], b);
    if obtido <> esperado[i] then
      raise exception 'FALHA: % veiculos -> % (esperado %)', qtd[i], obtido, esperado[i];
    end if;
  end loop;

  -- crescer nunca pode reduzir o valor
  for i in 2..array_length(qtd,1) loop
    if public.reseller_vehicles_subtotal(qtd[i], b) < public.reseller_vehicles_subtotal(qtd[i-1], b) then
      raise exception 'FALHA: valor caiu de % para % veiculos', qtd[i-1], qtd[i];
    end if;
  end loop;

  -- faixas incompletas sao recusadas
  begin
    PERFORM public.reseller_vehicles_subtotal(10, array[400,300]);
    RAISE EXCEPTION 'FALHA: aceitou faixas incompletas';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;

  RAISE EXCEPTION 'REVENDEDORES_OK (13 pontos progressivos, monotonia e validacao de faixas)';
END $teste$;

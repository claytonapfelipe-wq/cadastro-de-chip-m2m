-- Correção de nomes no cadastro, autorizada pelo dono em 07/12/2026.
--
-- "Vodaforne" era erro de digitação de "Vodafone" (9 chips vinculados).
-- Também padroniza maiúsculas e corrige o nome do fornecedor Rastro Alerta.
--
-- A renomeação é segura: o vínculo é por id, então chips e fornecedores
-- continuam apontando para a mesma operadora. Nenhum chip perde vínculo.
--
-- A operadora fictícia "teste chip" (sem chips e sem vínculo) não é apagada
-- porque o gatilho no_physical_delete protege a tabela: ela é inativada pela
-- RPC set_carrier_active, que é o caminho previsto pelo sistema.

UPDATE public.carriers SET name = 'Vodafone'      WHERE name = 'Vodaforne';
UPDATE public.carriers SET name = 'Connect 4.0'   WHERE name = 'connect 4.0';
UPDATE public.carriers SET name = 'Vivo PVT'      WHERE name = 'vivo PVT';
UPDATE public.carriers SET name = 'Vivo Federal'  WHERE name = 'vivo federal';
UPDATE public.carriers SET name = 'Tim Federal'   WHERE name = 'Tim federal';
UPDATE public.carriers SET name = 'Claro Federal' WHERE name = 'Claro federal';
UPDATE public.carriers SET name = 'Links Field'   WHERE name = 'links field';

UPDATE public.suppliers SET company_name = 'Rastro Alerta' WHERE company_name = 'Rastro Alert';
UPDATE public.suppliers SET company_name = 'Hinova Arya'   WHERE company_name = 'HINOVA ARYA';

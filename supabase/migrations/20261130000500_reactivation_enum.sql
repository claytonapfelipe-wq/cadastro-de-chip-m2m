-- Aplicar e confirmar esta migração antes da próxima (novo valor de enum).
ALTER TYPE public.chip_status ADD VALUE IF NOT EXISTS 'reativacao_solicitada';
-- Estado administrativo reservado; a transição operacional exige validação própria.
ALTER TYPE public.chip_status ADD VALUE IF NOT EXISTS 'inativo';

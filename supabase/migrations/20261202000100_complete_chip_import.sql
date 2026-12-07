-- CarBlock Rastreadores | Cadastro de Chips M2M
-- Proposta de migração estrutural consolidada para qa/bloco-b-titularidade.
-- NÃO APLICAR EM PRODUÇÃO. Revisar o schema real e a ordem das versões em QA.
-- Base esperada: migrações 001 a 009 já aplicadas em QA; não as reaplica.
-- O executor de migrações deve aplicar este arquivo em uma transação única.
-- As RPCs de staging, validação, confirmação e processamento são uma etapa posterior.

BEGIN;

-- 1. Pré-condições: falhar antes de alterar o schema se a base for incompatível.
DO $preflight$
DECLARE
    v_missing text;
BEGIN
    IF to_regclass('public.chips') IS NULL
       OR to_regclass('public.import_batches') IS NULL
       OR to_regclass('auth.users') IS NULL THEN
        RAISE EXCEPTION 'Base incompatível: chips, import_batches ou auth.users ausente.';
    END IF;

    SELECT string_agg(r.table_name || '.' || r.column_name, ', ' ORDER BY r.table_name, r.column_name)
      INTO v_missing
      FROM (VALUES
        ('chips', 'id'),
        ('chips', 'purchase_date'),
        ('chips', 'activation_date'),
        ('chips', 'activation_deadline'),
        ('chips', 'cancellation_sent_at'),
        ('chips', 'cancellation_effective_at'),
        ('chips', 'reactivation_requested_at'),
        ('chips', 'reactivation_date'),
        ('chips', 'activation_deadline_override'),
        ('chips', 'vehicle_model'),
        ('chips', 'vehicle_plate'),
        ('chips', 'status'),
        ('import_batches', 'id'),
        ('import_batches', 'actor_id')
      ) AS r(table_name, column_name)
     WHERE NOT EXISTS (
        SELECT 1 FROM information_schema.columns c
         WHERE c.table_schema = 'public'
           AND c.table_name = r.table_name
           AND c.column_name = r.column_name
     );
    IF v_missing IS NOT NULL THEN
        RAISE EXCEPTION 'Base incompatível; colunas ausentes: %', v_missing;
    END IF;

    IF EXISTS (
        SELECT 1 FROM (VALUES
            ('chips', 'id', 'uuid'),
            ('chips', 'purchase_date', 'date'),
            ('chips', 'activation_date', 'date'),
            ('chips', 'activation_deadline', 'date'),
            ('chips', 'activation_deadline_override', 'date'),
            ('chips', 'reactivation_requested_at', 'timestamp with time zone'),
            ('chips', 'reactivation_date', 'date'),
            ('import_batches', 'actor_id', 'uuid')
        ) AS r(table_name, column_name, data_type)
        JOIN information_schema.columns c
          ON c.table_schema = 'public' AND c.table_name = r.table_name
         AND c.column_name = r.column_name
        WHERE c.data_type <> r.data_type
    ) THEN
        RAISE EXCEPTION 'Base incompatível: tipo de coluna diferente do esperado.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns c
        WHERE c.table_schema = 'public' AND c.table_name = 'chips'
          AND c.column_name = 'activation_deadline' AND c.is_generated <> 'NEVER'
    ) THEN
        RAISE EXCEPTION 'A alteração do limite de ativação da migração 008 ainda não foi aplicada.';
    END IF;

    IF to_regprocedure('public.is_active_user(uuid)') IS NULL
       OR to_regprocedure('public.is_active_admin(uuid)') IS NULL
       OR to_regprocedure('public.update_updated_at_column()') IS NULL
       OR to_regprocedure('public.audit_log_append_only()') IS NULL THEN
        RAISE EXCEPTION 'Funções de segurança ou de trigger esperadas não encontradas.';
    END IF;
END;
$preflight$;

-- 2. Cabeçalho da importação: uma identificação por arquivo/sessão, até 8.000 registros.
-- Totais são calculados pelo backend, nunca aceitos como contadores enviados pelo cliente.
-- Duplicados fazem parte de processed_rows, mas não de error_rows ou success_rows.
CREATE TABLE public.chip_imports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    file_name text NOT NULL CHECK (length(btrim(file_name)) BETWEEN 1 AND 255),
    file_format text NOT NULL CHECK (file_format IN ('xlsx', 'xls', 'csv')),
    file_hash text NOT NULL CHECK (file_hash ~ '^[0-9A-Fa-f]{64}$'),
    allow_duplicate_lines boolean NOT NULL DEFAULT false,
    column_mapping jsonb NOT NULL DEFAULT '{}'::jsonb
        CHECK (jsonb_typeof(column_mapping) = 'object'),
    status text NOT NULL DEFAULT 'rascunho' CHECK (status IN (
        'rascunho', 'validando', 'pronto', 'processando',
        'concluido', 'concluido_com_erros', 'falhou', 'cancelado'
    )),
    total_rows integer NOT NULL CHECK (total_rows BETWEEN 1 AND 8000),
    validated_rows integer NOT NULL DEFAULT 0 CHECK (validated_rows >= 0),
    valid_rows integer NOT NULL DEFAULT 0 CHECK (valid_rows >= 0),
    invalid_rows integer NOT NULL DEFAULT 0 CHECK (invalid_rows >= 0),
    processed_rows integer NOT NULL DEFAULT 0 CHECK (processed_rows >= 0),
    success_rows integer NOT NULL DEFAULT 0 CHECK (success_rows >= 0),
    error_rows integer NOT NULL DEFAULT 0 CHECK (error_rows >= 0),
    duplicate_rows integer NOT NULL DEFAULT 0 CHECK (duplicate_rows >= 0),
    error_message text,
    created_at timestamptz NOT NULL DEFAULT now(),
    validated_at timestamptz,
    confirmed_at timestamptz,
    started_at timestamptz,
    finished_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now(),
    -- Chave composta para garantir que o lote pertence ao mesmo ator do cabeçalho.
    CONSTRAINT chip_imports_id_actor_key UNIQUE (id, actor_id),
    CONSTRAINT chip_imports_validation_totals CHECK (
        valid_rows + invalid_rows = validated_rows AND validated_rows <= total_rows
    ),
    CONSTRAINT chip_imports_processing_totals CHECK (
        success_rows + error_rows + duplicate_rows = processed_rows
        AND processed_rows <= validated_rows AND success_rows <= valid_rows
    ),
    CONSTRAINT chip_imports_ready_complete CHECK (
        status NOT IN ('pronto', 'processando', 'concluido', 'concluido_com_erros')
        OR (validated_rows = total_rows AND validated_at IS NOT NULL)
    ),
    CONSTRAINT chip_imports_confirmed CHECK (
        status NOT IN ('processando', 'concluido', 'concluido_com_erros')
        OR (confirmed_at IS NOT NULL AND started_at IS NOT NULL)
    ),
    CONSTRAINT chip_imports_terminal CHECK (
        status NOT IN ('concluido', 'concluido_com_erros', 'falhou', 'cancelado')
        OR finished_at IS NOT NULL
    ),
    CONSTRAINT chip_imports_completed_totals CHECK (
        (status <> 'concluido' OR success_rows = total_rows)
        AND (status <> 'concluido_com_erros' OR (
            processed_rows = total_rows AND error_rows + duplicate_rows > 0
        ))
    )
);

-- 3. Staging e resultado por registro.
-- row_number = número original na planilha; record_number = sequência de dados (1..8000).
-- batch_number é derivado da sequência: cada grupo contém no máximo 200 posições.
-- Não persistir credenciais, senhas ou colunas desnecessárias em raw_data.
CREATE TABLE public.chip_import_rows (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    import_id uuid NOT NULL REFERENCES public.chip_imports(id) ON DELETE RESTRICT,
    row_number integer NOT NULL CHECK (row_number >= 1),
    record_number integer NOT NULL CHECK (record_number BETWEEN 1 AND 8000),
    batch_number integer GENERATED ALWAYS AS (((record_number - 1) / 200) + 1) STORED,
    raw_data jsonb NOT NULL CHECK (jsonb_typeof(raw_data) = 'object'),
    normalized_data jsonb CHECK (normalized_data IS NULL OR jsonb_typeof(normalized_data) = 'object'),
    validation_status text NOT NULL DEFAULT 'pendente'
        CHECK (validation_status IN ('pendente', 'valido', 'invalido')),
    -- Estado do processamento, independente da validação original.
    status text NOT NULL DEFAULT 'pendente'
        CHECK (status IN ('pendente', 'importado', 'erro', 'duplicado')),
    validation_errors jsonb NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(validation_errors) = 'array'),
    validation_warnings jsonb NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(validation_warnings) = 'array'),
    processing_error text,
    chip_id uuid,
    processed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chip_import_rows_unique_record UNIQUE (import_id, record_number),
    CONSTRAINT chip_import_rows_unique_row UNIQUE (import_id, row_number),
    CONSTRAINT chip_import_rows_valid_payload CHECK (
        validation_status <> 'valido'
        OR (normalized_data IS NOT NULL AND validation_errors = '[]'::jsonb)
    ),
    CONSTRAINT chip_import_rows_invalid_reason CHECK (
        validation_status <> 'invalido' OR jsonb_array_length(validation_errors) > 0
    ),
    CONSTRAINT chip_import_rows_processing_state CHECK (
        (status = 'pendente' AND processed_at IS NULL AND chip_id IS NULL AND processing_error IS NULL)
        OR (status = 'importado' AND processed_at IS NOT NULL AND chip_id IS NOT NULL
            AND validation_status = 'valido' AND processing_error IS NULL)
        OR (status IN ('erro', 'duplicado') AND processed_at IS NOT NULL AND chip_id IS NULL
            AND validation_status <> 'pendente' AND length(btrim(coalesce(processing_error, ''))) > 0)
    )
);

-- 4. Novos campos do estoque. Não recriar purchase_date, activation_date,
-- cancellation_*, reactivation_*, activation_deadline_override, vehicle_model ou vehicle_plate.
-- A origem dos registros preexistentes é desconhecida: marcar como legado sem UPDATE em massa.
ALTER TABLE public.chips
    ADD COLUMN plan_name text,
    ADD COLUMN negotiated_value numeric(12,2),
    ADD COLUMN apn text,
    ADD COLUMN record_source text NOT NULL DEFAULT 'legado',
    ADD COLUMN import_id uuid,
    ADD COLUMN import_row_number integer;

-- O default futuro é manual. O importador novo deve preencher a origem no INSERT.
-- NÃO liberar o importador antigo sem adaptá-lo: ele usaria o default manual.
ALTER TABLE public.chips ALTER COLUMN record_source SET DEFAULT 'manual';

ALTER TABLE public.chips
    ADD CONSTRAINT chips_plan_name_length CHECK (plan_name IS NULL OR length(btrim(plan_name)) BETWEEN 1 AND 150),
    ADD CONSTRAINT chips_negotiated_value_valid CHECK (
        negotiated_value >= 0 AND negotiated_value <> 'NaN'::numeric
    ),
    ADD CONSTRAINT chips_apn_length CHECK (apn IS NULL OR length(btrim(apn)) BETWEEN 1 AND 253),
    ADD CONSTRAINT chips_record_source_valid CHECK (record_source IN ('manual', 'importacao', 'legado')),
    ADD CONSTRAINT chips_import_origin_valid CHECK (
        (record_source = 'importacao' AND import_id IS NOT NULL
            AND import_row_number IS NOT NULL AND import_row_number >= 1)
        OR (record_source IN ('manual', 'legado') AND import_id IS NULL AND import_row_number IS NULL)
    ),
    ADD CONSTRAINT chips_import_row_fk FOREIGN KEY (import_id, import_row_number)
        REFERENCES public.chip_import_rows(import_id, row_number) ON DELETE RESTRICT,
    ADD CONSTRAINT chips_import_row_key UNIQUE (import_id, import_row_number),
    ADD CONSTRAINT chips_id_import_origin_key UNIQUE (id, import_id, import_row_number);

-- FK inversa composta: um resultado não pode apontar para um chip de outra importação/linha.
-- Ordem de escrita: staging -> INSERT chip com origem -> registrar resultado da linha.
ALTER TABLE public.chip_import_rows
    ADD CONSTRAINT chip_import_rows_chip_origin_fk
        FOREIGN KEY (chip_id, import_id, row_number)
        REFERENCES public.chips(id, import_id, import_row_number) ON DELETE RESTRICT;

-- 5. Reaproveitar import_batches. Os lotes históricos continuam com os dois campos nulos.
-- Preservar chave primária, request_hash, result, grants, RLS e RPCs preexistentes.
ALTER TABLE public.import_batches
    ADD COLUMN import_id uuid,
    ADD COLUMN batch_number integer,
    ADD CONSTRAINT import_batches_number_valid CHECK (batch_number BETWEEN 1 AND 40),
    ADD CONSTRAINT import_batches_parent_valid CHECK (
        (import_id IS NULL AND batch_number IS NULL)
        OR (import_id IS NOT NULL AND batch_number IS NOT NULL AND actor_id IS NOT NULL)
    ),
    ADD CONSTRAINT import_batches_parent_actor_fk FOREIGN KEY (import_id, actor_id)
        REFERENCES public.chip_imports(id, actor_id) ON DELETE RESTRICT,
    ADD CONSTRAINT import_batches_unique_number UNIQUE (import_id, batch_number);

-- 6. Índices. As constraints UNIQUE anteriores já criam seus índices.
-- A chave chips_import_row_key também cobre filtros por import_id.
CREATE INDEX chip_imports_actor_created_idx ON public.chip_imports(actor_id, created_at DESC);
CREATE INDEX chip_imports_file_hash_idx ON public.chip_imports(file_hash);
CREATE INDEX chip_imports_status_created_idx ON public.chip_imports(status, created_at DESC);
CREATE INDEX chip_import_rows_batch_status_idx ON public.chip_import_rows(import_id, batch_number, status, record_number);
CREATE INDEX chip_import_rows_validation_idx ON public.chip_import_rows(import_id, validation_status, record_number);
CREATE INDEX chip_import_rows_chip_idx ON public.chip_import_rows(chip_id) WHERE chip_id IS NOT NULL;
CREATE INDEX chips_record_source_idx ON public.chips(record_source);

-- 7. Proteções adicionais. Funções de trigger SECURITY INVOKER, com nomes qualificados.
-- Escrita futura apenas por RPCs autorizadas; estes triggers não substituem autorização.
CREATE FUNCTION public.guard_chip_import_header() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $fn$
DECLARE
    v_count integer;
    v_validated integer;
    v_valid integer;
    v_invalid integer;
    v_processed integer;
    v_success integer;
    v_errors integer;
    v_duplicates integer;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'rascunho' OR NEW.validated_rows <> 0
           OR NEW.processed_rows <> 0 OR NEW.confirmed_at IS NOT NULL
           OR NEW.started_at IS NOT NULL OR NEW.finished_at IS NOT NULL THEN
            RAISE EXCEPTION 'Uma importação deve começar como rascunho, sem resultados.' USING ERRCODE = '22023';
        END IF;
        RETURN NEW;
    END IF;
    IF OLD.status IN ('concluido', 'concluido_com_erros', 'falhou', 'cancelado') THEN
        RAISE EXCEPTION 'Importação finalizada: registro imutável.' USING ERRCODE = '22023';
    END IF;
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.actor_id IS DISTINCT FROM OLD.actor_id
       OR NEW.total_rows IS DISTINCT FROM OLD.total_rows
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'Identificação, autor e total da importação são imutáveis.' USING ERRCODE = '22023';
    END IF;
    IF OLD.confirmed_at IS NOT NULL AND (
        NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at
        OR NEW.file_name IS DISTINCT FROM OLD.file_name
        OR NEW.file_format IS DISTINCT FROM OLD.file_format
        OR NEW.file_hash IS DISTINCT FROM OLD.file_hash
        OR NEW.column_mapping IS DISTINCT FROM OLD.column_mapping
        OR NEW.allow_duplicate_lines IS DISTINCT FROM OLD.allow_duplicate_lines
        OR NEW.validated_rows IS DISTINCT FROM OLD.validated_rows
        OR NEW.valid_rows IS DISTINCT FROM OLD.valid_rows
        OR NEW.invalid_rows IS DISTINCT FROM OLD.invalid_rows
        OR NEW.validated_at IS DISTINCT FROM OLD.validated_at
        OR NEW.started_at IS DISTINCT FROM OLD.started_at
    ) THEN
        RAISE EXCEPTION 'Não altere o conteúdo de uma importação confirmada.' USING ERRCODE = '22023';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
        (OLD.status = 'rascunho' AND NEW.status IN ('validando', 'cancelado', 'falhou'))
        OR (OLD.status = 'validando' AND NEW.status IN ('rascunho', 'pronto', 'cancelado', 'falhou'))
        OR (OLD.status = 'pronto' AND NEW.status IN ('rascunho', 'validando', 'processando', 'cancelado', 'falhou'))
        OR (OLD.status = 'processando' AND NEW.status IN ('concluido', 'concluido_com_erros', 'falhou'))
    ) THEN
        RAISE EXCEPTION 'Transição de importação inválida.' USING ERRCODE = '22023';
    END IF;
    -- Uma confirmação deve ser parte da transição pronto -> processando.
    IF OLD.confirmed_at IS NULL AND NEW.confirmed_at IS NOT NULL
       AND NOT (OLD.status = 'pronto' AND NEW.status = 'processando') THEN
        RAISE EXCEPTION 'Confirmação fora da transição autorizada.' USING ERRCODE = '22023';
    END IF;
    IF OLD.status = 'processando' AND NEW.processed_rows < OLD.processed_rows THEN
        RAISE EXCEPTION 'O progresso da importação não pode retroceder.' USING ERRCODE = '22023';
    END IF;
    -- Na transição para a prévia/confirmada/finalizada, conferir os totais reais.
    -- A sequência única limitada a 1..total_rows garante que não haja posições faltantes.
    IF NEW.status IN ('pronto', 'processando', 'concluido', 'concluido_com_erros') THEN
        SELECT count(*),
               count(*) FILTER (WHERE validation_status <> 'pendente'),
               count(*) FILTER (WHERE validation_status = 'valido'),
               count(*) FILTER (WHERE validation_status = 'invalido'),
               count(*) FILTER (WHERE status <> 'pendente'),
               count(*) FILTER (WHERE status = 'importado'),
               count(*) FILTER (WHERE status = 'erro'),
               count(*) FILTER (WHERE status = 'duplicado')
          INTO v_count, v_validated, v_valid, v_invalid,
               v_processed, v_success, v_errors, v_duplicates
          FROM public.chip_import_rows WHERE import_id = NEW.id;
        IF v_count <> NEW.total_rows OR v_validated <> NEW.validated_rows
           OR v_valid <> NEW.valid_rows OR v_invalid <> NEW.invalid_rows
           OR v_processed <> NEW.processed_rows OR v_success <> NEW.success_rows
           OR v_errors <> NEW.error_rows OR v_duplicates <> NEW.duplicate_rows THEN
            RAISE EXCEPTION 'Totais da importação não correspondem às linhas registradas.' USING ERRCODE = '22023';
        END IF;
    END IF;
    RETURN NEW;
END;
$fn$;

CREATE FUNCTION public.guard_chip_import_row() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $fn$
DECLARE
    v_parent public.chip_imports%ROWTYPE;
BEGIN
    -- Serializa alterações concorrentes da mesma importação.
    SELECT * INTO v_parent FROM public.chip_imports WHERE id = NEW.import_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Importação não encontrada.' USING ERRCODE = '23503';
    END IF;
    IF NEW.record_number > v_parent.total_rows THEN
        RAISE EXCEPTION 'Registro excede o total declarado da importação.' USING ERRCODE = '22023';
    END IF;
    IF TG_OP = 'INSERT' THEN
        IF v_parent.status <> 'rascunho' OR NEW.status <> 'pendente'
           OR NEW.validation_status <> 'pendente' THEN
            RAISE EXCEPTION 'Novas linhas só podem ser incluídas no rascunho.' USING ERRCODE = '22023';
        END IF;
    ELSE
        IF NEW.id IS DISTINCT FROM OLD.id OR NEW.import_id IS DISTINCT FROM OLD.import_id
           OR NEW.record_number IS DISTINCT FROM OLD.record_number OR NEW.row_number IS DISTINCT FROM OLD.row_number
           OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
            RAISE EXCEPTION 'Identidade da linha de importação é imutável.' USING ERRCODE = '22023';
        END IF;
        IF OLD.status <> 'pendente' THEN
            RAISE EXCEPTION 'Linha já processada: resultado imutável.' USING ERRCODE = '22023';
        END IF;
        IF v_parent.status = 'processando' THEN
            IF NEW.raw_data IS DISTINCT FROM OLD.raw_data
               OR NEW.normalized_data IS DISTINCT FROM OLD.normalized_data
               OR NEW.validation_status IS DISTINCT FROM OLD.validation_status
               OR NEW.validation_errors IS DISTINCT FROM OLD.validation_errors
               OR NEW.validation_warnings IS DISTINCT FROM OLD.validation_warnings THEN
                RAISE EXCEPTION 'Não altere a prévia depois da confirmação.' USING ERRCODE = '22023';
            END IF;
        ELSIF v_parent.status IN ('rascunho', 'validando') THEN
            IF NEW.status <> 'pendente' THEN
                RAISE EXCEPTION 'Confirme a importação antes do processamento.' USING ERRCODE = '22023';
            END IF;
        ELSE
            RAISE EXCEPTION 'A situação atual não permite alterar linhas.' USING ERRCODE = '22023';
        END IF;
    END IF;
    RETURN NEW;
END;
$fn$;

CREATE FUNCTION public.guard_chip_import_batch() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $fn$
DECLARE
    v_total integer;
    v_status text;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD.import_id IS NOT NULL AND (
            NEW.import_id IS DISTINCT FROM OLD.import_id
            OR NEW.batch_number IS DISTINCT FROM OLD.batch_number
            OR NEW.actor_id IS DISTINCT FROM OLD.actor_id
        ) THEN
            RAISE EXCEPTION 'Identificação do lote vinculado é imutável.' USING ERRCODE = '22023';
        END IF;
    END IF;
    -- Compatibilidade: import_batches sem vínculo continua seguindo a lógica legada.
    IF NEW.import_id IS NULL THEN RETURN NEW; END IF;
    SELECT total_rows, status INTO v_total, v_status
      FROM public.chip_imports WHERE id = NEW.import_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Importação não encontrada.' USING ERRCODE = '23503';
    END IF;
    IF v_status <> 'processando' OR NEW.batch_number IS NULL
       OR NEW.batch_number NOT BETWEEN 1 AND ((v_total + 199) / 200) THEN
        RAISE EXCEPTION 'Lote fora da importação confirmada ou do intervalo permitido.' USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
END;
$fn$;

CREATE FUNCTION public.guard_chip_record_source() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $fn$
DECLARE
    v_parent_status text;
    v_validation_status text;
    v_row_status text;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.record_source IS DISTINCT FROM OLD.record_source
           OR NEW.import_id IS DISTINCT FROM OLD.import_id
           OR NEW.import_row_number IS DISTINCT FROM OLD.import_row_number THEN
            RAISE EXCEPTION 'A origem do cadastro do chip é imutável.' USING ERRCODE = '22023';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.record_source = 'importacao' THEN
        SELECT status INTO v_parent_status FROM public.chip_imports WHERE id = NEW.import_id FOR UPDATE;
        IF NOT FOUND OR v_parent_status <> 'processando' THEN
            RAISE EXCEPTION 'O chip deve pertencer a uma importação confirmada.' USING ERRCODE = '22023';
        END IF;
        SELECT validation_status, status INTO v_validation_status, v_row_status
          FROM public.chip_import_rows WHERE import_id = NEW.import_id AND row_number = NEW.import_row_number;
        IF NOT FOUND OR v_validation_status <> 'valido' OR v_row_status <> 'pendente' THEN
            RAISE EXCEPTION 'A linha de origem não está válida e pendente.' USING ERRCODE = '22023';
        END IF;
    ELSIF NEW.record_source = 'legado' THEN
        RAISE EXCEPTION 'Origem legado reservada aos registros anteriores.' USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
END;
$fn$;

-- Funções internas de trigger não são RPCs públicas.
REVOKE ALL ON FUNCTION public.guard_chip_import_header() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_chip_import_row() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_chip_import_batch() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_chip_record_source() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER chip_imports_guard BEFORE INSERT OR UPDATE ON public.chip_imports
    FOR EACH ROW EXECUTE FUNCTION public.guard_chip_import_header();
CREATE TRIGGER chip_import_rows_guard BEFORE INSERT OR UPDATE ON public.chip_import_rows
    FOR EACH ROW EXECUTE FUNCTION public.guard_chip_import_row();
CREATE TRIGGER import_batches_parent_guard BEFORE INSERT OR UPDATE OF import_id, batch_number, actor_id
    ON public.import_batches FOR EACH ROW EXECUTE FUNCTION public.guard_chip_import_batch();
CREATE TRIGGER chips_record_source_guard BEFORE INSERT OR UPDATE OF record_source, import_id, import_row_number
    ON public.chips FOR EACH ROW EXECUTE FUNCTION public.guard_chip_record_source();

-- 8. Reutilizar triggers padrão do projeto; não substituir os triggers existentes de chips/import_batches.
CREATE TRIGGER chip_imports_updated_at BEFORE UPDATE ON public.chip_imports
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER chip_import_rows_updated_at BEFORE UPDATE ON public.chip_import_rows
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER chip_imports_no_delete BEFORE DELETE ON public.chip_imports
    FOR EACH ROW EXECUTE FUNCTION public.audit_log_append_only();
CREATE TRIGGER chip_import_rows_no_delete BEFORE DELETE ON public.chip_import_rows
    FOR EACH ROW EXECUTE FUNCTION public.audit_log_append_only();

CREATE TRIGGER chip_imports_no_truncate BEFORE TRUNCATE ON public.chip_imports
    FOR EACH STATEMENT EXECUTE FUNCTION public.audit_log_append_only();
CREATE TRIGGER chip_import_rows_no_truncate BEFORE TRUNCATE ON public.chip_import_rows
    FOR EACH STATEMENT EXECUTE FUNCTION public.audit_log_append_only();

-- 9. RLS: leitura apenas pelo próprio usuário ativo ou por administrador ativo.
-- Não conceder INSERT/UPDATE/DELETE/TRUNCATE ao cliente; novas RPCs farão as escritas.
ALTER TABLE public.chip_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chip_import_rows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.chip_imports, public.chip_import_rows FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.chip_imports, public.chip_import_rows TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.chip_imports, public.chip_import_rows TO service_role;

CREATE POLICY chip_imports_read ON public.chip_imports FOR SELECT TO authenticated
    USING (public.is_active_user((SELECT auth.uid())) AND (
        actor_id = (SELECT auth.uid()) OR public.is_active_admin((SELECT auth.uid()))
    ));
CREATE POLICY chip_import_rows_read ON public.chip_import_rows FOR SELECT TO authenticated
    USING (public.is_active_user((SELECT auth.uid())) AND EXISTS (
        SELECT 1 FROM public.chip_imports i WHERE i.id = chip_import_rows.import_id
          AND (i.actor_id = (SELECT auth.uid()) OR public.is_active_admin((SELECT auth.uid())))
    ));

-- 10. Consolidar contadores reais; chamada interna ao final de cada lote.
CREATE FUNCTION public.refresh_chip_import_totals(p_import_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $fn$
BEGIN
    PERFORM 1 FROM public.chip_imports WHERE id = p_import_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Importação não encontrada.'; END IF;
    UPDATE public.chip_imports i SET
        validated_rows = r.validated,
        valid_rows = r.valid,
        invalid_rows = r.invalid,
        processed_rows = r.processed,
        success_rows = r.success,
        error_rows = r.errors,
        duplicate_rows = r.duplicates
    FROM (
        SELECT count(*) FILTER (WHERE validation_status <> 'pendente')::integer AS validated,
               count(*) FILTER (WHERE validation_status = 'valido')::integer AS valid,
               count(*) FILTER (WHERE validation_status = 'invalido')::integer AS invalid,
               count(*) FILTER (WHERE status <> 'pendente')::integer AS processed,
               count(*) FILTER (WHERE status = 'importado')::integer AS success,
               count(*) FILTER (WHERE status = 'erro')::integer AS errors,
               count(*) FILTER (WHERE status = 'duplicado')::integer AS duplicates
        FROM public.chip_import_rows WHERE import_id = p_import_id
    ) r WHERE i.id = p_import_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.refresh_chip_import_totals(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_chip_import_totals(uuid) TO service_role;

-- 11. Documentação persistente do schema.
COMMENT ON TABLE public.chip_imports IS 'Cabeçalho de importação de chips (máximo 8000 registros), autor, prévia e totais.';
COMMENT ON TABLE public.chip_import_rows IS 'Staging e resultado individual de cada registro; lotes derivados de 200 posições.';
COMMENT ON COLUMN public.chip_import_rows.row_number IS 'Número da linha no arquivo original, incluindo deslocamento do cabeçalho.';
COMMENT ON COLUMN public.chip_import_rows.record_number IS 'Sequência contínua de registros de dados, de 1 até total_rows.';
COMMENT ON COLUMN public.chip_import_rows.batch_number IS 'Lote calculado por floor((record_number-1)/200)+1.';
COMMENT ON COLUMN public.chip_import_rows.raw_data IS 'Dados originais estritamente necessários; excluir segredos e colunas sem finalidade.';
COMMENT ON COLUMN public.chip_import_rows.validation_status IS 'Resultado da prévia, preservado após confirmação.';
COMMENT ON COLUMN public.chip_import_rows.status IS 'Resultado definitivo do processamento, separado da validação.';
COMMENT ON COLUMN public.chips.plan_name IS 'Nome do plano comercial informado para a linha.';
COMMENT ON COLUMN public.chips.negotiated_value IS 'Valor negociado em BRL; periodicidade depende da regra comercial.';
COMMENT ON COLUMN public.chips.apn IS 'Nome do ponto de acesso; não armazenar credenciais nesta coluna.';
COMMENT ON COLUMN public.chips.record_source IS 'Origem imutável: manual, importacao ou legado (origem histórica não comprovada).';
COMMENT ON COLUMN public.chips.import_id IS 'Importação responsável pela criação do chip, quando aplicável.';
COMMENT ON COLUMN public.chips.import_row_number IS 'Número original da linha importada; referência composta ao staging.';
COMMENT ON COLUMN public.import_batches.import_id IS 'Identificador da importação geral; NULL para lotes legados.';
COMMENT ON COLUMN public.import_batches.batch_number IS 'Número sequencial do lote, de 1 a 40, quando vinculado à importação geral.';

-- CONTRATO PARA A ETAPA DE RPCs (não implementada nesta migração estrutural):
-- 1. Criar cabeçalho com auth.uid(), total_rows e mapeamento; nunca confiar no ator informado pelo cliente.
-- 2. Receber até 200 registros por chamada e validar posições únicas/contíguas, total e tamanho do payload.
-- 3. Validar em lote; recalcular contadores no servidor. Confirmar somente se existirem exatamente
--    total_rows linhas com record_number de 1 a total_rows e nenhuma validação pendente.
-- 4. Bloquear o cabeçalho antes de qualquer escrita de lote; usar a chave (import_id,batch_number)
--    e o mecanismo preexistente de idempotência. Em caso de desconexão, consultar o resultado.
-- 5. Processar no máximo 200 posições por transação. Cada linha em bloco BEGIN/EXCEPTION;
--    INSERT com a origem já preenchida, vínculo e histórico na mesma subtransação.
--    Erros esperados de dados não abortam as demais linhas; falhas sistêmicas abortam o lote.
-- 6. Revalidar fornecedor, operadora, cliente, ICCID, duplicidade MSISDN, datas e situação no INSERT.
--    Não inventar datas operacionais nem contornar validate_chip/chip_action.
-- 7. Marcar linhas inválidas/duplicadas como resultados finais e consolidar contadores reais.
--    Só finalizar quando todas as posições tiverem resultado; falhas transitórias permanecem processando.
-- 8. Adaptar save_chip, import_chips, preview_import_rows, auditoria, exportações e frontend.
--    Bloquear ou adaptar o importador legado antes da liberação; ele não preenche a origem nova.
-- 9. Testar em QA as políticas, triggers, constraints, concorrência, 8000 linhas, 40 lotes e retomada.

COMMIT;

-- Inventário privado, somente leitura. Executar com papel autorizado a ler todos os registros.
-- Não publicar resultados em logs ou artefatos de repositório público.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';
SELECT current_setting('server_version') AS postgres_version;
SELECT n.nspname AS schema, c.relname AS tabela, c.relrowsecurity AS rls, c.relforcerowsecurity AS rls_forcada,
 ((xpath('/table/row/n/text()',query_to_xml(format('SELECT count(*) AS n FROM %I.%I',n.nspname,c.relname),true,false,'')))[1]::text)::bigint AS registros_visiveis
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind IN ('r','p') ORDER BY c.relname;
SELECT table_name,column_name,data_type,udt_name,is_nullable,is_generated
FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position;
SELECT t.typname,e.enumlabel,e.enumsortorder FROM pg_type t JOIN pg_enum e ON e.enumtypid=t.oid
JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' ORDER BY t.typname,e.enumsortorder;
SELECT p.proname,pg_get_function_identity_arguments(p.oid) AS argumentos,p.prosecdef AS security_definer,
has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' ORDER BY p.proname,argumentos;
SELECT c.relname AS tabela,t.tgname,f.proname AS funcao,t.tgenabled,t.tgtype
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
JOIN pg_proc f ON f.oid=t.tgfoid WHERE n.nspname='public' AND NOT t.tgisinternal ORDER BY c.relname,t.tgname;
SELECT tablename,policyname,permissive,roles,cmd,qual,with_check
FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname;
SELECT to_regclass('supabase_migrations.schema_migrations') IS NOT NULL AS controle_disponivel;
SELECT CASE WHEN to_regclass('supabase_migrations.schema_migrations') IS NOT NULL
THEN query_to_xml('SELECT version FROM supabase_migrations.schema_migrations ORDER BY version',true,false,'')
ELSE NULL END AS versoes_aplicadas;
ROLLBACK;

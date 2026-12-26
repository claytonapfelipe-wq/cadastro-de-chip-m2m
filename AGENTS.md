<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Architecture rules
- Privileged logic lives in `src/lib/api/core.server.ts` (takes Supabase clients as args so integration tests can call it); `app.functions.ts` only wraps it in `createServerFn`. Why: testable without HTTP, and `src/server/**` is blocked by import protection.
- Profiles/roles/audit are written only by server code with the service role; `authenticated` has SELECT only, filtered by RLS. Why: users must never edit their own role or status.
- Every privileged server op re-checks `is_active_admin` via the caller's RLS client; deactivation also bans the auth user. Why: never trust client state or user_metadata.
- `audit_log` is append-only (triggers + revoked UPDATE/DELETE). Why: tamper-proof history.
- Permissions per role are declared in `PERMISSIONS` in `src/lib/user-rules.ts`; add future operational permissions there.
- Dates are stored as timestamptz and shown via `formatDateTimeBR` (America/Sao_Paulo).
- Supplier/carrier writes go only through SECURITY DEFINER RPCs (`save_supplier`, `set_supplier_active`, `create_carrier`) called with the caller's JWT client; actor = `auth.uid()` and the audit row is written in the same transaction. Why: atomic, no actor forgery, no trust in the frontend.
- Business tables have no physical delete (trigger `no_physical_delete`); use `active`. Why: history must stay intact.
- Non-user audit entries use `audit_log.entity_type`/`entity_id`; `target_user_id` is only for users. Why: never mix record IDs with user IDs.
- Carrier names are unique by `normalize_name()` (lower + collapsed spaces), mirrored by `normalizeName` in `src/lib/supplier-rules.ts`. Why: one rule in DB and UI.
- Tests that must persist business rows run as a rolled-back transaction (`supabase/tests/etapa2.sql`, ends with RAISE ETAPA2_OK). Why: no fake records and audit is undeletable.
- Chip writes use caller-JWT RPCs with row revision locks and line advisory locks; tables are read-only to authenticated users. Why: transitions, duplicate confirmation and concurrent writes cannot bypass transactional auditing.
- Chip-specific history stores author display names and complete snapshots, readable by active operational users; global audit remains admin-only. Why: expose operational history without widening profile or global-audit access.
- Chip purchase/activation are local dates; event timestamps use the existing São Paulo formatter. Why: calendar deadlines must not shift with UTC conversion.
- Chip server functions wrap client-injected helpers in `src/lib/api/chips.server.ts`; rollback-only database tests own all temporary business records. Why: verify real writes without persisting fictitious chips or immutable test history.
- Customer ownership and vehicle metadata live on the current chip row; assignments lock the chip then customers in UUID order and audit both customers plus chip atomically. Why: one current customer per chip with transferable vehicle-per-link data and preserved snapshots.
- Customer document validation is mirrored in TypeScript and SQL; normalized values are unique even when inactive. Why: validation at both boundaries and race-safe deduplication.
- National holiday defaults are calculated for any supported year, with admin-only date overrides and a locked calendar revision; pending deadlines recalculate, completed conferences snapshot the revision used. Why: future years need no page-load seeding and revisions remain auditable.
- Conference deadlines consume elapsed seconds only within São Paulo business dates, with no working-hour window; conference results lock calendar then chip and keep the original send timestamp on negative checks. Why: enforce the requested day-based business-hour interpretation and prevent concurrent duplicate confirmations.
- Spreadsheet imports retain cells until positional mapping, validate both boundaries, then use confirmed idempotent RPC batches with row savepoints; exports read audited filtered RPCs and generate text-typed files in the browser. Why: preserve identifier precision, prevent retry duplication and keep service credentials out of file generation.

## Fluxo de desenvolvimento autorizado pelo proprietário
- Nunca enviar comandos ao agente/chat do Lovable nem consumir créditos de IA do Lovable. Versionar todas as alterações pelo GitHub, incluindo migrações e funções do Supabase. Aplicar no Supabase apenas as versões autorizadas e registradas no GitHub. Lovable somente sincronização/visualização.
- Se faltar acesso, informar a operação bloqueada e explicar passo a passo como conceder a permissão mínima, sem solicitar segredos no chat.
- Criar ponto de reversão antes de mudanças importantes, testar, criar commit descritivo e enviar à main sem force push. Não publicar produção sem autorização.
- Fase 2: preservar funcionalidades e dados da V1; paleta institucional azul-noturno em src/styles.css. Não criar exclusão física para satisfazer ícones de ação; inativação preserva histórico.

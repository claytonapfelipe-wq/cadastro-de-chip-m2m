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

REVOKE ALL ON public.profiles, public.user_roles FROM anon, authenticated;
GRANT SELECT ON public.profiles, public.user_roles TO authenticated;
REVOKE ALL ON public.audit_log, public.login_attempts FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.audit_log FROM authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
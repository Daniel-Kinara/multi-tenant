-- Better Auth identities are global records and are accessed before a tenant is
-- known. Keep RLS enabled, but grant the trusted server role the only policy
-- needed by Better Auth. This replaces any tenant-context policies previously
-- added to these tables in Supabase.
DO $$
DECLARE
  auth_table text;
  policy_name text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'appointment_app') THEN
    RAISE EXCEPTION 'Required role appointment_app does not exist';
  END IF;

  FOREACH auth_table IN ARRAY ARRAY['user', 'session', 'account', 'verification'] LOOP
    FOR policy_name IN
      SELECT polname
      FROM pg_policy
      WHERE polrelid = to_regclass(format('public.%I', auth_table))
    LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', policy_name, auth_table);
    END LOOP;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', auth_table);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', auth_table);
    EXECUTE format(
      'CREATE POLICY auth_service_access ON public.%I FOR ALL TO appointment_app USING (true) WITH CHECK (true)',
      auth_table
    );
  END LOOP;
END $$;

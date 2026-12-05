DO $$
DECLARE
  admin_name text := 'Shingie';
  admin_email text := 'info@chirexlogistics.com';
  admin_pin text := '00000';
  admin_account_id text;
BEGIN
  IF admin_name = 'REPLACE_WITH_ADMIN_NAME' OR length(trim(admin_name)) = 0 THEN
    RAISE EXCEPTION 'Replace admin_name with the administrator name before running this script.';
  END IF;

  IF admin_pin !~ '^[0-9]{5}$' THEN
    RAISE EXCEPTION 'Replace admin_pin with the administrator''s five-digit PIN before running this script.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.portal_accounts WHERE role = 'owner') THEN
    RAISE EXCEPTION 'An administrator account already exists.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.portal_accounts
    WHERE extensions.crypt(admin_pin, pin_hash) = pin_hash
  ) THEN
    RAISE EXCEPTION 'This PIN is already assigned. Choose a different PIN.';
  END IF;

  INSERT INTO public.portal_accounts (
    id, role, name, email, pin_hash, is_super_admin, permissions
  )
  VALUES (
    gen_random_uuid()::text,
    'owner',
    trim(admin_name),
    coalesce(nullif(lower(trim(admin_email)), ''), ''),
    extensions.crypt(admin_pin, extensions.gen_salt('bf', 12)),
    true,
    '["fleet","projects","invoices","accounts","support"]'::jsonb
  )
  RETURNING id INTO admin_account_id;

  INSERT INTO public.management_audit_log (
    actor_account_id, actor_name, action, entity_type, entity_id, details
  )
  VALUES (
    admin_account_id,
    trim(admin_name),
    'bootstrapped',
    'account',
    admin_account_id,
    jsonb_build_object('name', trim(admin_name), 'role', 'owner', 'isSuperAdmin', true)
  );
END;
$$;

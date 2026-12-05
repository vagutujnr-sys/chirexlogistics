CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

DROP FUNCTION IF EXISTS public.bootstrap_management_account(text, text, text, text);
DROP TABLE IF EXISTS public.portal_setup;

CREATE TABLE IF NOT EXISTS public.portal_accounts (
  id text PRIMARY KEY,
  role text NOT NULL CHECK (role IN ('owner', 'driver', 'client')),
  name text NOT NULL,
  email text NOT NULL DEFAULT '',
  phone text,
  driver_id text,
  client_email text,
  pin_hash text NOT NULL,
  pin_encrypted text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.portal_accounts
  ADD COLUMN IF NOT EXISTS pin_encrypted text,
  ADD COLUMN IF NOT EXISTS is_super_admin boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS permissions jsonb NOT NULL DEFAULT '[]'::jsonb;

UPDATE public.portal_accounts
SET permissions = '["fleet","projects","invoices","accounts","support"]'::jsonb
WHERE role = 'owner' AND permissions = '[]'::jsonb;

UPDATE public.portal_accounts
SET permissions = '[]'::jsonb, is_super_admin = false
WHERE role <> 'owner';

UPDATE public.portal_accounts
SET is_super_admin = true
WHERE id = (
  SELECT id FROM public.portal_accounts
  WHERE role = 'owner'
  ORDER BY created_at ASC, id ASC
  LIMIT 1
)
AND NOT EXISTS (
  SELECT 1 FROM public.portal_accounts WHERE is_super_admin
);

CREATE TABLE IF NOT EXISTS public.portal_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id text NOT NULL REFERENCES public.portal_accounts(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  entity_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);

CREATE INDEX IF NOT EXISTS portal_notifications_account_created_idx
  ON public.portal_notifications (account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.management_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_account_id text REFERENCES public.portal_accounts(id) ON DELETE SET NULL,
  actor_name text NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS management_audit_log_created_idx
  ON public.management_audit_log (created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS portal_accounts_email_unique
  ON public.portal_accounts (lower(email))
  WHERE email <> '';

DROP INDEX IF EXISTS public.portal_accounts_single_owner_idx;
CREATE UNIQUE INDEX IF NOT EXISTS portal_accounts_single_super_admin_idx
  ON public.portal_accounts (is_super_admin)
  WHERE is_super_admin;

CREATE TABLE IF NOT EXISTS public.management_state (
  id integer PRIMARY KEY CHECK (id = 1),
  data jsonb NOT NULL DEFAULT '{"trucks":[],"drivers":[],"jobs":[],"invoices":[]}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.management_state (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.pin_login_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_ip inet NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tracking_lookup_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_ip inet NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pin_login_attempts_ip_time_idx
  ON public.pin_login_attempts (client_ip, attempted_at DESC);

CREATE INDEX IF NOT EXISTS tracking_lookup_attempts_ip_time_idx
  ON public.tracking_lookup_attempts (client_ip, attempted_at DESC);
CREATE INDEX IF NOT EXISTS tracking_lookup_attempts_time_idx
  ON public.tracking_lookup_attempts (attempted_at);
CREATE INDEX IF NOT EXISTS tracking_lookup_attempts_time_idx
  ON public.tracking_lookup_attempts (attempted_at);

UPDATE public.management_state AS state
SET data = jsonb_set(
  state.data,
  '{jobs}',
  (
    SELECT coalesce(jsonb_agg(
      CASE
        WHEN coalesce(job->>'trackingId', '') = '' THEN
          job || jsonb_build_object('trackingId', 'CHX-' || upper(replace(gen_random_uuid()::text, '-', '')))
        ELSE job
      END
      ORDER BY jobs.ordinal
    ), '[]'::jsonb)
    FROM jsonb_array_elements(state.data->'jobs') WITH ORDINALITY AS jobs(job, ordinal)
  ),
  true
),
  updated_at = now()
WHERE jsonb_typeof(state.data->'jobs') = 'array'
  AND EXISTS (
    SELECT 1
    FROM jsonb_array_elements(state.data->'jobs') AS jobs(job)
    WHERE coalesce(job->>'trackingId', '') = ''
  );

ALTER TABLE public.portal_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.management_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pin_login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tracking_lookup_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.management_audit_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.portal_accounts, public.management_state, public.pin_login_attempts, public.tracking_lookup_attempts FROM anon, authenticated;
REVOKE ALL ON public.portal_notifications FROM anon, authenticated;
REVOKE ALL ON public.management_audit_log FROM anon, authenticated;
GRANT ALL ON public.portal_accounts, public.management_state, public.pin_login_attempts, public.tracking_lookup_attempts, public.portal_notifications TO service_role;
GRANT ALL ON public.management_audit_log TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.pin_login_attempts_id_seq TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.tracking_lookup_attempts_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.allow_public_tracking_attempt(p_client_ip inet)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  recent_attempts integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('tracking:' || p_client_ip::text));
  DELETE FROM public.tracking_lookup_attempts
  WHERE attempted_at < now() - interval '1 day';

  SELECT count(*) INTO recent_attempts
  FROM public.tracking_lookup_attempts
  WHERE client_ip = p_client_ip
    AND attempted_at > now() - interval '15 minutes';

  IF recent_attempts >= 20 THEN
    RETURN false;
  END IF;

  INSERT INTO public.tracking_lookup_attempts (client_ip) VALUES (p_client_ip);
  RETURN true;
END;
$$;

DROP FUNCTION IF EXISTS public.create_management_account(jsonb, text);

CREATE OR REPLACE FUNCTION public.create_management_account(
  p_account jsonb,
  p_pin text,
  p_actor_account_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  created_account public.portal_accounts;
  actor_account public.portal_accounts;
  account_role text := p_account->>'role';
BEGIN
  IF p_pin !~ '^[0-9]{5}$'
    OR coalesce(trim(p_account->>'name'), '') = ''
    OR account_role NOT IN ('owner', 'driver', 'client')
    OR coalesce(p_account->>'pinEncrypted', '') !~ '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' THEN
    RAISE EXCEPTION 'Invalid account details';
  END IF;

  IF account_role = 'owner' THEN
    IF jsonb_typeof(p_account->'permissions') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Administrator permissions are required';
    END IF;
    IF jsonb_array_length(p_account->'permissions') = 0 THEN
      RAISE EXCEPTION 'At least one administrator permission is required';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM jsonb_array_elements_text(p_account->'permissions') AS item(permission)
      WHERE item.permission NOT IN ('fleet', 'projects', 'invoices', 'accounts', 'support')
    ) THEN
      RAISE EXCEPTION 'Invalid administrator permission';
    END IF;
  END IF;

  SELECT * INTO actor_account
  FROM public.portal_accounts
  WHERE id = p_actor_account_id AND role = 'owner';
  IF actor_account.id IS NULL THEN
    RAISE EXCEPTION 'An administrator actor is required';
  END IF;
  IF account_role = 'owner' AND NOT actor_account.is_super_admin
    AND NOT (actor_account.permissions @> (p_account->'permissions')) THEN
    RAISE EXCEPTION 'Cannot grant administrator permissions you do not have';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('portal-pin-create'));
  IF EXISTS (SELECT 1 FROM public.portal_accounts WHERE extensions.crypt(p_pin, pin_hash) = pin_hash) THEN
    RAISE EXCEPTION 'PIN already assigned' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.portal_accounts (
    id, role, name, email, phone, driver_id, client_email, pin_hash, pin_encrypted, is_super_admin, permissions
  )
  VALUES (
    p_account->>'id',
    account_role,
    trim(p_account->>'name'),
    coalesce(lower(trim(p_account->>'email')), ''),
    nullif(trim(p_account->>'phone'), ''),
    nullif(p_account->>'driverId', ''),
    nullif(lower(trim(p_account->>'clientEmail')), ''),
    extensions.crypt(p_pin, extensions.gen_salt('bf', 12)),
    nullif(p_account->>'pinEncrypted', ''),
    false,
    CASE WHEN account_role = 'owner' THEN p_account->'permissions' ELSE '[]'::jsonb END
  )
  RETURNING * INTO created_account;

  IF created_account.role = 'driver' THEN
    UPDATE public.management_state
    SET data = jsonb_set(
      data,
      '{drivers}',
      coalesce(data->'drivers', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
        'id', created_account.driver_id,
        'name', created_account.name,
        'email', created_account.email,
        'phone', coalesce(created_account.phone, '')
      )),
      true
    ),
    updated_at = now()
    WHERE id = 1;
  END IF;

  INSERT INTO public.management_audit_log (actor_account_id, actor_name, action, entity_type, entity_id, details)
  VALUES (
    p_actor_account_id,
    actor_account.name,
    'created',
    'account',
    created_account.id,
    jsonb_build_object(
      'name', created_account.name,
      'role', created_account.role,
      'permissions', created_account.permissions
    )
  );

  RETURN jsonb_build_object(
    'id', created_account.id,
    'role', created_account.role,
    'name', created_account.name,
    'email', created_account.email,
    'phone', created_account.phone,
    'driverId', created_account.driver_id,
    'clientEmail', created_account.client_email,
    'isSuperAdmin', created_account.is_super_admin,
    'permissions', created_account.permissions
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.update_management_account_permissions(
  p_account_id text,
  p_permissions jsonb,
  p_actor_account_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target_account public.portal_accounts;
  actor_account public.portal_accounts;
  previous_permissions jsonb;
BEGIN
  IF coalesce(p_account_id, '') = '' OR p_account_id = p_actor_account_id
    OR jsonb_typeof(p_permissions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid administrator permission update';
  END IF;
  IF jsonb_array_length(p_permissions) = 0 THEN
    RAISE EXCEPTION 'At least one administrator permission is required';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements_text(p_permissions) AS item(permission)
    WHERE item.permission NOT IN ('fleet', 'projects', 'invoices', 'accounts', 'support')
  ) THEN
    RAISE EXCEPTION 'Invalid administrator permission';
  END IF;

  SELECT * INTO actor_account
  FROM public.portal_accounts
  WHERE id = p_actor_account_id AND role = 'owner';
  IF actor_account.id IS NULL THEN
    RAISE EXCEPTION 'An administrator actor is required';
  END IF;

  SELECT * INTO target_account
  FROM public.portal_accounts
  WHERE id = p_account_id AND role = 'owner'
  FOR UPDATE;
  IF target_account.id IS NULL THEN
    RETURN NULL;
  END IF;
  IF target_account.is_super_admin THEN
    RAISE EXCEPTION 'Cannot change the super administrator permissions';
  END IF;
  IF NOT actor_account.is_super_admin
    AND NOT (actor_account.permissions @> target_account.permissions) THEN
    RAISE EXCEPTION 'Cannot manage an administrator with permissions outside your access';
  END IF;
  IF NOT actor_account.is_super_admin AND NOT (actor_account.permissions @> p_permissions) THEN
    RAISE EXCEPTION 'Cannot grant administrator permissions you do not have';
  END IF;

  previous_permissions := target_account.permissions;
  UPDATE public.portal_accounts
  SET permissions = p_permissions
  WHERE id = p_account_id
  RETURNING * INTO target_account;

  INSERT INTO public.management_audit_log (actor_account_id, actor_name, action, entity_type, entity_id, details)
  VALUES (
    actor_account.id,
    actor_account.name,
    'updated permissions for',
    'administrator',
    target_account.id,
    jsonb_build_object(
      'name', target_account.name,
      'before', previous_permissions,
      'after', target_account.permissions
    )
  );

  RETURN jsonb_build_object(
    'id', target_account.id,
    'role', target_account.role,
    'name', target_account.name,
    'email', target_account.email,
    'phone', target_account.phone,
    'driverId', target_account.driver_id,
    'clientEmail', target_account.client_email,
    'isSuperAdmin', target_account.is_super_admin,
    'permissions', target_account.permissions
  );
END;
$$;

DROP FUNCTION IF EXISTS public.reset_management_pin(text, text, text);

CREATE OR REPLACE FUNCTION public.reset_management_pin(
  p_account_id text,
  p_pin text,
  p_pin_encrypted text,
  p_actor_account_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  updated_account public.portal_accounts;
  target_account public.portal_accounts;
  actor_account public.portal_accounts;
BEGIN
  IF coalesce(p_account_id, '') = ''
    OR p_pin !~ '^[0-9]{5}$'
    OR coalesce(p_pin_encrypted, '') !~ '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' THEN
    RAISE EXCEPTION 'Invalid PIN reset details';
  END IF;

  SELECT * INTO actor_account
  FROM public.portal_accounts
  WHERE id = p_actor_account_id AND role = 'owner';
  IF actor_account.id IS NULL THEN
    RAISE EXCEPTION 'An administrator actor is required';
  END IF;

  SELECT * INTO target_account
  FROM public.portal_accounts
  WHERE id = p_account_id
  FOR UPDATE;
  IF target_account.id IS NULL THEN
    RETURN NULL;
  END IF;
  IF target_account.is_super_admin AND NOT actor_account.is_super_admin THEN
    RAISE EXCEPTION 'Only the super administrator can reset this PIN';
  END IF;
  IF target_account.role = 'owner' AND NOT actor_account.is_super_admin
    AND NOT (actor_account.permissions @> target_account.permissions) THEN
    RAISE EXCEPTION 'Cannot manage an administrator with permissions outside your access';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('portal-pin-create'));
  IF EXISTS (
    SELECT 1
    FROM public.portal_accounts
    WHERE id <> p_account_id
      AND extensions.crypt(p_pin, pin_hash) = pin_hash
  ) THEN
    RAISE EXCEPTION 'PIN already assigned' USING ERRCODE = '23505';
  END IF;

  UPDATE public.portal_accounts
  SET pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 12)),
      pin_encrypted = p_pin_encrypted
  WHERE id = p_account_id
  RETURNING * INTO updated_account;

  IF updated_account.id IS NULL THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.management_audit_log (actor_account_id, actor_name, action, entity_type, entity_id, details)
  VALUES (
    actor_account.id,
    actor_account.name,
    'reset PIN for',
    'account',
    updated_account.id,
    jsonb_build_object('name', updated_account.name, 'role', updated_account.role)
  );

  RETURN jsonb_build_object(
    'id', updated_account.id,
    'role', updated_account.role,
    'name', updated_account.name,
    'email', updated_account.email,
    'phone', updated_account.phone,
    'driverId', updated_account.driver_id,
    'clientEmail', updated_account.client_email,
    'isSuperAdmin', updated_account.is_super_admin,
    'permissions', updated_account.permissions
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_management_account(
  p_account_id text,
  p_current_account_id text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target_account public.portal_accounts;
  actor_account public.portal_accounts;
  owner_count integer;
BEGIN
  IF coalesce(p_account_id, '') = '' OR p_account_id = p_current_account_id THEN
    RAISE EXCEPTION 'Cannot delete the account currently in use';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('portal-owner-delete'));
  SELECT * INTO actor_account
  FROM public.portal_accounts
  WHERE id = p_current_account_id AND role = 'owner';
  IF actor_account.id IS NULL THEN
    RAISE EXCEPTION 'An administrator actor is required';
  END IF;

  SELECT * INTO target_account
  FROM public.portal_accounts
  WHERE id = p_account_id
  FOR UPDATE;
  IF target_account.id IS NULL THEN
    RETURN false;
  END IF;
  IF target_account.is_super_admin THEN
    RAISE EXCEPTION 'Cannot delete the super administrator account';
  END IF;
  IF target_account.role = 'owner' AND NOT actor_account.is_super_admin
    AND NOT (actor_account.permissions @> target_account.permissions) THEN
    RAISE EXCEPTION 'Cannot manage an administrator with permissions outside your access';
  END IF;

  IF target_account.role = 'owner' THEN
    SELECT count(*) INTO owner_count
    FROM public.portal_accounts
    WHERE role = 'owner';
    IF owner_count <= 1 THEN
      RAISE EXCEPTION 'Cannot delete the last administrator account';
    END IF;
  END IF;

  INSERT INTO public.management_audit_log (actor_account_id, actor_name, action, entity_type, entity_id, details)
  VALUES (
    actor_account.id,
    actor_account.name,
    'deleted',
    'account',
    target_account.id,
    jsonb_build_object(
      'name', target_account.name,
      'role', target_account.role,
      'permissions', target_account.permissions
    )
  );

  DELETE FROM public.portal_accounts WHERE id = target_account.id;
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_management_pin(
  p_pin text,
  p_client_ip inet
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  matched_account public.portal_accounts;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_client_ip::text));
  DELETE FROM public.pin_login_attempts
  WHERE attempted_at < now() - interval '1 day';

  IF (
    SELECT count(*)
    FROM public.pin_login_attempts
    WHERE client_ip = p_client_ip
      AND attempted_at > now() - interval '15 minutes'
  ) >= 10 THEN
    RETURN NULL;
  END IF;

  SELECT * INTO matched_account
  FROM public.portal_accounts
  WHERE extensions.crypt(p_pin, pin_hash) = pin_hash
  LIMIT 1;

  IF matched_account.id IS NULL THEN
    INSERT INTO public.pin_login_attempts (client_ip) VALUES (p_client_ip);
    RETURN NULL;
  END IF;

  DELETE FROM public.pin_login_attempts WHERE client_ip = p_client_ip;

  RETURN jsonb_build_object(
    'id', matched_account.id,
    'role', matched_account.role,
    'name', matched_account.name,
    'email', matched_account.email,
    'phone', matched_account.phone,
    'driverId', matched_account.driver_id,
    'clientEmail', matched_account.client_email,
    'isSuperAdmin', matched_account.is_super_admin,
    'permissions', matched_account.permissions
  );
END;
$$;

DROP FUNCTION IF EXISTS public.save_management_data(jsonb);

CREATE OR REPLACE FUNCTION public.save_management_data(p_data jsonb, p_actor_account_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  normalized_data jsonb;
  normalized_jobs jsonb;
  previous_data jsonb;
  actor_account public.portal_accounts;
  new_truck jsonb;
  old_truck jsonb;
  new_job jsonb;
  old_job jsonb;
  new_invoice jsonb;
  old_invoice jsonb;
  old_driver_id text;
  new_driver_id text;
  v_client_email text;
BEGIN
  IF jsonb_typeof(p_data->'trucks') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_data->'drivers') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_data->'jobs') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_data->'invoices') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid management data';
  END IF;

  SELECT * INTO actor_account
  FROM public.portal_accounts
  WHERE id = p_actor_account_id AND role = 'owner';
  IF actor_account.id IS NULL THEN
    RAISE EXCEPTION 'An administrator actor is required';
  END IF;

  SELECT coalesce(jsonb_agg(
    CASE
      WHEN coalesce(job->>'trackingId', '') = '' THEN
        job || jsonb_build_object('trackingId', 'CHX-' || upper(replace(gen_random_uuid()::text, '-', '')))
      ELSE job
    END
    ORDER BY jobs.ordinal
  ), '[]'::jsonb)
  INTO normalized_jobs
  FROM jsonb_array_elements(p_data->'jobs') WITH ORDINALITY AS jobs(job, ordinal);

  normalized_data := jsonb_set(p_data, '{jobs}', normalized_jobs, true);

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(normalized_data->'invoices') AS new_invoices(invoice)
    WHERE NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(normalized_data->'jobs') AS new_jobs(job)
      WHERE new_jobs.job->>'id' = new_invoices.invoice->>'jobId'
    )
  ) THEN
    RAISE EXCEPTION 'Invoices must reference an existing project';
  END IF;

  SELECT data INTO previous_data
  FROM public.management_state
  WHERE id = 1
  FOR UPDATE;
  previous_data := coalesce(previous_data, '{"trucks":[],"drivers":[],"jobs":[],"invoices":[]}'::jsonb);

  FOR new_truck IN
    SELECT truck FROM jsonb_array_elements(normalized_data->'trucks') AS trucks(truck)
  LOOP
    old_truck := NULL;
    SELECT truck INTO old_truck
    FROM jsonb_array_elements(previous_data->'trucks') AS trucks(truck)
    WHERE truck->>'id' = new_truck->>'id'
    LIMIT 1;

    IF old_truck IS NULL THEN
      INSERT INTO public.management_audit_log (actor_account_id, actor_name, action, entity_type, entity_id, details)
      VALUES (
        actor_account.id, actor_account.name, 'created', 'truck', coalesce(new_truck->>'id', ''),
        jsonb_build_object('registration', new_truck->>'registration', 'model', new_truck->>'model')
      );
    ELSIF old_truck IS DISTINCT FROM new_truck THEN
      INSERT INTO public.management_audit_log (actor_account_id, actor_name, action, entity_type, entity_id, details)
      VALUES (
        actor_account.id, actor_account.name, 'updated', 'truck', coalesce(new_truck->>'id', ''),
        jsonb_build_object(
          'registration', new_truck->>'registration',
          'status', new_truck->>'status',
          'driverId', new_truck->>'driverId'
        )
      );
    END IF;
  END LOOP;

  FOR old_truck IN
    SELECT previous_trucks.truck
    FROM jsonb_array_elements(previous_data->'trucks') AS previous_trucks(truck)
    WHERE NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(normalized_data->'trucks') AS new_trucks(truck)
      WHERE new_trucks.truck->>'id' = previous_trucks.truck->>'id'
    )
  LOOP
    INSERT INTO public.management_audit_log (actor_account_id, actor_name, action, entity_type, entity_id, details)
    VALUES (
      actor_account.id, actor_account.name, 'deleted', 'truck', coalesce(old_truck->>'id', ''),
      jsonb_build_object('registration', old_truck->>'registration', 'model', old_truck->>'model')
    );
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(previous_data->'jobs') AS old_jobs(job)
    WHERE NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(normalized_data->'jobs') AS new_jobs(job)
      WHERE new_jobs.job->>'id' = old_jobs.job->>'id'
    )
    AND EXISTS (
      SELECT 1
      FROM jsonb_array_elements(previous_data->'invoices') AS old_invoices(invoice)
      WHERE old_invoices.invoice->>'jobId' = old_jobs.job->>'id'
    )
  ) THEN
    RAISE EXCEPTION 'Delete linked invoices before deleting this project';
  END IF;

  FOR new_job IN
    SELECT job FROM jsonb_array_elements(normalized_data->'jobs') AS jobs(job)
  LOOP
    old_job := NULL;
    SELECT job INTO old_job
    FROM jsonb_array_elements(previous_data->'jobs') AS jobs(job)
    WHERE job->>'id' = new_job->>'id'
    LIMIT 1;

    IF old_job IS NULL THEN
      INSERT INTO public.management_audit_log (actor_account_id, actor_name, action, entity_type, entity_id, details)
      VALUES (
        actor_account.id, actor_account.name, 'created', 'project', coalesce(new_job->>'id', ''),
        jsonb_build_object(
          'clientName', new_job->>'clientName',
          'origin', new_job->>'origin',
          'destination', new_job->>'destination',
          'status', new_job->>'status'
        )
      );
    ELSIF old_job IS DISTINCT FROM new_job THEN
      INSERT INTO public.management_audit_log (actor_account_id, actor_name, action, entity_type, entity_id, details)
      VALUES (
        actor_account.id, actor_account.name, 'updated', 'project', coalesce(new_job->>'id', ''),
        jsonb_build_object(
          'clientName', new_job->>'clientName',
          'origin', new_job->>'origin',
          'destination', new_job->>'destination',
          'status', new_job->>'status',
          'truckId', new_job->>'truckId',
          'driverId', new_job->>'driverId'
        )
      );
    END IF;

    new_driver_id := nullif(new_job->>'driverId', '');
    IF old_job IS NULL THEN
      IF new_driver_id IS NOT NULL THEN
        INSERT INTO public.portal_notifications (account_id, event_type, title, body, entity_id)
        SELECT id, 'job_assigned', 'New project assigned',
          format('Project %s has been assigned to you.', new_job->>'id'),
          new_job->>'id'
        FROM public.portal_accounts
        WHERE role = 'driver' AND driver_id = new_driver_id;
      END IF;
    ELSE
      old_driver_id := nullif(old_job->>'driverId', '');
      IF old_driver_id IS DISTINCT FROM new_driver_id THEN
        IF new_driver_id IS NOT NULL THEN
          INSERT INTO public.portal_notifications (account_id, event_type, title, body, entity_id)
          SELECT id, 'job_assigned', 'Project assigned',
            format('Project %s has been assigned to you.', new_job->>'id'),
            new_job->>'id'
          FROM public.portal_accounts
          WHERE role = 'driver' AND driver_id = new_driver_id;
        END IF;
        IF old_driver_id IS NOT NULL THEN
          INSERT INTO public.portal_notifications (account_id, event_type, title, body, entity_id)
          SELECT id, 'job_reassigned', 'Project reassigned',
            format('Project %s has been reassigned to another driver.', new_job->>'id'),
            new_job->>'id'
          FROM public.portal_accounts
          WHERE role = 'driver' AND driver_id = old_driver_id;
        END IF;
      END IF;

      IF old_job->>'status' IS DISTINCT FROM new_job->>'status' THEN
        v_client_email := lower(coalesce(new_job->>'clientEmail', ''));
        IF v_client_email <> '' THEN
          INSERT INTO public.portal_notifications (account_id, event_type, title, body, entity_id)
          SELECT id, 'job_status', 'Project status updated',
            format('Project %s changed from %s to %s.',
              new_job->>'id',
              coalesce(old_job->>'status', 'Unknown'),
              coalesce(new_job->>'status', 'Unknown')),
            new_job->>'id'
          FROM public.portal_accounts
          WHERE role = 'client'
            AND lower(trim(coalesce(client_email, email, ''))) = v_client_email;
        END IF;

        IF new_driver_id IS NOT NULL THEN
          INSERT INTO public.portal_notifications (account_id, event_type, title, body, entity_id)
          SELECT id, 'job_status', 'Project status updated',
            format('Project %s changed from %s to %s.',
              new_job->>'id',
              coalesce(old_job->>'status', 'Unknown'),
              coalesce(new_job->>'status', 'Unknown')),
            new_job->>'id'
          FROM public.portal_accounts
          WHERE role = 'driver' AND driver_id = new_driver_id;
        END IF;
      END IF;
    END IF;
  END LOOP;

  FOR old_job IN
    SELECT previous_jobs.job
    FROM jsonb_array_elements(previous_data->'jobs') AS previous_jobs(job)
    WHERE NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(normalized_data->'jobs') AS new_jobs(job)
      WHERE new_jobs.job->>'id' = previous_jobs.job->>'id'
    )
  LOOP
    INSERT INTO public.management_audit_log (actor_account_id, actor_name, action, entity_type, entity_id, details)
    VALUES (
      actor_account.id, actor_account.name, 'deleted', 'project', coalesce(old_job->>'id', ''),
      jsonb_build_object('clientName', old_job->>'clientName', 'status', old_job->>'status')
    );
  END LOOP;

  FOR new_invoice IN
    SELECT invoice FROM jsonb_array_elements(normalized_data->'invoices') AS invoices(invoice)
  LOOP
    old_invoice := NULL;
    SELECT invoice INTO old_invoice
    FROM jsonb_array_elements(previous_data->'invoices') AS invoices(invoice)
    WHERE invoice->>'id' = new_invoice->>'id'
    LIMIT 1;

    IF old_invoice IS NULL THEN
      INSERT INTO public.management_audit_log (actor_account_id, actor_name, action, entity_type, entity_id, details)
      VALUES (
        actor_account.id, actor_account.name, 'created', 'invoice', coalesce(new_invoice->>'id', ''),
        jsonb_build_object(
          'clientName', new_invoice->>'clientName',
          'jobId', new_invoice->>'jobId',
          'amount', new_invoice->>'amount',
          'currency', new_invoice->>'currency',
          'status', new_invoice->>'status'
        )
      );
    ELSIF old_invoice IS DISTINCT FROM new_invoice THEN
      INSERT INTO public.management_audit_log (actor_account_id, actor_name, action, entity_type, entity_id, details)
      VALUES (
        actor_account.id, actor_account.name, 'updated', 'invoice', coalesce(new_invoice->>'id', ''),
        jsonb_build_object(
          'clientName', new_invoice->>'clientName',
          'jobId', new_invoice->>'jobId',
          'amount', new_invoice->>'amount',
          'currency', new_invoice->>'currency',
          'status', new_invoice->>'status'
        )
      );
    END IF;

    v_client_email := lower(coalesce(new_invoice->>'clientEmail', ''));
    IF v_client_email <> '' AND old_invoice IS NULL THEN
      INSERT INTO public.portal_notifications (account_id, event_type, title, body, entity_id)
      SELECT id, 'invoice_created', 'New invoice',
        format('Invoice %s has been created for your account.', new_invoice->>'id'),
        new_invoice->>'id'
      FROM public.portal_accounts
      WHERE role = 'client'
        AND lower(trim(coalesce(client_email, email, ''))) = v_client_email;
    ELSIF v_client_email <> ''
      AND old_invoice->>'status' IS DISTINCT FROM new_invoice->>'status'
      AND new_invoice->>'status' IN ('Sent', 'Paid') THEN
      INSERT INTO public.portal_notifications (account_id, event_type, title, body, entity_id)
      SELECT id,
        CASE new_invoice->>'status' WHEN 'Sent' THEN 'invoice_sent' ELSE 'invoice_paid' END,
        CASE new_invoice->>'status' WHEN 'Sent' THEN 'Invoice marked sent' ELSE 'Payment received' END,
        CASE new_invoice->>'status'
          WHEN 'Sent' THEN format('Invoice %s has been marked as sent.', new_invoice->>'id')
          ELSE format('Payment for invoice %s has been recorded.', new_invoice->>'id')
        END,
        new_invoice->>'id'
      FROM public.portal_accounts
      WHERE role = 'client'
        AND lower(trim(coalesce(client_email, email, ''))) = v_client_email;
    END IF;
  END LOOP;

  FOR old_invoice IN
    SELECT previous_invoices.invoice
    FROM jsonb_array_elements(previous_data->'invoices') AS previous_invoices(invoice)
    WHERE NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(normalized_data->'invoices') AS new_invoices(invoice)
      WHERE new_invoices.invoice->>'id' = previous_invoices.invoice->>'id'
    )
  LOOP
    INSERT INTO public.management_audit_log (actor_account_id, actor_name, action, entity_type, entity_id, details)
    VALUES (
      actor_account.id, actor_account.name, 'deleted', 'invoice', coalesce(old_invoice->>'id', ''),
      jsonb_build_object('clientName', old_invoice->>'clientName', 'jobId', old_invoice->>'jobId')
    );
  END LOOP;

  INSERT INTO public.management_state (id, data, updated_at)
  VALUES (1, normalized_data, now())
  ON CONFLICT (id) DO UPDATE
  SET data = excluded.data, updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.record_driver_checkin(
  p_driver_id text,
  p_latitude double precision,
  p_longitude double precision,
  p_checkin_time text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  updated_count integer;
  driver_account public.portal_accounts;
BEGIN
  SELECT * INTO driver_account
  FROM public.portal_accounts
  WHERE role = 'driver' AND driver_id = p_driver_id;
  IF driver_account.id IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.management_state
  SET data = jsonb_set(
    data,
    '{trucks}',
    (
      SELECT coalesce(jsonb_agg(
        CASE
          WHEN truck->>'driverId' = p_driver_id THEN
            jsonb_set(
              jsonb_set(
                jsonb_set(
                  jsonb_set(truck, '{latitude}', to_jsonb(p_latitude), true),
                  '{longitude}', to_jsonb(p_longitude), true
                ),
                '{locationName}', to_jsonb('Driver check-in'::text), true
              ),
              '{lastCheckIn}', to_jsonb(p_checkin_time), true
            )
          ELSE truck
        END
        ORDER BY trucks.ordinal
      ), '[]'::jsonb)
      FROM jsonb_array_elements(data->'trucks') WITH ORDINALITY AS trucks(truck, ordinal)
    ),
    true
  ),
  updated_at = now()
  WHERE id = 1
    AND EXISTS (
      SELECT 1
      FROM jsonb_array_elements(data->'trucks') AS trucks(truck)
      WHERE truck->>'driverId' = p_driver_id
    );

  GET DIAGNOSTICS updated_count = ROW_COUNT;
  IF updated_count = 0 THEN
    RETURN false;
  END IF;

  INSERT INTO public.portal_notifications (account_id, event_type, title, body, entity_id)
  SELECT administrators.id,
    'driver_checkin',
    'Driver location updated',
    format('%s checked in and shared an updated location.', coalesce(driver_account.name, 'A driver')),
    p_driver_id
  FROM public.portal_accounts AS administrators
  LEFT JOIN public.portal_accounts AS driver_account
    ON driver_account.role = 'driver'
    AND driver_account.driver_id = p_driver_id
  WHERE administrators.role = 'owner';

  INSERT INTO public.management_audit_log (
    actor_account_id, actor_name, action, entity_type, entity_id, details
  )
  VALUES (
    driver_account.id,
    driver_account.name,
    'checked in',
    'driver',
    p_driver_id,
    jsonb_build_object(
      'latitude', p_latitude,
      'longitude', p_longitude,
      'checkInTime', p_checkin_time
    )
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.create_management_account(jsonb, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_management_account_permissions(text, jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reset_management_pin(text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_management_account(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.allow_public_tracking_attempt(inet) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.verify_management_pin(text, inet) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_management_data(jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_driver_checkin(text, double precision, double precision, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_management_account(jsonb, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.update_management_account_permissions(text, jsonb, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.reset_management_pin(text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.delete_management_account(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.allow_public_tracking_attempt(inet) TO service_role;
GRANT EXECUTE ON FUNCTION public.verify_management_pin(text, inet) TO service_role;
GRANT EXECUTE ON FUNCTION public.save_management_data(jsonb, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_driver_checkin(text, double precision, double precision, text) TO service_role;

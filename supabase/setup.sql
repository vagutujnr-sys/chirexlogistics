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
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS portal_accounts_email_unique
  ON public.portal_accounts (lower(email))
  WHERE email <> '';

DROP INDEX IF EXISTS public.portal_accounts_single_owner_idx;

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

REVOKE ALL ON public.portal_accounts, public.management_state, public.pin_login_attempts, public.tracking_lookup_attempts FROM anon, authenticated;
GRANT ALL ON public.portal_accounts, public.management_state, public.pin_login_attempts, public.tracking_lookup_attempts TO service_role;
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

CREATE OR REPLACE FUNCTION public.create_management_account(
  p_account jsonb,
  p_pin text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  created_account public.portal_accounts;
  account_role text := p_account->>'role';
BEGIN
  IF p_pin !~ '^[0-9]{5}$'
    OR coalesce(trim(p_account->>'name'), '') = ''
    OR account_role NOT IN ('owner', 'driver', 'client') THEN
    RAISE EXCEPTION 'Invalid account details';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('portal-pin-create'));
  IF EXISTS (SELECT 1 FROM public.portal_accounts WHERE extensions.crypt(p_pin, pin_hash) = pin_hash) THEN
    RAISE EXCEPTION 'PIN already assigned' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.portal_accounts (id, role, name, email, phone, driver_id, client_email, pin_hash)
  VALUES (
    p_account->>'id',
    account_role,
    trim(p_account->>'name'),
    coalesce(lower(trim(p_account->>'email')), ''),
    nullif(trim(p_account->>'phone'), ''),
    nullif(p_account->>'driverId', ''),
    nullif(lower(trim(p_account->>'clientEmail')), ''),
    extensions.crypt(p_pin, extensions.gen_salt('bf', 12))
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

  RETURN jsonb_build_object(
    'id', created_account.id,
    'role', created_account.role,
    'name', created_account.name,
    'email', created_account.email,
    'phone', created_account.phone,
    'driverId', created_account.driver_id,
    'clientEmail', created_account.client_email
  );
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
    'clientEmail', matched_account.client_email
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.save_management_data(p_data jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  normalized_data jsonb;
  normalized_jobs jsonb;
BEGIN
  IF jsonb_typeof(p_data->'trucks') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_data->'drivers') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_data->'jobs') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_data->'invoices') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid management data';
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
BEGIN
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
  RETURN updated_count > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.create_management_account(jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.allow_public_tracking_attempt(inet) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.verify_management_pin(text, inet) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_management_data(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_driver_checkin(text, double precision, double precision, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_management_account(jsonb, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.allow_public_tracking_attempt(inet) TO service_role;
GRANT EXECUTE ON FUNCTION public.verify_management_pin(text, inet) TO service_role;
GRANT EXECUTE ON FUNCTION public.save_management_data(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_driver_checkin(text, double precision, double precision, text) TO service_role;

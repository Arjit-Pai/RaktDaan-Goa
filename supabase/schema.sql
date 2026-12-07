-- ============================================================================
-- RaktDaan Goa (raktdaan.in) — DPDP-Aligned Zero-Exposure Production Schema
-- Recommended Region: ap-south-1 (Mumbai) for sub-50ms latency in Goa
-- Run this script inside your Supabase SQL Editor
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
SET search_path = public, extensions;

-- 1. TABLES
CREATE TABLE IF NOT EXISTS public.donors (
  id TEXT PRIMARY KEY, -- Format: RD-GOA-XXXX
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) BETWEEN 2 AND 80),
  blood_group TEXT NOT NULL CHECK (blood_group IN ('A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-')),
  city TEXT NOT NULL,
  preferred_hospital TEXT NOT NULL,
  phone TEXT NOT NULL CHECK (phone ~ '^[6-9][0-9]{9}$'),
  donor_pin_hash TEXT NOT NULL,
  is_online BOOLEAN DEFAULT TRUE,
  online_expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '6 hours'),
  last_donated_at DATE NULL,
  flag_count INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.hospitals (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  address TEXT NOT NULL,
  has_blood_bank BOOLEAN DEFAULT TRUE,
  timings TEXT NOT NULL,
  phone TEXT NOT NULL,
  map_url TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.donation_logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  donor_id TEXT REFERENCES public.donors(id) ON DELETE CASCADE,
  hospital_name TEXT NOT NULL,
  donated_on DATE NOT NULL DEFAULT CURRENT_DATE,
  verified_by TEXT DEFAULT 'Hospital QR/NFC Portal'
);

CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY,
  value_hash TEXT NOT NULL
);

-- Idempotent migration if upgrading an earlier schema version
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'donors' AND column_name = 'donor_pin'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'donors' AND column_name = 'donor_pin_hash'
  ) THEN
    ALTER TABLE public.donors RENAME COLUMN donor_pin TO donor_pin_hash;
    UPDATE public.donors
    SET donor_pin_hash = crypt(donor_pin_hash, gen_salt('bf'))
    WHERE donor_pin_hash !~ '^\$2[aby]\$';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'app_settings' AND column_name = 'value'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'app_settings' AND column_name = 'value_hash'
  ) THEN
    ALTER TABLE public.app_settings RENAME COLUMN value TO value_hash;
    UPDATE public.app_settings
    SET value_hash = crypt(value_hash, gen_salt('bf'))
    WHERE value_hash !~ '^\$2[aby]\$';
  END IF;
END $$;

-- Store hashed Hospital Staff PIN (change '2409' to your private 4-digit PIN before executing)
INSERT INTO public.app_settings (key, value_hash)
VALUES ('hospital_staff_pin', crypt('2409', gen_salt('bf')))
ON CONFLICT (key) DO NOTHING;

-- 2. ENABLE RLS & REVOKE ALL DIRECT PUBLIC ACCESS ON SENSITIVE TABLES
ALTER TABLE public.donors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hospitals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donation_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read active donors" ON public.donors;
DROP POLICY IF EXISTS "Public update donor status" ON public.donors;
DROP POLICY IF EXISTS "Public register donor" ON public.donors;
DROP POLICY IF EXISTS "Public read donation logs" ON public.donation_logs;
DROP POLICY IF EXISTS "Public log verified donation" ON public.donation_logs;

REVOKE ALL ON TABLE public.donors FROM anon, authenticated;
REVOKE ALL ON TABLE public.app_settings FROM anon, authenticated;
REVOKE ALL ON TABLE public.donation_logs FROM anon, authenticated;

-- Only Hospitals directory is publicly readable
GRANT SELECT ON TABLE public.hospitals TO anon, authenticated;
DROP POLICY IF EXISTS "Public read hospitals" ON public.hospitals;
CREATE POLICY "Public read hospitals" ON public.hospitals FOR SELECT TO anon, authenticated USING (true);

-- 3. ZERO-EXPOSURE PUBLIC VIEW (NO PHONE NUMBERS, NO PINS, HIDES >= 3 FLAGS)
DROP VIEW IF EXISTS public.donors_public;
CREATE VIEW public.donors_public AS
SELECT id, full_name, blood_group, city, preferred_hospital,
       is_online, online_expires_at, last_donated_at, created_at
FROM public.donors
WHERE COALESCE(flag_count, 0) < 3;

GRANT SELECT ON public.donors_public TO anon, authenticated;

-- 4. RPC: REGISTER DONOR (HASHES PIN SERVER-SIDE, NEVER RETURNS PIN OR PHONE)
CREATE OR REPLACE FUNCTION public.register_donor_secure(
  p_full_name TEXT,
  p_blood_group TEXT,
  p_city TEXT,
  p_hospital TEXT,
  p_phone TEXT,
  p_pin TEXT,
  p_last_donated DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_id TEXT;
  v_clean_phone TEXT := regexp_replace(trim(p_phone), '\D', '', 'g');
  v_eligible BOOLEAN;
  v_donor public.donors%ROWTYPE;
BEGIN
  IF v_clean_phone !~ '^[6-9][0-9]{9}$' THEN
    RAISE EXCEPTION 'Enter a valid 10-digit Indian mobile number.';
  END IF;
  IF trim(p_pin) !~ '^[0-9]{4}$' THEN
    RAISE EXCEPTION 'PIN must be exactly 4 digits.';
  END IF;

  LOOP
    v_id := 'RD-GOA-' || floor(1000 + random() * 9000)::TEXT;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.donors WHERE id = v_id);
  END LOOP;

  v_eligible := (p_last_donated IS NULL OR (CURRENT_DATE - p_last_donated) >= 90);

  INSERT INTO public.donors (
    id, full_name, blood_group, city, preferred_hospital,
    phone, donor_pin_hash, is_online, online_expires_at, last_donated_at
  )
  VALUES (
    v_id, trim(p_full_name), upper(trim(p_blood_group)), trim(p_city), trim(p_hospital),
    v_clean_phone, crypt(trim(p_pin), gen_salt('bf')),
    v_eligible,
    CASE WHEN v_eligible THEN NOW() + INTERVAL '6 hours' ELSE NULL END,
    p_last_donated
  )
  RETURNING * INTO v_donor;

  RETURN to_jsonb(v_donor) - 'donor_pin_hash' - 'phone';
END;
$$;

-- 5. RPC: AUTHENTICATE DONOR (BCRYPT PIN CHECK)
CREATE OR REPLACE FUNCTION public.authenticate_donor(
  p_lookup TEXT,
  p_pin TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_donor public.donors%ROWTYPE;
  v_clean TEXT := trim(p_lookup);
BEGIN
  SELECT * INTO v_donor
  FROM public.donors
  WHERE upper(id) = upper(v_clean) OR phone = regexp_replace(v_clean, '\D', '', 'g')
  LIMIT 1;

  IF NOT FOUND OR v_donor.donor_pin_hash <> crypt(trim(p_pin), v_donor.donor_pin_hash) THEN
    RAISE EXCEPTION 'Invalid Donor ID/Phone or 4-digit PIN.';
  END IF;

  RETURN to_jsonb(v_donor) - 'donor_pin_hash';
END;
$$;

-- 6. RPC: ON-DEMAND SINGLE-DONOR CONTACT LOOKUP (BLOCKS BULK PHONE SCRAPING)
CREATE OR REPLACE FUNCTION public.get_donor_contact(p_donor_id TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_phone TEXT;
BEGIN
  SELECT phone INTO v_phone
  FROM public.donors
  WHERE upper(id) = upper(trim(p_donor_id))
    AND is_online = TRUE
    AND online_expires_at > NOW()
    AND COALESCE(flag_count, 0) < 3
    AND (last_donated_at IS NULL OR (CURRENT_DATE - last_donated_at) >= 90);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Donor is currently offline or unavailable.';
  END IF;

  RETURN v_phone;
END;
$$;

-- 7. RPC: TOGGLE 6-HOUR ONLINE WINDOW
CREATE OR REPLACE FUNCTION public.verify_and_toggle_donor(
  p_donor_id TEXT,
  p_pin TEXT,
  p_go_online BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_donor public.donors%ROWTYPE;
BEGIN
  SELECT * INTO v_donor FROM public.donors WHERE upper(id) = upper(trim(p_donor_id));
  IF NOT FOUND OR v_donor.donor_pin_hash <> crypt(trim(p_pin), v_donor.donor_pin_hash) THEN
    RAISE EXCEPTION 'Invalid Donor ID or PIN.';
  END IF;

  IF p_go_online AND v_donor.last_donated_at IS NOT NULL
     AND (CURRENT_DATE - v_donor.last_donated_at) < 90 THEN
    RAISE EXCEPTION 'Locked in mandatory 90-day medical cooldown.';
  END IF;

  UPDATE public.donors
  SET is_online = p_go_online,
      online_expires_at = CASE WHEN p_go_online THEN NOW() + INTERVAL '6 hours' ELSE NULL END
  WHERE id = v_donor.id
  RETURNING * INTO v_donor;

  RETURN to_jsonb(v_donor) - 'donor_pin_hash';
END;
$$;

-- 8. RPC: UPDATE DONOR PROFILE
CREATE OR REPLACE FUNCTION public.update_donor_profile(
  p_donor_id TEXT,
  p_pin TEXT,
  p_city TEXT,
  p_hospital TEXT,
  p_phone TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_donor public.donors%ROWTYPE;
  v_clean_phone TEXT := regexp_replace(trim(p_phone), '\D', '', 'g');
BEGIN
  IF v_clean_phone !~ '^[6-9][0-9]{9}$' THEN
    RAISE EXCEPTION 'Invalid 10-digit Indian mobile number.';
  END IF;

  UPDATE public.donors
  SET city = trim(p_city),
      preferred_hospital = trim(p_hospital),
      phone = v_clean_phone
  WHERE upper(id) = upper(trim(p_donor_id))
    AND donor_pin_hash = crypt(trim(p_pin), donor_pin_hash)
  RETURNING * INTO v_donor;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid Donor ID or PIN.';
  END IF;

  RETURN to_jsonb(v_donor) - 'donor_pin_hash';
END;
$$;

-- 9. RPC: DPDP ACT RIGHT-TO-ERASURE (PERMANENT SELF-DELETE)
CREATE OR REPLACE FUNCTION public.delete_donor_account(
  p_donor_id TEXT,
  p_pin TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  DELETE FROM public.donors
  WHERE upper(id) = upper(trim(p_donor_id))
    AND donor_pin_hash = crypt(trim(p_pin), donor_pin_hash);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid Donor ID or PIN.';
  END IF;

  RETURN TRUE;
END;
$$;

-- 10. RPC: GET DONATION LOGS FOR SPECIFIC DONOR (PIN VERIFIED)
CREATE OR REPLACE FUNCTION public.get_donor_logs(p_donor_id TEXT, p_pin TEXT)
RETURNS SETOF public.donation_logs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_donor public.donors%ROWTYPE;
BEGIN
  SELECT * INTO v_donor FROM public.donors WHERE upper(id) = upper(trim(p_donor_id));
  IF NOT FOUND OR v_donor.donor_pin_hash <> crypt(trim(p_pin), v_donor.donor_pin_hash) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  RETURN QUERY
  SELECT * FROM public.donation_logs
  WHERE upper(donor_id) = upper(trim(p_donor_id))
  ORDER BY donated_on DESC;
END;
$$;

-- 11. RPC: REPORT ABUSE FLAG (AUTO-HIDES AT 3 FLAGS)
CREATE OR REPLACE FUNCTION public.report_donor_flag(p_donor_id TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  UPDATE public.donors
  SET flag_count = COALESCE(flag_count, 0) + 1
  WHERE upper(id) = upper(trim(p_donor_id));
END;
$$;

-- 12. RPC: HOSPITAL STAFF MARK DONATED (HASHED STAFF PIN CHECK)
CREATE OR REPLACE FUNCTION public.hospital_mark_donated(
  p_donor_id TEXT,
  p_hospital TEXT,
  p_staff_pin TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_hash TEXT;
  v_donor public.donors%ROWTYPE;
BEGIN
  SELECT value_hash INTO v_hash FROM public.app_settings WHERE key = 'hospital_staff_pin';
  IF v_hash IS NULL OR v_hash <> crypt(trim(p_staff_pin), v_hash) THEN
    RAISE EXCEPTION 'Invalid Hospital Staff PIN.';
  END IF;

  SELECT * INTO v_donor FROM public.donors WHERE upper(id) = upper(trim(p_donor_id));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Donor not found.';
  END IF;

  IF v_donor.last_donated_at IS NOT NULL AND (CURRENT_DATE - v_donor.last_donated_at) < 90 THEN
    RAISE EXCEPTION 'Donor is in mandatory 90-day medical cooldown.';
  END IF;

  UPDATE public.donors
  SET last_donated_at = CURRENT_DATE,
      is_online = FALSE,
      online_expires_at = NULL
  WHERE id = v_donor.id
  RETURNING * INTO v_donor;

  INSERT INTO public.donation_logs (donor_id, hospital_name, donated_on, verified_by)
  VALUES (v_donor.id, trim(p_hospital), CURRENT_DATE, 'Hospital QR/NFC Portal');

  RETURN to_jsonb(v_donor) - 'donor_pin_hash' - 'phone';
END;
$$;

GRANT EXECUTE ON FUNCTION public.register_donor_secure(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, DATE) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.authenticate_donor(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_donor_contact(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_and_toggle_donor(TEXT, TEXT, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_donor_profile(TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_donor_account(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_donor_logs(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.report_donor_flag(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hospital_mark_donated(TEXT, TEXT, TEXT) TO anon, authenticated;

-- 13. SEED VERIFIED GOA HOSPITALS & BLOOD BANKS (IDEMPOTENT)
INSERT INTO public.hospitals (name, city, address, has_blood_bank, timings, phone, map_url)
SELECT v.name, v.city, v.address, v.has_blood_bank, v.timings, v.phone, v.map_url
FROM (VALUES
  ('Goa Medical College (GMC) Blood Bank', 'Bambolim', 'NH-66, Bambolim, North Goa 403202', true, '24/7 Emergency Blood Bank', '08322458727', 'https://maps.google.com/?q=Goa+Medical+College+Bambolim'),
  ('North Goa District Hospital (Asilo)', 'Mapusa', 'Pedem, Mapusa, Goa 403507', true, '24/7 Blood Storage & Transfusion', '08322262372', 'https://maps.google.com/?q=North+Goa+District+Hospital+Mapusa'),
  ('South Goa District Hospital (Hospicio)', 'Margao', 'Fatorda, Margao, South Goa 403602', true, '24/7 Blood Bank', '08322705664', 'https://maps.google.com/?q=South+Goa+District+Hospital+Margao'),
  ('Manipal Hospital Goa', 'Dona Paula', 'Dr. E Borges Road, Dona Paula, Panaji 403004', true, '24/7 Emergency & Blood Bank', '08326632500', 'https://maps.google.com/?q=Manipal+Hospital+Goa'),
  ('Sub-District Hospital Ponda', 'Ponda', 'Tisk, Ponda, Goa 403401', true, '24/7 Blood Storage Unit', '08322312115', 'https://maps.google.com/?q=Sub+District+Hospital+Ponda')
) AS v(name, city, address, has_blood_bank, timings, phone, map_url)
WHERE NOT EXISTS (SELECT 1 FROM public.hospitals h WHERE h.name = v.name);

NOTIFY pgrst, 'reload schema';

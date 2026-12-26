-- 021_partner_bookings.sql
-- Lets a partner (e.g. SosoCare) book tests with an API key, and links lab
-- orders back to the booking they came from so status/results can be returned.

-- ── Ownership + idempotency on applications ──────────────────────────────────
ALTER TABLE applications
  ADD COLUMN IF NOT EXISTS api_key_id         uuid REFERENCES api_keys(id),
  ADD COLUMN IF NOT EXISTS external_reference text;

-- The same partner reference can never create two bookings.
CREATE UNIQUE INDEX IF NOT EXISTS uq_applications_partner_reference
  ON applications(api_key_id, external_reference)
  WHERE external_reference IS NOT NULL;

-- ── Link orders to the application they fulfil ───────────────────────────────
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS application_id uuid REFERENCES applications(id);

-- One live order per booking; a cancelled order can be replaced.
CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_live_application
  ON orders(application_id)
  WHERE application_id IS NOT NULL AND status <> 'cancelled';

-- ── Partner-scoped webhooks ──────────────────────────────────────────────────
ALTER TABLE webhook_endpoints
  ADD COLUMN IF NOT EXISTS api_key_id uuid REFERENCES api_keys(id);

ALTER TABLE webhook_deliveries
  ADD COLUMN IF NOT EXISTS dedupe_key text;
CREATE UNIQUE INDEX IF NOT EXISTS uq_webhook_deliveries_dedupe
  ON webhook_deliveries(dedupe_key);

-- ── Keep the application status in step with its order ───────────────────────
-- SECURITY DEFINER: lab scientists complete orders but cannot write applications.
CREATE OR REPLACE FUNCTION sync_application_from_order()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_status text;
BEGIN
  IF NEW.application_id IS NULL THEN
    RETURN NEW;
  END IF;

  v_status := CASE NEW.status
    WHEN 'pending_payment' THEN 'pending'
    WHEN 'complete'        THEN 'complete'
    WHEN 'cancelled'       THEN 'cancelled'
    ELSE 'processing'      -- paid, sample_collected, processing
  END;

  UPDATE applications
     SET status = v_status
   WHERE id = NEW.application_id
     AND status IS DISTINCT FROM v_status;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_sync_application ON orders;
CREATE TRIGGER trg_orders_sync_application
  AFTER INSERT OR UPDATE OF status, application_id ON orders
  FOR EACH ROW EXECUTE FUNCTION sync_application_from_order();

-- ── Atomic partner booking ───────────────────────────────────────────────────
-- Raises SQLSTATE 22023 with a readable message when the input is not bookable.
CREATE OR REPLACE FUNCTION create_partner_booking(p_api_key_id uuid, p_booking jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_ref       text := p_booking->>'external_reference';
  v_name      text := btrim(regexp_replace(p_booking->>'full_name', '\s+', ' ', 'g'));
  v_dob       date := (p_booking->>'date_of_birth')::date;
  v_phone_key text := right(regexp_replace(p_booking->>'phone', '\D', '', 'g'), 10);
  v_phone     text;
  v_pickup    uuid := (p_booking->>'pickup_location_id')::uuid;
  v_tests     uuid[];
  v_id        uuid;
  v_patient   uuid;
BEGIN
  -- Serialise retries of the same reference; the lock ends with the transaction.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_api_key_id::text || ':' || v_ref, 0));

  SELECT id INTO v_id FROM applications
   WHERE api_key_id = p_api_key_id AND external_reference = v_ref;
  IF FOUND THEN
    RETURN v_id;
  END IF;

  SELECT array_agg(DISTINCT t::uuid) INTO v_tests
    FROM jsonb_array_elements_text(p_booking->'test_type_ids') AS t;

  IF v_tests IS NULL OR (SELECT count(*) FROM test_types WHERE id = ANY(v_tests) AND is_active)
       <> cardinality(v_tests) THEN
    RAISE EXCEPTION 'One or more selected tests are no longer available' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pickup_locations WHERE id = v_pickup AND is_active) THEN
    RAISE EXCEPTION 'The selected collection point is no longer available' USING ERRCODE = '22023';
  END IF;

  IF length(v_phone_key) < 10 THEN
    RAISE EXCEPTION 'Phone number is not valid' USING ERRCODE = '22023';
  END IF;
  v_phone := '0' || v_phone_key;

  -- Phone alone is not identity: families share numbers. Require name + DOB too.
  SELECT id INTO v_patient FROM patients
   WHERE right(regexp_replace(phone, '\D', '', 'g'), 10) = v_phone_key
     AND date_of_birth = v_dob
     AND lower(btrim(regexp_replace(full_name, '\s+', ' ', 'g'))) = lower(v_name)
   ORDER BY created_at
   LIMIT 1;

  IF v_patient IS NULL THEN
    INSERT INTO patients (full_name, email, phone, date_of_birth, gender, address, city, state)
    VALUES (v_name, p_booking->>'email', v_phone, v_dob, p_booking->>'gender',
            NULLIF(p_booking->>'address', ''), p_booking->>'city', p_booking->>'state')
    RETURNING id INTO v_patient;
  END IF;

  INSERT INTO applications (
    tracking_number, full_name, email, phone, date_of_birth, gender, city, state,
    pickup_location_id, patient_id, api_key_id, external_reference
  ) VALUES (
    'OSC-' || to_char(now(), 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
    v_name, p_booking->>'email', v_phone, v_dob, p_booking->>'gender',
    p_booking->>'city', p_booking->>'state', v_pickup, v_patient, p_api_key_id, v_ref
  ) RETURNING id INTO v_id;

  INSERT INTO application_tests (application_id, test_type_id)
  SELECT v_id, unnest(v_tests);

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION create_partner_booking(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION create_partner_booking(uuid, jsonb) TO service_role;

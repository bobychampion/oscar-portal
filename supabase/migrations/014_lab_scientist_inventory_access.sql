-- 014_lab_scientist_inventory_access.sql
-- Grant lab_scientist full write access to inventory tables.
-- Lab scientists manage day-to-day reagent/consumable stock.

-- ── reagents ──────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "reagents_write" ON reagents;

CREATE POLICY "reagents_write" ON reagents
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM user_profiles
      WHERE id = auth.uid() AND role IN ('admin', 'lab_scientist')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM user_profiles
      WHERE id = auth.uid() AND role IN ('admin', 'lab_scientist')
    )
  );

-- ── reagent_test_links ────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "reagent_test_links_write" ON reagent_test_links;

CREATE POLICY "reagent_test_links_write" ON reagent_test_links
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM user_profiles
      WHERE id = auth.uid() AND role IN ('admin', 'lab_scientist')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM user_profiles
      WHERE id = auth.uid() AND role IN ('admin', 'lab_scientist')
    )
  );

-- ── reagent_batches ───────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "reagent_batches_write" ON reagent_batches;

CREATE POLICY "reagent_batches_write" ON reagent_batches
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM user_profiles
      WHERE id = auth.uid() AND role IN ('admin', 'lab_scientist')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM user_profiles
      WHERE id = auth.uid() AND role IN ('admin', 'lab_scientist')
    )
  );

-- Also broaden reagent_batches READ to all authenticated staff
-- (everyone can see stock levels for awareness)
DROP POLICY IF EXISTS "reagent_batches_read" ON reagent_batches;

CREATE POLICY "reagent_batches_read" ON reagent_batches
  FOR SELECT TO authenticated
  USING (true);

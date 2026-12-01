-- 017_lab_scientist_test_prices_access.sql
-- Allow lab_scientist to insert and update test prices

DROP POLICY IF EXISTS "Role access test_prices" ON test_prices;

CREATE POLICY "Role access test_prices" ON test_prices FOR ALL
  USING (get_my_role() IN ('admin','finance','front_desk','lab_scientist','doctor'))
  WITH CHECK (get_my_role() IN ('admin','lab_scientist'));

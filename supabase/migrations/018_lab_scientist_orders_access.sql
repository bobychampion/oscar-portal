-- 018_lab_scientist_orders_access.sql
-- Allow lab_scientist to create orders and order_tests

DROP POLICY IF EXISTS "Role access orders" ON orders;
CREATE POLICY "Role access orders" ON orders FOR ALL
  USING (get_my_role() IN ('admin','finance','front_desk','lab_scientist','doctor'))
  WITH CHECK (get_my_role() IN ('admin','front_desk','lab_scientist'));

DROP POLICY IF EXISTS "Role access order_tests" ON order_tests;
CREATE POLICY "Role access order_tests" ON order_tests FOR ALL
  USING (get_my_role() IN ('admin','finance','front_desk','lab_scientist'))
  WITH CHECK (get_my_role() IN ('admin','front_desk','lab_scientist'));

-- Atomically find and reserve the smallest fitting available table.
-- Returns the reserved table's UUID, or NULL if none available.
-- SECURITY DEFINER lets anonymous customers reserve without UPDATE policy on tables.

DROP FUNCTION IF EXISTS reserve_fitting_table(UUID, INT);

CREATE OR REPLACE FUNCTION reserve_fitting_table(
  p_restaurant_id UUID,
  p_party_size    INT
)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_table_id UUID;
BEGIN
  WITH cand AS (
    SELECT t.id
    FROM   tables t
    WHERE  t.restaurant_id = p_restaurant_id
      AND  t.status = 'available'
      AND  t.capacity >= p_party_size
    ORDER BY t.capacity, t.table_number
    LIMIT 1
    FOR UPDATE SKIP LOCKED
  )
  UPDATE tables tx
  SET    status = 'reserved'
  FROM   cand
  WHERE  tx.id = cand.id
  RETURNING tx.id INTO v_table_id;

  RETURN v_table_id;
END;
$$;

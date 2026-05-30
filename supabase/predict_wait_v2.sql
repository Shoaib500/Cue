-- Improved wait time predictor.
-- Considers both 'occupied' and 'reserved' tables as in-use, and caps the
-- output so an over-trained model can't produce absurd predictions.

CREATE OR REPLACE FUNCTION predict_wait_time(
  p_restaurant_id  UUID,
  p_party_size     INT,
  p_queue_position INT DEFAULT 1
)
RETURNS INT
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE
  v_available_now      INT;
  v_predicted_duration INT;
  v_wait_mins          INT;
  v_max_reasonable     CONSTANT INT := 120; -- never predict more than 2 hours
BEGIN
  -- Step 1: fitting tables free right now
  SELECT COUNT(*) INTO v_available_now
  FROM   tables
  WHERE  restaurant_id = p_restaurant_id
    AND  status = 'available'
    AND  capacity >= p_party_size;

  IF v_available_now >= p_queue_position THEN
    RETURN 0;
  END IF;

  -- Step 2: baseline sitting duration (capped for safety)
  SELECT LEAST(predicted_mins, v_max_reasonable)
  INTO   v_predicted_duration
  FROM   predict_table_duration(
           p_restaurant_id,
           p_party_size,
           EXTRACT(DOW  FROM NOW())::INT,
           EXTRACT(HOUR FROM NOW())::INT
         );

  -- Step 3: for each fitting in-use table, predict when it'll free up.
  --   - Occupied tables: predicted_duration MINUS time elapsed since seated
  --   - Reserved tables: full predicted_duration (sitting hasn't started)
  WITH free_times AS (
    SELECT
      CASE
        WHEN status = 'occupied'
          THEN GREATEST(
                 v_predicted_duration
                 - (EXTRACT(EPOCH FROM (NOW() - occupied_at)) / 60)::INT,
                 0
               )
        ELSE v_predicted_duration  -- reserved
      END AS mins_until_free
    FROM tables
    WHERE restaurant_id = p_restaurant_id
      AND status IN ('occupied', 'reserved')
      AND capacity >= p_party_size
  ),
  ranked AS (
    SELECT mins_until_free,
           ROW_NUMBER() OVER (ORDER BY mins_until_free) AS rn
    FROM   free_times
  )
  SELECT mins_until_free INTO v_wait_mins
  FROM   ranked
  WHERE  rn = (p_queue_position - v_available_now);

  -- Fall back to predicted duration if not enough fitting in-use tables
  RETURN LEAST(COALESCE(v_wait_mins, v_predicted_duration), v_max_reasonable);
END;
$$;

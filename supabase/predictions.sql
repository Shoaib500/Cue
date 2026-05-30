-- Cue prediction engine
-- Run this in your Supabase SQL editor after schema.sql

-- ─────────────────────────────────────────────
-- predict_table_duration
-- ─────────────────────────────────────────────
-- Predicts how long a party of a given size will occupy a table,
-- using weighted K-nearest-neighbors over historical occupancy log.
--
-- Features used:
--   party_size, day_of_week, hour_of_day, had_preorder
--
-- Weight = 1 / (1 + sum of feature distances)
-- Returns weighted average duration_mins + confidence level + sample size.
CREATE OR REPLACE FUNCTION predict_table_duration(
  p_restaurant_id UUID,
  p_party_size    INT,
  p_day_of_week   INT,
  p_hour_of_day   INT,
  p_had_preorder  BOOLEAN DEFAULT FALSE
)
RETURNS TABLE(predicted_mins INT, confidence TEXT, sample_size INT)
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE
  v_sample_size INT;
  v_weighted_avg NUMERIC;
BEGIN
  SELECT COUNT(*)
  INTO   v_sample_size
  FROM   table_occupancy_log
  WHERE  restaurant_id = p_restaurant_id
    AND  duration_mins IS NOT NULL;

  -- Cold start: not enough data, return a baseline
  IF v_sample_size < 3 THEN
    RETURN QUERY SELECT 45 AS predicted_mins, 'low'::TEXT, v_sample_size;
    RETURN;
  END IF;

  -- Weighted average across similar historical sittings
  SELECT SUM(duration_mins * weight) / NULLIF(SUM(weight), 0)
  INTO   v_weighted_avg
  FROM (
    SELECT
      duration_mins,
      1.0 / (
        1.0
        + ABS(party_size  - p_party_size)  * 0.5
        + ABS(hour_of_day - p_hour_of_day) * 0.1
        + (CASE WHEN day_of_week  = p_day_of_week  THEN 0 ELSE 1 END) * 0.3
        + (CASE WHEN had_preorder = p_had_preorder THEN 0 ELSE 1 END) * 0.4
      ) AS weight
    FROM table_occupancy_log
    WHERE restaurant_id = p_restaurant_id
      AND duration_mins IS NOT NULL
  ) sub;

  RETURN QUERY SELECT
    ROUND(COALESCE(v_weighted_avg, 45))::INT,
    (CASE
      WHEN v_sample_size >= 50 THEN 'high'
      WHEN v_sample_size >= 15 THEN 'medium'
      ELSE 'low'
    END)::TEXT,
    v_sample_size;
END;
$$;

-- ─────────────────────────────────────────────
-- predict_wait_time
-- ─────────────────────────────────────────────
-- Predicts when a new party joining the queue will be seated.
-- Looks at currently occupied tables that fit the party size, predicts
-- when each will free using predict_table_duration, then returns the
-- (queue_position)-th earliest free time.
CREATE OR REPLACE FUNCTION predict_wait_time(
  p_restaurant_id  UUID,
  p_party_size     INT,
  p_queue_position INT DEFAULT 1
)
RETURNS INT
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE
  v_available_now INT;
  v_predicted_duration INT;
  v_wait_mins INT;
BEGIN
  -- How many fitting tables are free right now?
  SELECT COUNT(*) INTO v_available_now
  FROM tables
  WHERE restaurant_id = p_restaurant_id
    AND status = 'available'
    AND capacity >= p_party_size;

  IF v_available_now >= p_queue_position THEN
    RETURN 0;  -- tables already free for this party
  END IF;

  -- Predict baseline duration for this party size
  SELECT predicted_mins INTO v_predicted_duration
  FROM predict_table_duration(
    p_restaurant_id,
    p_party_size,
    EXTRACT(DOW  FROM NOW())::INT,
    EXTRACT(HOUR FROM NOW())::INT
  );

  -- For each fitting occupied table, calculate predicted free time
  WITH free_times AS (
    SELECT
      GREATEST(
        v_predicted_duration - EXTRACT(EPOCH FROM (NOW() - occupied_at)) / 60,
        0
      )::INT AS mins_until_free
    FROM tables
    WHERE restaurant_id = p_restaurant_id
      AND status = 'occupied'
      AND capacity >= p_party_size
    ORDER BY occupied_at  -- earliest seated frees first
  )
  SELECT mins_until_free INTO v_wait_mins
  FROM (
    SELECT mins_until_free, ROW_NUMBER() OVER (ORDER BY mins_until_free) AS rn
    FROM free_times
  ) ranked
  WHERE rn = (p_queue_position - v_available_now);

  -- Fallback if no row matched (more parties waiting than fitting tables)
  RETURN COALESCE(v_wait_mins, v_predicted_duration);
END;
$$;

-- ─────────────────────────────────────────────
-- prediction_stats
-- ─────────────────────────────────────────────
-- Quick stats for the admin overview
CREATE OR REPLACE FUNCTION prediction_stats(p_restaurant_id UUID)
RETURNS TABLE(
  total_sittings INT,
  avg_duration_mins INT,
  median_duration_mins INT,
  preorder_avg_mins INT,
  no_preorder_avg_mins INT,
  confidence TEXT
)
LANGUAGE SQL STABLE SECURITY DEFINER AS $$
  SELECT
    COUNT(*)::INT AS total_sittings,
    ROUND(AVG(duration_mins))::INT AS avg_duration_mins,
    ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY duration_mins))::INT AS median_duration_mins,
    ROUND(AVG(duration_mins) FILTER (WHERE had_preorder))::INT AS preorder_avg_mins,
    ROUND(AVG(duration_mins) FILTER (WHERE NOT had_preorder))::INT AS no_preorder_avg_mins,
    (CASE
      WHEN COUNT(*) >= 50 THEN 'high'
      WHEN COUNT(*) >= 15 THEN 'medium'
      ELSE 'low'
    END) AS confidence
  FROM table_occupancy_log
  WHERE restaurant_id = p_restaurant_id
    AND duration_mins IS NOT NULL;
$$;

import { supabase } from "./supabase";

export type Confidence = "low" | "medium" | "high";

export interface DurationPrediction {
  predicted_mins: number;
  confidence: Confidence;
  sample_size: number;
}

export interface PredictionStats {
  total_sittings: number;
  avg_duration_mins: number;
  median_duration_mins: number;
  preorder_avg_mins: number | null;
  no_preorder_avg_mins: number | null;
  confidence: Confidence;
}

/** Predicts how long a party will occupy a table (KNN over occupancy log) */
export async function predictTableDuration(
  restaurantId: string,
  partySize: number,
  hadPreorder = false
): Promise<DurationPrediction | null> {
  const now = new Date();
  const { data, error } = await supabase.rpc("predict_table_duration", {
    p_restaurant_id: restaurantId,
    p_party_size: partySize,
    p_day_of_week: now.getDay(),
    p_hour_of_day: now.getHours(),
    p_had_preorder: hadPreorder,
  });
  if (error || !data || !data[0]) {
    console.warn("[predict] duration error", error);
    return null;
  }
  return data[0] as DurationPrediction;
}

/** Predicts wait time in minutes for a party joining the queue at a given position */
export async function predictWaitTime(
  restaurantId: string,
  partySize: number,
  queuePosition: number
): Promise<number | null> {
  const { data, error } = await supabase.rpc("predict_wait_time", {
    p_restaurant_id: restaurantId,
    p_party_size: partySize,
    p_queue_position: queuePosition,
  });
  if (error || data === null) {
    console.warn("[predict] wait time error", error);
    return null;
  }
  return data as number;
}

/** Aggregate stats for admin dashboard */
export async function getPredictionStats(
  restaurantId: string
): Promise<PredictionStats | null> {
  const { data, error } = await supabase.rpc("prediction_stats", {
    p_restaurant_id: restaurantId,
  });
  if (error || !data || !data[0]) return null;
  return data[0] as PredictionStats;
}

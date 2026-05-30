import { useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, RefreshControl } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { getPredictionStats, PredictionStats } from "../../lib/predictions";

interface Stats {
  waitingCount: number;
  seatedToday: number;
  avgDurationMins: number | null;
  preorderRate: number | null;
  availableTables: number;
  totalTables: number;
}

export default function AdminOverviewScreen() {
  const { staff, signOut } = useAuth();
  const [stats, setStats] = useState<Stats>({
    waitingCount: 0,
    seatedToday: 0,
    avgDurationMins: null,
    preorderRate: null,
    availableTables: 0,
    totalTables: 0,
  });
  const [prediction, setPrediction] = useState<PredictionStats | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  async function load() {
    if (!staff) return;
    const rid = staff.restaurant_id;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const [
      { count: waiting },
      { count: seated },
      { data: occupancyData },
      { count: available },
      { count: total },
    ] = await Promise.all([
      supabase
        .from("queue_entries")
        .select("*", { count: "exact", head: true })
        .eq("restaurant_id", rid)
        .eq("status", "waiting"),
      supabase
        .from("queue_entries")
        .select("*", { count: "exact", head: true })
        .eq("restaurant_id", rid)
        .eq("status", "seated")
        .gte("seated_at", todayStart.toISOString()),
      supabase
        .from("table_occupancy_log")
        .select("duration_mins, had_preorder")
        .eq("restaurant_id", rid)
        .not("duration_mins", "is", null)
        .gte("seated_at", todayStart.toISOString()),
      supabase
        .from("tables")
        .select("*", { count: "exact", head: true })
        .eq("restaurant_id", rid)
        .eq("status", "available"),
      supabase
        .from("tables")
        .select("*", { count: "exact", head: true })
        .eq("restaurant_id", rid),
    ]);

    const durations = (occupancyData ?? [])
      .map((r) => r.duration_mins)
      .filter((d): d is number => d !== null);
    const avgDuration =
      durations.length > 0
        ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
        : null;

    const withPreorder = (occupancyData ?? []).filter((r) => r.had_preorder).length;
    const preorderRate =
      (occupancyData ?? []).length > 0
        ? Math.round((withPreorder / (occupancyData ?? []).length) * 100)
        : null;

    setStats({
      waitingCount: waiting ?? 0,
      seatedToday: seated ?? 0,
      avgDurationMins: avgDuration,
      preorderRate,
      availableTables: available ?? 0,
      totalTables: total ?? 0,
    });

    // Prediction insights (all-time, not just today)
    const predStats = await getPredictionStats(rid);
    setPrediction(predStats);
  }

  useEffect(() => { load(); }, [staff?.restaurant_id]);

  const confidenceColor: Record<string, string> = {
    low:    "text-gray-500",
    medium: "text-orange-500",
    high:   "text-green-600",
  };

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      <ScrollView
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }} />
        }
      >
        {/* Header */}
        <View className="bg-white px-5 py-4 border-b border-gray-100 flex-row items-center justify-between">
          <View>
            <Text className="text-xl font-bold text-gray-900">Overview</Text>
            <Text className="text-gray-400 text-sm">Today's snapshot</Text>
          </View>
          <TouchableOpacity onPress={signOut}>
            <Text className="text-gray-400 text-sm">Sign out</Text>
          </TouchableOpacity>
        </View>

        <View className="px-5 pt-5 gap-y-4">
          {/* Live row */}
          <View className="flex-row gap-x-3">
            <StatCard
              label="Waiting now"
              value={String(stats.waitingCount)}
              color="orange"
            />
            <StatCard
              label="Tables free"
              value={`${stats.availableTables}/${stats.totalTables}`}
              color="green"
            />
          </View>

          {/* Today row */}
          <View className="flex-row gap-x-3">
            <StatCard
              label="Seated today"
              value={String(stats.seatedToday)}
              color="blue"
            />
            <StatCard
              label="Avg. stay"
              value={stats.avgDurationMins ? `${stats.avgDurationMins} min` : "—"}
              color="gray"
            />
          </View>

          {/* Pre-order rate */}
          <View className="bg-white rounded-2xl p-5 shadow-sm">
            <Text className="text-gray-500 text-sm mb-1">Pre-order rate today</Text>
            <Text className="text-3xl font-bold text-orange-500">
              {stats.preorderRate !== null ? `${stats.preorderRate}%` : "—"}
            </Text>
            <Text className="text-gray-400 text-xs mt-1">
              Parties who ordered while waiting
            </Text>
          </View>

          {/* Prediction insights */}
          <View className="bg-white rounded-2xl p-5 shadow-sm">
            <View className="flex-row items-center justify-between mb-3">
              <Text className="text-gray-900 font-bold text-base">
                🤖 Prediction model
              </Text>
              {prediction && (
                <Text className={`font-semibold text-xs uppercase tracking-wider ${confidenceColor[prediction.confidence]}`}>
                  {prediction.confidence} confidence
                </Text>
              )}
            </View>

            {!prediction || prediction.total_sittings === 0 ? (
              <Text className="text-gray-400 text-sm italic">
                Not enough data yet. Each completed sitting improves predictions.
              </Text>
            ) : (
              <>
                <View className="flex-row gap-x-3 mb-3">
                  <View className="flex-1 bg-purple-50 rounded-xl p-3">
                    <Text className="text-purple-600 text-xs">Data points</Text>
                    <Text className="text-purple-700 text-2xl font-bold">
                      {prediction.total_sittings}
                    </Text>
                  </View>
                  <View className="flex-1 bg-purple-50 rounded-xl p-3">
                    <Text className="text-purple-600 text-xs">Median stay</Text>
                    <Text className="text-purple-700 text-2xl font-bold">
                      {prediction.median_duration_mins} min
                    </Text>
                  </View>
                </View>

                {prediction.preorder_avg_mins !== null &&
                 prediction.no_preorder_avg_mins !== null && (
                  <View className="bg-gray-50 rounded-xl p-3">
                    <Text className="text-gray-600 text-xs mb-2 font-medium">
                      Pre-order impact on table time
                    </Text>
                    <View className="flex-row items-center justify-between">
                      <View>
                        <Text className="text-gray-400 text-xs">With pre-order</Text>
                        <Text className="text-green-600 font-bold text-lg">
                          {prediction.preorder_avg_mins} min
                        </Text>
                      </View>
                      <Text className="text-gray-400">vs</Text>
                      <View>
                        <Text className="text-gray-400 text-xs">Without</Text>
                        <Text className="text-gray-700 font-bold text-lg">
                          {prediction.no_preorder_avg_mins} min
                        </Text>
                      </View>
                    </View>
                    {prediction.no_preorder_avg_mins > prediction.preorder_avg_mins && (
                      <Text className="text-green-600 text-xs mt-2 text-center">
                        Pre-orders free tables {prediction.no_preorder_avg_mins - prediction.preorder_avg_mins} min faster on average
                      </Text>
                    )}
                  </View>
                )}
              </>
            )}
          </View>

          {/* QR Code info */}
          <View className="bg-orange-50 border border-orange-100 rounded-2xl p-5">
            <Text className="text-orange-700 font-semibold mb-1">Your QR code URL</Text>
            <Text className="text-orange-600 font-mono text-sm" selectable>
              cue.app/join/{/* restaurant slug from staff record */}…
            </Text>
            <Text className="text-orange-500 text-xs mt-2">
              Print this and place it at your entrance so customers can join the queue.
            </Text>
          </View>
        </View>

        <View className="h-8" />
      </ScrollView>
    </SafeAreaView>
  );
}

function StatCard({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color: "orange" | "green" | "blue" | "gray";
}) {
  const colors = {
    orange: "text-orange-500",
    green: "text-green-600",
    blue: "text-blue-600",
    gray: "text-gray-700",
  };
  return (
    <View className="flex-1 bg-white rounded-2xl p-4 shadow-sm">
      <Text className="text-gray-500 text-xs mb-1">{label}</Text>
      <Text className={`text-2xl font-bold ${colors[color]}`}>{value}</Text>
    </View>
  );
}

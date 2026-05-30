import { useEffect, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { supabase } from "../../lib/supabase";
import { QueueEntry, Order } from "../../types/database";

interface QueueEntryWithTable extends QueueEntry {
  table?: { table_number: string } | null;
}
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import { minutesSince } from "../../lib/timing";

const STATUS_COLOR: Record<string, "orange" | "green" | "yellow" | "gray"> = {
  waiting: "orange",
  called: "yellow",
  seated: "green",
  left: "gray",
  no_show: "gray",
};

const STATUS_LABEL: Record<string, string> = {
  waiting: "Waiting",
  called: "Your table is ready!",
  seated: "Seated",
  left: "Left",
  no_show: "No-show",
};

const ORDER_COLOR: Record<string, "gray" | "orange" | "yellow" | "blue" | "green"> = {
  draft: "gray",
  confirmed: "orange",
  scheduled: "orange",
  sent_to_kitchen: "yellow",
  in_progress: "yellow",
  ready: "blue",
  served: "green",
};

const ORDER_LABEL: Record<string, string> = {
  draft: "Draft",
  confirmed: "Order confirmed",
  scheduled: "Order scheduled",
  sent_to_kitchen: "In the kitchen",
  in_progress: "Being prepared",
  ready: "Ready!",
  served: "Served",
};

export default function QueueStatusScreen() {
  const { queueEntryId, restaurantId } = useLocalSearchParams<{
    queueEntryId: string;
    restaurantId: string;
  }>();
  const router = useRouter();

  const [entry, setEntry] = useState<QueueEntryWithTable | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [waitingCount, setWaitingCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  async function load() {
    const [{ data: entryData }, { data: orderData }, { count }] =
      await Promise.all([
        supabase
          .from("queue_entries")
          .select("*")
          .eq("id", queueEntryId)
          .single(),
        supabase
          .from("orders")
          .select("*")
          .eq("queue_entry_id", queueEntryId)
          .not("status", "eq", "cancelled")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from("queue_entries")
          .select("*", { count: "exact", head: true })
          .eq("restaurant_id", restaurantId)
          .eq("status", "waiting"),
      ]);

    if (entryData) {
      let withTable: QueueEntryWithTable = entryData;
      // Fetch table info separately if reserved
      if (entryData.table_id) {
        const { data: t } = await supabase
          .from("tables")
          .select("table_number")
          .eq("id", entryData.table_id)
          .maybeSingle();
        if (t) withTable = { ...entryData, table: t };
      }
      setEntry(withTable);
    }
    if (orderData) setOrder(orderData);
    setWaitingCount(count ?? 0);
  }

  useEffect(() => {
    load();

    // Realtime subscription for queue entry updates
    const channel = supabase
      .channel(`queue:${queueEntryId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "queue_entries",
          filter: `id=eq.${queueEntryId}`,
        },
        (payload) => setEntry(payload.new as QueueEntry)
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "orders",
          filter: `queue_entry_id=eq.${queueEntryId}`,
        },
        (payload) => {
          if (payload.eventType !== "DELETE") setOrder(payload.new as Order);
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [queueEntryId, restaurantId]);

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  if (!entry) {
    return (
      <SafeAreaView className="flex-1 bg-white items-center justify-center">
        <Text className="text-gray-400">Loading your queue status…</Text>
      </SafeAreaView>
    );
  }

  const waitMins = entry.estimated_wait_mins ?? 0;
  const elapsed = minutesSince(new Date(entry.joined_at));
  const remaining = Math.max(waitMins - elapsed, 0);
  // A table is actually reserved when table_id is set on the queue entry
  const tableReady =
    entry.status === "waiting" && !!entry.table_id;

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      <ScrollView
        className="flex-1"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        <View className="px-5 pt-8 pb-4">
          {/* Header */}
          <Text className="text-orange-500 font-semibold text-sm mb-1">Cue</Text>
          <Text className="text-2xl font-bold text-gray-900">
            Hi, {entry.customer_name}!
          </Text>
          <Text className="text-gray-500 mt-1">
            Party of {entry.party_size}
            {waitingCount > 0 ? ` · ${waitingCount} parties waiting` : ""}
          </Text>
        </View>

        {/* Queue position card */}
        <View className="mx-5 bg-white rounded-2xl p-6 shadow-sm mb-4">
          <View className="flex-row items-center justify-between mb-4">
            <Text className="text-gray-600 font-medium">
              {tableReady || entry.status !== "waiting" ? "Status" : "Queue position"}
            </Text>
            <Badge
              label={tableReady ? "Table ready" : STATUS_LABEL[entry.status]}
              color={tableReady ? "green" : STATUS_COLOR[entry.status]}
            />
          </View>

          {tableReady ? (
            <View className="items-center py-4">
              <Text className="text-5xl mb-3">🪑</Text>
              <Text className="text-gray-900 font-bold text-xl text-center">
                A table is ready for you
              </Text>
              {entry.table?.table_number && (
                <View className="mt-3 bg-green-50 border border-green-200 rounded-xl px-4 py-2">
                  <Text className="text-green-700 font-bold text-2xl text-center">
                    Table {entry.table.table_number}
                  </Text>
                </View>
              )}
              <Text className="text-gray-500 text-center mt-3">
                Please head to the host to be seated.
              </Text>
            </View>
          ) : entry.status === "called" ? (
            <View className="items-center py-4">
              <Text className="text-5xl mb-3">✨</Text>
              <Text className="text-yellow-700 font-bold text-xl text-center">
                Your table is ready!
              </Text>
              <Text className="text-gray-500 text-center mt-2">
                The host is calling your party — please head in.
              </Text>
            </View>
          ) : entry.status === "waiting" ? (
            <>
              <Text className="text-6xl font-bold text-orange-500 text-center my-4">
                #{entry.position ?? "—"}
              </Text>
              {remaining > 0 ? (
                <View className="bg-orange-50 rounded-xl p-4">
                  <Text className="text-center text-gray-600 text-sm">
                    Estimated wait
                  </Text>
                  <Text className="text-center text-orange-600 text-3xl font-bold mt-1">
                    ~{remaining} min
                  </Text>
                </View>
              ) : (
                <View className="bg-yellow-50 rounded-xl p-4">
                  <Text className="text-center text-yellow-700 font-semibold">
                    Your table should be ready soon!
                  </Text>
                </View>
              )}
            </>
          ) : entry.status === "seated" ? (
            <View className="items-center py-4">
              <Text className="text-4xl mb-2">🎉</Text>
              <Text className="text-gray-900 font-semibold text-lg">
                You're seated!
              </Text>
              {entry.table_id && (
                <Text className="text-gray-500 mt-1">Enjoy your meal</Text>
              )}
            </View>
          ) : null}
        </View>

        {/* Order status card */}
        {order ? (
          <View className="mx-5 bg-white rounded-2xl p-6 shadow-sm mb-4">
            <View className="flex-row items-center justify-between mb-3">
              <Text className="text-gray-900 font-semibold text-base">
                Your pre-order
              </Text>
              <Badge
                label={ORDER_LABEL[order.status]}
                color={ORDER_COLOR[order.status]}
              />
            </View>

            {order.status === "scheduled" && (
              <View className="bg-orange-50 rounded-xl p-3">
                <Text className="text-orange-700 text-sm text-center">
                  The kitchen will receive your order at the right time so your
                  food is ready when you sit.
                </Text>
              </View>
            )}

            {order.status === "sent_to_kitchen" ||
            order.status === "in_progress" ? (
              <View className="bg-yellow-50 rounded-xl p-3">
                <Text className="text-yellow-700 text-sm text-center">
                  Your food is being prepared right now!
                </Text>
              </View>
            ) : null}

            {order.status === "ready" && (
              <View className="bg-green-50 rounded-xl p-3">
                <Text className="text-green-700 text-sm text-center font-semibold">
                  Your food is ready and waiting at your table!
                </Text>
              </View>
            )}

            <Text className="text-gray-500 text-sm mt-3">
              Total: ₹{order.total_amount.toLocaleString("en-IN")}
            </Text>
          </View>
        ) : (
          entry.status === "waiting" && (
            <View className="mx-5 bg-white rounded-2xl p-6 shadow-sm mb-4">
              <Text className="text-gray-900 font-semibold text-base mb-1">
                Order while you wait
              </Text>
              <Text className="text-gray-500 text-sm mb-4">
                Browse the menu now. We'll send your order to the kitchen at
                exactly the right time — food ready when you're seated.
              </Text>
              <Button
                label="Browse menu & order"
                onPress={() =>
                  router.push({
                    pathname: "/(customer)/menu",
                    params: {
                      queueEntryId: entry.id,
                      restaurantId: entry.restaurant_id,
                    },
                  })
                }
              />
            </View>
          )
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

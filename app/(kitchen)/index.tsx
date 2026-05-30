import { useEffect, useState } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { OrderWithItems } from "../../types/database";
import Badge from "../../components/ui/Badge";
import { minutesSince } from "../../lib/timing";

const STATUSES = ["sent_to_kitchen", "in_progress", "ready"] as const;

const STATUS_LABEL: Record<string, string> = {
  sent_to_kitchen: "New",
  in_progress: "Cooking",
  ready: "Ready",
};

const STATUS_COLOR: Record<string, "orange" | "yellow" | "green"> = {
  sent_to_kitchen: "orange",
  in_progress: "yellow",
  ready: "green",
};

const NEXT_STATUS: Record<string, string> = {
  sent_to_kitchen: "in_progress",
  in_progress: "ready",
  ready: "served",
};

const NEXT_LABEL: Record<string, string> = {
  sent_to_kitchen: "Start cooking",
  in_progress: "Mark ready",
  ready: "Mark served",
};

export default function KitchenDisplayScreen() {
  const { staff, signOut } = useAuth();
  const [orders, setOrders] = useState<OrderWithItems[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<typeof STATUSES[number]>("sent_to_kitchen");

  async function load() {
    if (!staff) return;
    const { data, error } = await supabase
      .from("orders")
      .select(`
        *,
        order_items (*),
        queue_entry:queue_entries (customer_name, party_size, table_id)
      `)
      .eq("restaurant_id", staff.restaurant_id)
      .in("status", ["sent_to_kitchen", "in_progress", "ready"])
      .order("updated_at", { ascending: true });

    console.log("[kitchen] load:", { count: data?.length, error });
    setOrders((data as OrderWithItems[]) ?? []);
  }

  useEffect(() => {
    if (!staff) return;
    load();

    // Auto-fire any scheduled orders whose fire time has passed.
    async function fireOverdueOrders() {
      const { data, error } = await supabase
        .from("orders")
        .update({ status: "sent_to_kitchen" })
        .eq("restaurant_id", staff!.restaurant_id)
        .eq("status", "scheduled")
        .lte("scheduled_fire_at", new Date().toISOString())
        .select();
      console.log("[kitchen] auto-fire:", { fired: data?.length, error });
    }
    fireOverdueOrders();
    const interval = setInterval(fireOverdueOrders, 10000);

    const channel = supabase
      .channel("kitchen:orders")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "orders",
          filter: `restaurant_id=eq.${staff.restaurant_id}`,
        },
        () => load()
      )
      .subscribe();

    return () => {
      clearInterval(interval);
      supabase.removeChannel(channel);
    };
  }, [staff?.restaurant_id]);

  async function advanceStatus(order: OrderWithItems) {
    const next = NEXT_STATUS[order.status];
    if (!next) return;
    await supabase
      .from("orders")
      .update({ status: next })
      .eq("id", order.id);
    load();
  }

  const filtered = orders.filter((o) => o.status === activeTab);

  const counts = {
    sent_to_kitchen: orders.filter((o) => o.status === "sent_to_kitchen").length,
    in_progress: orders.filter((o) => o.status === "in_progress").length,
    ready: orders.filter((o) => o.status === "ready").length,
  };

  return (
    <SafeAreaView className="flex-1 bg-gray-900">
      {/* Header */}
      <View className="px-5 py-4 flex-row items-center justify-between">
        <View>
          <Text className="text-white text-xl font-bold">Kitchen Display</Text>
          <Text className="text-gray-400 text-sm">
            {orders.length} active order{orders.length !== 1 ? "s" : ""}
          </Text>
        </View>
        <TouchableOpacity onPress={signOut}>
          <Text className="text-gray-400 text-sm">Sign out</Text>
        </TouchableOpacity>
      </View>

      {/* Tabs */}
      <View className="flex-row px-5 mb-4 gap-x-2">
        {STATUSES.map((s) => (
          <TouchableOpacity
            key={s}
            className={`flex-1 py-2.5 rounded-xl items-center ${
              activeTab === s ? "bg-orange-500" : "bg-gray-800"
            }`}
            onPress={() => setActiveTab(s)}
          >
            <Text
              className={`font-semibold text-sm ${
                activeTab === s ? "text-white" : "text-gray-400"
              }`}
            >
              {STATUS_LABEL[s]}
            </Text>
            {counts[s] > 0 && (
              <View className="absolute -top-1.5 -right-1.5 bg-red-500 w-5 h-5 rounded-full items-center justify-center">
                <Text className="text-white text-xs font-bold">{counts[s]}</Text>
              </View>
            )}
          </TouchableOpacity>
        ))}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
            tintColor="#FF6B35"
          />
        }
        contentContainerStyle={{ padding: 16, gap: 12 }}
        renderItem={({ item }) => {
          const waitedMins = minutesSince(new Date(item.created_at));
          return (
            <View className="bg-gray-800 rounded-2xl p-4">
              {/* Order header */}
              <View className="flex-row items-start justify-between mb-3">
                <View>
                  <Text className="text-white font-bold text-base">
                    {(item.queue_entry as any)?.customer_name ?? "Customer"}
                  </Text>
                  <Text className="text-gray-400 text-sm">
                    Party of {(item.queue_entry as any)?.party_size ?? "?"} ·{" "}
                    {waitedMins} min ago
                  </Text>
                </View>
                <Badge label={STATUS_LABEL[item.status]} color={STATUS_COLOR[item.status]} />
              </View>

              {/* Order items */}
              <View className="bg-gray-900 rounded-xl p-3 mb-3">
                {item.order_items.map((oi) => (
                  <View
                    key={oi.id}
                    className="flex-row items-center justify-between py-1"
                  >
                    <Text className="text-gray-300 text-base">
                      {oi.quantity}× {oi.item_name}
                    </Text>
                    <Text className="text-gray-500 text-sm">
                      {oi.prep_time_mins} min
                    </Text>
                  </View>
                ))}
              </View>

              {item.status !== "ready" && (
                <TouchableOpacity
                  className="bg-orange-500 rounded-xl py-3 items-center"
                  onPress={() => advanceStatus(item)}
                >
                  <Text className="text-white font-semibold">
                    {NEXT_LABEL[item.status]}
                  </Text>
                </TouchableOpacity>
              )}

              {item.status === "ready" && (
                <View className="bg-green-900 rounded-xl py-3 items-center">
                  <Text className="text-green-400 font-semibold">
                    Ready to serve ✓
                  </Text>
                </View>
              )}
            </View>
          );
        }}
        ListEmptyComponent={
          <View className="items-center py-16">
            <Text className="text-4xl mb-3">✅</Text>
            <Text className="text-gray-400 font-semibold text-lg">All clear</Text>
            <Text className="text-gray-600 text-sm mt-1">
              No orders in this category
            </Text>
          </View>
        }
      />
    </SafeAreaView>
  );
}

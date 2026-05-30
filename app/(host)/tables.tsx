import { useEffect, useState } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Alert,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { Table } from "../../types/database";
import Badge from "../../components/ui/Badge";
import { minutesSince } from "../../lib/timing";

const STATUS_COLOR: Record<Table["status"], "green" | "red" | "yellow" | "gray"> = {
  available: "green",
  occupied: "red",
  reserved: "yellow",
  cleaning: "gray",
};

export default function TablesScreen() {
  const { staff } = useAuth();
  const [tables, setTables] = useState<Table[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  async function load() {
    if (!staff) return;
    const { data } = await supabase
      .from("tables")
      .select("*")
      .eq("restaurant_id", staff.restaurant_id)
      .order("table_number");
    setTables(data ?? []);
  }

  useEffect(() => {
    if (!staff) return;
    load();
    const channel = supabase
      .channel("host:tables")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "tables",
          filter: `restaurant_id=eq.${staff.restaurant_id}`,
        },
        () => load()
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [staff?.restaurant_id]);

  async function freeTable(table: Table) {
    Alert.alert(
      "Mark table as free?",
      `Table ${table.table_number} will be available for the next party.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Yes, free it",
          onPress: async () => {
            const now = new Date().toISOString();

            // Close the occupancy log entry
            if (table.occupied_at) {
              const seatedAt = new Date(table.occupied_at);
              const durationMins = minutesSince(seatedAt);
              await supabase
                .from("table_occupancy_log")
                .update({
                  vacated_at: now,
                  duration_mins: durationMins,
                })
                .eq("table_id", table.id)
                .is("vacated_at", null);
            }

            await supabase
              .from("tables")
              .update({ status: "available", occupied_at: null })
              .eq("id", table.id);

            load();
          },
        },
      ]
    );
  }

  async function setTableStatus(table: Table, status: Table["status"]) {
    await supabase
      .from("tables")
      .update({ status })
      .eq("id", table.id);
    load();
  }

  const summary = {
    available: tables.filter((t) => t.status === "available").length,
    occupied: tables.filter((t) => t.status === "occupied").length,
    total: tables.length,
  };

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      {/* Header */}
      <View className="bg-white px-5 py-4 border-b border-gray-100">
        <Text className="text-xl font-bold text-gray-900">Tables</Text>
        <Text className="text-gray-500 text-sm mt-0.5">
          {summary.available} available · {summary.occupied} occupied · {summary.total} total
        </Text>
      </View>

      <FlatList
        data={tables}
        keyExtractor={(item) => item.id}
        numColumns={2}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }} />
        }
        contentContainerStyle={{ padding: 16, gap: 12 }}
        columnWrapperStyle={{ gap: 12 }}
        renderItem={({ item }) => {
          const occupiedMins = item.occupied_at
            ? minutesSince(new Date(item.occupied_at))
            : null;

          return (
            <View className="flex-1 bg-white rounded-2xl p-4 shadow-sm">
              <View className="flex-row items-start justify-between mb-2">
                <Text className="text-gray-900 font-bold text-lg">
                  {item.table_number}
                </Text>
                <Badge label={item.status} color={STATUS_COLOR[item.status]} />
              </View>

              <Text className="text-gray-400 text-sm mb-3">
                Seats {item.capacity}
              </Text>

              {occupiedMins !== null && (
                <Text className="text-gray-600 text-sm mb-3">
                  Occupied {occupiedMins} min
                </Text>
              )}

              {item.status === "occupied" && (
                <TouchableOpacity
                  className="bg-green-50 border border-green-200 rounded-xl py-2 items-center"
                  onPress={() => freeTable(item)}
                >
                  <Text className="text-green-700 font-medium text-sm">
                    Mark free
                  </Text>
                </TouchableOpacity>
              )}

              {item.status === "available" && (
                <TouchableOpacity
                  className="bg-gray-50 border border-gray-200 rounded-xl py-2 items-center"
                  onPress={() => setTableStatus(item, "cleaning")}
                >
                  <Text className="text-gray-600 font-medium text-sm">
                    Cleaning
                  </Text>
                </TouchableOpacity>
              )}

              {item.status === "cleaning" && (
                <TouchableOpacity
                  className="bg-green-50 border border-green-200 rounded-xl py-2 items-center"
                  onPress={() => setTableStatus(item, "available")}
                >
                  <Text className="text-green-700 font-medium text-sm">
                    Done cleaning
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

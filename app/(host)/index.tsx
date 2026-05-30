import { useEffect, useState } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Alert,
  TextInput,
  Modal,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { QueueEntry, Table } from "../../types/database";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import { minutesSince } from "../../lib/timing";
import { predictWaitTime } from "../../lib/predictions";

export default function HostQueueScreen() {
  const { staff, signOut } = useAuth();
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [tables, setTables] = useState<Table[]>([]);
  const [predictions, setPredictions] = useState<Record<string, number>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<QueueEntry | null>(null);
  const [waitInput, setWaitInput] = useState("");
  const [seatModalVisible, setSeatModalVisible] = useState(false);
  const [waitModalVisible, setWaitModalVisible] = useState(false);

  async function load() {
    if (!staff) return;
    const [{ data: queueData }, { data: tablesData }] = await Promise.all([
      supabase
        .from("queue_entries")
        .select("*, table:tables(id, table_number, capacity)")
        .eq("restaurant_id", staff.restaurant_id)
        .in("status", ["waiting", "called"])
        .order("position"),
      supabase
        .from("tables")
        .select("*")
        .eq("restaurant_id", staff.restaurant_id)
        .order("table_number"),
    ]);
    setQueue(queueData ?? []);
    setTables(tablesData ?? []);

    // Fetch a fresh prediction per waiting party (parallel)
    if (queueData && queueData.length > 0) {
      const results = await Promise.all(
        queueData.map(async (q, i) => {
          const predicted = await predictWaitTime(
            staff!.restaurant_id,
            q.party_size,
            i + 1
          );
          return [q.id, predicted ?? -1] as const;
        })
      );
      setPredictions(Object.fromEntries(results.filter(([, v]) => v >= 0)));
    } else {
      setPredictions({});
    }
  }

  useEffect(() => {
    if (!staff) return;
    load();

    const channel = supabase
      .channel("host:queue")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "queue_entries",
          filter: `restaurant_id=eq.${staff.restaurant_id}`,
        },
        () => load()
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [staff?.restaurant_id]);

  async function callParty(entry: QueueEntry) {
    await supabase
      .from("queue_entries")
      .update({ status: "called", called_at: new Date().toISOString() })
      .eq("id", entry.id);
  }

  async function seatParty(entry: QueueEntry, table: Table) {
    const now = new Date().toISOString();

    // Did this party pre-order? (used as a feature in the prediction model)
    const { count: orderCount } = await supabase
      .from("orders")
      .select("*", { count: "exact", head: true })
      .eq("queue_entry_id", entry.id)
      .not("status", "in", "(draft,cancelled)");

    await Promise.all([
      supabase.from("queue_entries").update({
        status: "seated",
        seated_at: now,
        table_id: table.id,
      }).eq("id", entry.id),
      supabase.from("tables").update({
        status: "occupied",
        occupied_at: now,
      }).eq("id", table.id),
      supabase.from("table_occupancy_log").insert({
        restaurant_id: staff!.restaurant_id,
        table_id: table.id,
        queue_entry_id: entry.id,
        party_size: entry.party_size,
        seated_at: now,
        day_of_week: new Date().getDay(),
        hour_of_day: new Date().getHours(),
        had_preorder: (orderCount ?? 0) > 0,
      }),
    ]);
    setSeatModalVisible(false);
    setSelectedEntry(null);
    load();
  }

  async function updateWaitTime(entry: QueueEntry, mins: number) {
    await supabase
      .from("queue_entries")
      .update({ estimated_wait_mins: mins })
      .eq("id", entry.id);
    // The DB trigger recalculates scheduled_fire_at for their order
    setWaitModalVisible(false);
    setSelectedEntry(null);
    load();
  }

  async function markNoShow(entry: QueueEntry) {
    Alert.alert(
      "Mark as no-show?",
      `${entry.customer_name} will be removed from the queue.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Yes",
          style: "destructive",
          onPress: async () => {
            await supabase
              .from("queue_entries")
              .update({ status: "no_show", left_at: new Date().toISOString() })
              .eq("id", entry.id);
            // Release any reserved table back to available
            if (entry.table_id) {
              await supabase
                .from("tables")
                .update({ status: "available" })
                .eq("id", entry.table_id)
                .eq("status", "reserved");
            }
            load();
          },
        },
      ]
    );
  }

  const availableTables = tables.filter((t) => t.status === "available");

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      {/* Header */}
      <View className="bg-white px-5 py-4 border-b border-gray-100 flex-row items-center justify-between">
        <View>
          <Text className="text-xl font-bold text-gray-900">Queue</Text>
          <Text className="text-gray-500 text-sm">
            {queue.length} waiting · {availableTables.length} tables free
          </Text>
        </View>
        <TouchableOpacity onPress={signOut}>
          <Text className="text-gray-400 text-sm">Sign out</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={queue}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
        contentContainerStyle={{ padding: 16, gap: 12 }}
        renderItem={({ item, index }) => {
          const waited = minutesSince(new Date(item.joined_at));
          const reservedTable = (item as any).table as
            | { id: string; table_number: string; capacity: number }
            | null;
          return (
            <View className="bg-white rounded-2xl p-4 shadow-sm">
              <View className="flex-row items-start justify-between mb-3">
                <View className="flex-row items-center gap-x-3">
                  <View className="w-10 h-10 bg-orange-100 rounded-full items-center justify-center">
                    <Text className="text-orange-600 font-bold">
                      {index + 1}
                    </Text>
                  </View>
                  <View>
                    <Text className="text-gray-900 font-semibold text-base">
                      {item.customer_name}
                    </Text>
                    <Text className="text-gray-500 text-sm">
                      Party of {item.party_size} · waited {waited} min
                    </Text>
                  </View>
                </View>
                <Badge
                  label={
                    reservedTable
                      ? `Reserved ${reservedTable.table_number}`
                      : item.status === "called"
                      ? "Called"
                      : "Waiting"
                  }
                  color={
                    reservedTable
                      ? "green"
                      : item.status === "called"
                      ? "yellow"
                      : "orange"
                  }
                />
              </View>

              {item.estimated_wait_mins && !reservedTable && (
                <TouchableOpacity
                  className="bg-gray-50 rounded-xl p-3 mb-3 flex-row items-center justify-between"
                  onPress={() => {
                    setSelectedEntry(item);
                    setWaitInput(String(item.estimated_wait_mins));
                    setWaitModalVisible(true);
                  }}
                >
                  <View className="flex-1">
                    <Text className="text-gray-600 text-sm">
                      Est. wait: {item.estimated_wait_mins} min
                    </Text>
                    {predictions[item.id] !== undefined && (
                      <Text className="text-purple-600 text-xs mt-0.5">
                        🤖 Model predicts: {predictions[item.id]} min
                      </Text>
                    )}
                  </View>
                  <Text className="text-orange-500 text-sm font-medium">
                    Edit ›
                  </Text>
                </TouchableOpacity>
              )}

              <View className="flex-row gap-x-2">
                {item.status === "waiting" && (
                  <View className="flex-1">
                    <Button
                      label="Call"
                      onPress={() => callParty(item)}
                      variant="secondary"
                      fullWidth
                    />
                  </View>
                )}
                <View className="flex-1">
                  <Button
                    label={reservedTable ? `Seat at ${reservedTable.table_number}` : "Seat"}
                    onPress={() => {
                      if (reservedTable) {
                        // One-tap seat at the reserved table
                        seatParty(item, reservedTable as Table);
                      } else {
                        setSelectedEntry(item);
                        setSeatModalVisible(true);
                      }
                    }}
                    fullWidth
                  />
                </View>
                <TouchableOpacity
                  className="bg-gray-100 rounded-xl px-3 items-center justify-center"
                  onPress={() => markNoShow(item)}
                >
                  <Text className="text-gray-500 text-lg">✗</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        }}
        ListEmptyComponent={
          <View className="items-center py-16">
            <Text className="text-4xl mb-3">🎉</Text>
            <Text className="text-gray-900 font-semibold text-lg">Queue is empty</Text>
            <Text className="text-gray-400 text-sm mt-1">No one waiting right now</Text>
          </View>
        }
      />

      {/* Seat modal — pick a table */}
      <Modal
        visible={seatModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setSeatModalVisible(false)}
      >
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-3xl p-6">
            <Text className="text-xl font-bold text-gray-900 mb-1">
              Assign table
            </Text>
            <Text className="text-gray-500 text-sm mb-5">
              Seating {selectedEntry?.customer_name} (party of{" "}
              {selectedEntry?.party_size})
            </Text>

            {availableTables.length === 0 ? (
              <View className="py-8 items-center">
                <Text className="text-gray-400">No tables available right now</Text>
              </View>
            ) : (
              <View className="flex-row flex-wrap gap-3">
                {availableTables.map((t) => (
                  <TouchableOpacity
                    key={t.id}
                    className={`border-2 rounded-2xl p-4 items-center w-24 ${
                      (selectedEntry?.party_size ?? 0) <= t.capacity
                        ? "border-orange-500 bg-orange-50"
                        : "border-gray-200 bg-gray-50"
                    }`}
                    onPress={() => selectedEntry && seatParty(selectedEntry, t)}
                  >
                    <Text className="text-gray-900 font-bold text-lg">
                      {t.table_number}
                    </Text>
                    <Text className="text-gray-500 text-xs mt-1">
                      Seats {t.capacity}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            <View className="mt-5">
              <Button
                label="Cancel"
                onPress={() => setSeatModalVisible(false)}
                variant="ghost"
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Wait time edit modal */}
      <Modal
        visible={waitModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setWaitModalVisible(false)}
      >
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-3xl p-6">
            <Text className="text-xl font-bold text-gray-900 mb-1">
              Update wait time
            </Text>
            <Text className="text-gray-500 text-sm mb-5">
              Changing this recalculates when the kitchen gets their order.
            </Text>
            <TextInput
              className="bg-gray-50 border border-gray-200 rounded-xl px-4 py-3.5 text-2xl text-gray-900 text-center font-bold mb-5"
              value={waitInput}
              onChangeText={setWaitInput}
              keyboardType="number-pad"
              placeholder="minutes"
            />
            <View className="flex-row gap-x-3">
              <View className="flex-1">
                <Button
                  label="Cancel"
                  onPress={() => setWaitModalVisible(false)}
                  variant="ghost"
                />
              </View>
              <View className="flex-1">
                <Button
                  label="Update"
                  onPress={() =>
                    selectedEntry &&
                    updateWaitTime(selectedEntry, parseInt(waitInput, 10))
                  }
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

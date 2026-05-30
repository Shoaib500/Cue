import { useEffect, useState } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Alert,
  Modal,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { Table } from "../../types/database";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";

export default function AdminTablesScreen() {
  const { staff } = useAuth();
  const [tables, setTables] = useState<Table[]>([]);
  const [modalVisible, setModalVisible] = useState(false);
  const [tableNumber, setTableNumber] = useState("");
  const [capacity, setCapacity] = useState("4");
  const [saving, setSaving] = useState(false);

  async function load() {
    if (!staff) return;
    const { data } = await supabase
      .from("tables")
      .select("*")
      .eq("restaurant_id", staff.restaurant_id)
      .order("table_number");
    setTables(data ?? []);
  }

  useEffect(() => { load(); }, [staff?.restaurant_id]);

  async function addTable() {
    if (!tableNumber.trim()) {
      Alert.alert("Enter a table number");
      return;
    }
    setSaving(true);
    await supabase.from("tables").insert({
      restaurant_id: staff!.restaurant_id,
      table_number: tableNumber.trim().toUpperCase(),
      capacity: parseInt(capacity, 10) || 4,
    });
    setSaving(false);
    setModalVisible(false);
    setTableNumber("");
    setCapacity("4");
    load();
  }

  async function deleteTable(table: Table) {
    if (table.status === "occupied") {
      Alert.alert("Cannot delete", "This table is currently occupied.");
      return;
    }
    Alert.alert("Delete table?", `Table ${table.table_number} will be removed.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          await supabase.from("tables").delete().eq("id", table.id);
          load();
        },
      },
    ]);
  }

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      <View className="bg-white px-5 py-4 border-b border-gray-100 flex-row items-center justify-between">
        <Text className="text-xl font-bold text-gray-900">Tables</Text>
        <TouchableOpacity
          className="bg-orange-500 rounded-xl px-4 py-2"
          onPress={() => setModalVisible(true)}
        >
          <Text className="text-white font-semibold">+ Add table</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={tables}
        keyExtractor={(item) => item.id}
        numColumns={2}
        contentContainerStyle={{ padding: 16, gap: 12 }}
        columnWrapperStyle={{ gap: 12 }}
        renderItem={({ item }) => (
          <View className="flex-1 bg-white rounded-2xl p-4 shadow-sm">
            <Text className="text-gray-900 font-bold text-xl mb-1">
              {item.table_number}
            </Text>
            <Text className="text-gray-500 text-sm mb-3">
              Seats {item.capacity}
            </Text>
            <View
              className={`px-2 py-1 rounded-full self-start mb-3 ${
                item.status === "available"
                  ? "bg-green-100"
                  : item.status === "occupied"
                  ? "bg-red-100"
                  : "bg-gray-100"
              }`}
            >
              <Text
                className={`text-xs font-medium ${
                  item.status === "available"
                    ? "text-green-700"
                    : item.status === "occupied"
                    ? "text-red-700"
                    : "text-gray-600"
                }`}
              >
                {item.status}
              </Text>
            </View>
            <TouchableOpacity
              className="bg-red-50 rounded-xl py-2 items-center"
              onPress={() => deleteTable(item)}
            >
              <Text className="text-red-500 text-sm font-medium">Remove</Text>
            </TouchableOpacity>
          </View>
        )}
        ListEmptyComponent={
          <View className="items-center py-16">
            <Text className="text-gray-400 text-base">No tables yet</Text>
            <Text className="text-gray-300 text-sm mt-1">
              Tap + Add table to get started
            </Text>
          </View>
        }
      />

      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setModalVisible(false)}
      >
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-3xl p-6">
            <Text className="text-xl font-bold text-gray-900 mb-5">
              Add table
            </Text>
            <Input
              label="Table number"
              placeholder="e.g. T9, A3, VIP1"
              value={tableNumber}
              onChangeText={setTableNumber}
              autoCapitalize="characters"
            />
            <Input
              label="Capacity (seats)"
              placeholder="4"
              value={capacity}
              onChangeText={setCapacity}
              keyboardType="number-pad"
            />
            <View className="flex-row gap-x-3 mt-2">
              <View className="flex-1">
                <Button
                  label="Cancel"
                  onPress={() => setModalVisible(false)}
                  variant="ghost"
                />
              </View>
              <View className="flex-1">
                <Button label="Add table" onPress={addTable} loading={saving} />
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

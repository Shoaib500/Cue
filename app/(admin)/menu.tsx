import { useEffect, useState } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Alert,
  Modal,
  ScrollView,
  Switch,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { MenuItem, MenuCategory } from "../../types/database";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";

export default function AdminMenuScreen() {
  const { staff } = useAuth();
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [modalVisible, setModalVisible] = useState(false);
  const [editing, setEditing] = useState<MenuItem | null>(null);

  // Form state
  const [form, setForm] = useState({
    name: "",
    description: "",
    price: "",
    prep_time_mins: "15",
    category_id: "",
    is_available: true,
  });
  const [saving, setSaving] = useState(false);

  async function load() {
    if (!staff) return;
    const [{ data: cats }, { data: menuItems }] = await Promise.all([
      supabase
        .from("menu_categories")
        .select("*")
        .eq("restaurant_id", staff.restaurant_id)
        .order("sort_order"),
      supabase
        .from("menu_items")
        .select("*")
        .eq("restaurant_id", staff.restaurant_id)
        .order("sort_order"),
    ]);
    setCategories(cats ?? []);
    setItems(menuItems ?? []);
  }

  useEffect(() => { load(); }, [staff?.restaurant_id]);

  function openNew() {
    setEditing(null);
    setForm({
      name: "",
      description: "",
      price: "",
      prep_time_mins: "15",
      category_id: categories[0]?.id ?? "",
      is_available: true,
    });
    setModalVisible(true);
  }

  function openEdit(item: MenuItem) {
    setEditing(item);
    setForm({
      name: item.name,
      description: item.description ?? "",
      price: String(item.price),
      prep_time_mins: String(item.prep_time_mins),
      category_id: item.category_id ?? "",
      is_available: item.is_available,
    });
    setModalVisible(true);
  }

  async function save() {
    if (!form.name || !form.price) {
      Alert.alert("Missing fields", "Name and price are required.");
      return;
    }
    setSaving(true);
    const payload = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      price: parseFloat(form.price),
      prep_time_mins: parseInt(form.prep_time_mins, 10) || 15,
      category_id: form.category_id || null,
      is_available: form.is_available,
      restaurant_id: staff!.restaurant_id,
    };

    if (editing) {
      await supabase.from("menu_items").update(payload).eq("id", editing.id);
    } else {
      await supabase.from("menu_items").insert(payload);
    }

    setSaving(false);
    setModalVisible(false);
    load();
  }

  async function deleteItem(item: MenuItem) {
    Alert.alert(
      "Delete item?",
      `"${item.name}" will be removed from the menu.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            await supabase.from("menu_items").delete().eq("id", item.id);
            load();
          },
        },
      ]
    );
  }

  async function toggleAvailability(item: MenuItem) {
    await supabase
      .from("menu_items")
      .update({ is_available: !item.is_available })
      .eq("id", item.id);
    load();
  }

  const grouped = categories.map((cat) => ({
    category: cat,
    items: items.filter((i) => i.category_id === cat.id),
  }));
  const uncategorized = items.filter((i) => !i.category_id);

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      {/* Header */}
      <View className="bg-white px-5 py-4 border-b border-gray-100 flex-row items-center justify-between">
        <Text className="text-xl font-bold text-gray-900">Menu</Text>
        <TouchableOpacity
          className="bg-orange-500 rounded-xl px-4 py-2"
          onPress={openNew}
        >
          <Text className="text-white font-semibold">+ Add item</Text>
        </TouchableOpacity>
      </View>

      <ScrollView className="flex-1 px-5 pt-4">
        {grouped.map(({ category, items: catItems }) => (
          <View key={category.id} className="mb-5">
            <Text className="text-gray-500 text-xs font-semibold uppercase tracking-wider mb-2">
              {category.name}
            </Text>
            {catItems.map((item) => (
              <MenuItemRow
                key={item.id}
                item={item}
                onEdit={() => openEdit(item)}
                onDelete={() => deleteItem(item)}
                onToggle={() => toggleAvailability(item)}
              />
            ))}
            {catItems.length === 0 && (
              <Text className="text-gray-400 text-sm italic">No items yet</Text>
            )}
          </View>
        ))}
        {uncategorized.length > 0 && (
          <View className="mb-5">
            <Text className="text-gray-500 text-xs font-semibold uppercase tracking-wider mb-2">
              Uncategorized
            </Text>
            {uncategorized.map((item) => (
              <MenuItemRow
                key={item.id}
                item={item}
                onEdit={() => openEdit(item)}
                onDelete={() => deleteItem(item)}
                onToggle={() => toggleAvailability(item)}
              />
            ))}
          </View>
        )}
        <View className="h-8" />
      </ScrollView>

      {/* Add/Edit modal */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setModalVisible(false)}
      >
        <SafeAreaView className="flex-1 bg-white">
          <View className="px-5 py-4 border-b border-gray-100 flex-row items-center justify-between">
            <Text className="text-xl font-bold text-gray-900">
              {editing ? "Edit item" : "New item"}
            </Text>
            <TouchableOpacity onPress={() => setModalVisible(false)}>
              <Text className="text-gray-500">Cancel</Text>
            </TouchableOpacity>
          </View>

          <ScrollView className="flex-1 px-5 pt-5" keyboardShouldPersistTaps="handled">
            <Input
              label="Item name"
              placeholder="e.g. Paneer Tikka"
              value={form.name}
              onChangeText={(v) => setForm((f) => ({ ...f, name: v }))}
            />
            <Input
              label="Description (optional)"
              placeholder="Short description"
              value={form.description}
              onChangeText={(v) => setForm((f) => ({ ...f, description: v }))}
              multiline
            />
            <View className="flex-row gap-x-3">
              <View className="flex-1">
                <Input
                  label="Price (₹)"
                  placeholder="0"
                  value={form.price}
                  onChangeText={(v) => setForm((f) => ({ ...f, price: v }))}
                  keyboardType="numeric"
                />
              </View>
              <View className="flex-1">
                <Input
                  label="Prep time (min)"
                  placeholder="15"
                  value={form.prep_time_mins}
                  onChangeText={(v) => setForm((f) => ({ ...f, prep_time_mins: v }))}
                  keyboardType="number-pad"
                />
              </View>
            </View>

            {/* Category picker */}
            <Text className="text-sm font-medium text-gray-700 mb-2">Category</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-4">
              <View className="flex-row gap-x-2">
                {categories.map((cat) => (
                  <TouchableOpacity
                    key={cat.id}
                    className={`px-4 py-2 rounded-xl border ${
                      form.category_id === cat.id
                        ? "bg-orange-500 border-orange-500"
                        : "bg-white border-gray-200"
                    }`}
                    onPress={() => setForm((f) => ({ ...f, category_id: cat.id }))}
                  >
                    <Text
                      className={`font-medium ${
                        form.category_id === cat.id ? "text-white" : "text-gray-700"
                      }`}
                    >
                      {cat.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>

            <View className="flex-row items-center justify-between bg-gray-50 rounded-xl p-4 mb-6">
              <Text className="text-gray-700 font-medium">Available now</Text>
              <Switch
                value={form.is_available}
                onValueChange={(v) => setForm((f) => ({ ...f, is_available: v }))}
                trackColor={{ true: "#FF6B35" }}
              />
            </View>

            <Button label={editing ? "Save changes" : "Add to menu"} onPress={save} loading={saving} />
            <View className="h-8" />
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

function MenuItemRow({
  item,
  onEdit,
  onDelete,
  onToggle,
}: {
  item: MenuItem;
  onEdit: () => void;
  onDelete: () => void;
  onToggle: () => void;
}) {
  return (
    <View className="bg-white rounded-2xl p-4 mb-2.5 shadow-sm flex-row items-center">
      <View className="flex-1 mr-3">
        <View className="flex-row items-center gap-x-2">
          <Text className="text-gray-900 font-semibold text-base">{item.name}</Text>
          {!item.is_available && (
            <Text className="text-gray-400 text-xs">(unavailable)</Text>
          )}
        </View>
        <Text className="text-gray-500 text-sm mt-0.5">
          ₹{item.price} · {item.prep_time_mins} min prep
        </Text>
      </View>
      <Switch
        value={item.is_available}
        onValueChange={onToggle}
        trackColor={{ true: "#FF6B35" }}
        style={{ marginRight: 8 }}
      />
      <TouchableOpacity
        className="bg-gray-100 rounded-lg px-3 py-1.5 mr-2"
        onPress={onEdit}
      >
        <Text className="text-gray-700 text-sm font-medium">Edit</Text>
      </TouchableOpacity>
      <TouchableOpacity
        className="bg-red-50 rounded-lg px-3 py-1.5"
        onPress={onDelete}
      >
        <Text className="text-red-500 text-sm font-medium">Delete</Text>
      </TouchableOpacity>
    </View>
  );
}

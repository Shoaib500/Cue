import { useEffect, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  SectionList,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { supabase } from "../../lib/supabase";
import { MenuItem, MenuCategory, CartItem, QueueEntry } from "../../types/database";
import Button from "../../components/ui/Button";
import { calculateFireAt } from "../../lib/timing";

export default function MenuScreen() {
  const { queueEntryId, restaurantId } = useLocalSearchParams<{
    queueEntryId: string;
    restaurantId: string;
  }>();
  const router = useRouter();

  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [queueEntry, setQueueEntry] = useState<QueueEntry | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    async function load() {
      const [{ data: cats }, { data: menuItems }, { data: entry }] =
        await Promise.all([
          supabase
            .from("menu_categories")
            .select("*")
            .eq("restaurant_id", restaurantId)
            .order("sort_order"),
          supabase
            .from("menu_items")
            .select("*")
            .eq("restaurant_id", restaurantId)
            .eq("is_available", true)
            .order("sort_order"),
          supabase
            .from("queue_entries")
            .select("*")
            .eq("id", queueEntryId)
            .single(),
        ]);
      setCategories(cats ?? []);
      setItems(menuItems ?? []);
      if (entry) setQueueEntry(entry);
    }
    load();
  }, [restaurantId, queueEntryId]);

  function addToCart(item: MenuItem) {
    setCart((prev) => {
      const existing = prev.find((c) => c.menuItem.id === item.id);
      if (existing) {
        return prev.map((c) =>
          c.menuItem.id === item.id ? { ...c, quantity: c.quantity + 1 } : c
        );
      }
      return [...prev, { menuItem: item, quantity: 1 }];
    });
  }

  function removeFromCart(itemId: string) {
    setCart((prev) => {
      const existing = prev.find((c) => c.menuItem.id === itemId);
      if (!existing) return prev;
      if (existing.quantity === 1) return prev.filter((c) => c.menuItem.id !== itemId);
      return prev.map((c) =>
        c.menuItem.id === itemId ? { ...c, quantity: c.quantity - 1 } : c
      );
    });
  }

  function cartQty(itemId: string) {
    return cart.find((c) => c.menuItem.id === itemId)?.quantity ?? 0;
  }

  const cartTotal = cart.reduce(
    (sum, c) => sum + c.menuItem.price * c.quantity,
    0
  );
  const cartCount = cart.reduce((sum, c) => sum + c.quantity, 0);

  async function handleConfirmOrder() {
    if (cart.length === 0) return;
    if (!queueEntry) return;
    setLoading(true);

    const fireAt = calculateFireAt(
      new Date(queueEntry.joined_at),
      queueEntry.estimated_wait_mins ?? 20,
      cart
    );

    const { data: order, error: orderError } = await supabase
      .from("orders")
      .insert({
        queue_entry_id: queueEntryId,
        restaurant_id: restaurantId,
        status: "scheduled",
        scheduled_fire_at: fireAt.toISOString(),
        total_amount: cartTotal,
      })
      .select()
      .single();

    if (orderError || !order) {
      setLoading(false);
      Alert.alert("Error", "Could not place order. Please try again.");
      return;
    }

    const itemInserts = cart.map((c) => ({
      order_id: order.id,
      menu_item_id: c.menuItem.id,
      item_name: c.menuItem.name,
      item_price: c.menuItem.price,
      prep_time_mins: c.menuItem.prep_time_mins,
      quantity: c.quantity,
    }));

    const { error: itemsError } = await supabase
      .from("order_items")
      .insert(itemInserts);

    setLoading(false);

    if (itemsError) {
      Alert.alert("Error", "Could not save order items. Please try again.");
      return;
    }

    router.back();
  }

  const sections = categories.map((cat) => ({
    title: cat.name,
    data: items.filter((i) => i.category_id === cat.id),
  })).filter((s) => s.data.length > 0);

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      {/* Header */}
      <View className="bg-white px-5 py-4 border-b border-gray-100 flex-row items-center justify-between">
        <Text className="text-xl font-bold text-gray-900">Menu</Text>
        <TouchableOpacity onPress={() => router.back()}>
          <Text className="text-gray-500 text-base">Close</Text>
        </TouchableOpacity>
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        renderSectionHeader={({ section }) => (
          <View className="px-5 pt-5 pb-2">
            <Text className="text-gray-900 font-bold text-lg">
              {section.title}
            </Text>
          </View>
        )}
        renderItem={({ item }) => {
          const qty = cartQty(item.id);
          return (
            <View className="mx-5 mb-3 bg-white rounded-2xl p-4 shadow-sm flex-row items-center">
              <View className="flex-1 mr-3">
                <Text className="text-gray-900 font-semibold text-base">
                  {item.name}
                </Text>
                {item.description ? (
                  <Text className="text-gray-500 text-sm mt-0.5" numberOfLines={2}>
                    {item.description}
                  </Text>
                ) : null}
                <View className="flex-row items-center mt-2">
                  <Text className="text-orange-500 font-bold text-base">
                    ₹{item.price}
                  </Text>
                  <Text className="text-gray-400 text-xs ml-2">
                    · {item.prep_time_mins} min prep
                  </Text>
                </View>
              </View>

              {qty === 0 ? (
                <TouchableOpacity
                  className="bg-orange-500 w-8 h-8 rounded-full items-center justify-center"
                  onPress={() => addToCart(item)}
                >
                  <Text className="text-white text-xl font-bold">+</Text>
                </TouchableOpacity>
              ) : (
                <View className="flex-row items-center gap-x-3">
                  <TouchableOpacity
                    className="bg-gray-100 w-8 h-8 rounded-full items-center justify-center"
                    onPress={() => removeFromCart(item.id)}
                  >
                    <Text className="text-gray-700 text-xl font-bold">−</Text>
                  </TouchableOpacity>
                  <Text className="text-gray-900 font-bold text-base w-5 text-center">
                    {qty}
                  </Text>
                  <TouchableOpacity
                    className="bg-orange-500 w-8 h-8 rounded-full items-center justify-center"
                    onPress={() => addToCart(item)}
                  >
                    <Text className="text-white text-xl font-bold">+</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          );
        }}
        ListFooterComponent={<View className="h-32" />}
      />

      {/* Sticky cart bar */}
      {cartCount > 0 && (
        <View className="absolute bottom-0 left-0 right-0 bg-white border-t border-gray-100 px-5 py-4">
          <Button
            label={`Confirm order · ₹${cartTotal.toLocaleString("en-IN")} (${cartCount} item${cartCount > 1 ? "s" : ""})`}
            onPress={handleConfirmOrder}
            loading={loading}
          />
        </View>
      )}
    </SafeAreaView>
  );
}

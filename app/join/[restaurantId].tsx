import { useState } from "react";
import {
  View,
  Text,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "../../lib/supabase";
import { predictWaitTime } from "../../lib/predictions";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import { Restaurant } from "../../types/database";
import { useEffect } from "react";

export default function JoinQueueScreen() {
  const { restaurantId } = useLocalSearchParams<{ restaurantId: string }>();
  const router = useRouter();

  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [name, setName] = useState("");
  const [partySize, setPartySize] = useState("2");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [fetchingRestaurant, setFetchingRestaurant] = useState(true);

  useEffect(() => {
    async function loadRestaurant() {
      // restaurantId may be a slug or UUID — detect which
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const column = uuidRegex.test(restaurantId) ? "id" : "slug";
      const { data } = await supabase
        .from("restaurants")
        .select("*")
        .eq(column, restaurantId)
        .maybeSingle();
      setRestaurant(data ?? null);
      setFetchingRestaurant(false);
    }
    if (restaurantId) loadRestaurant();
  }, [restaurantId]);

  async function handleJoin() {
    const size = parseInt(partySize, 10);
    if (!name.trim()) {
      Alert.alert("Name required", "Please enter your name.");
      return;
    }
    if (!size || size < 1 || size > 20) {
      Alert.alert("Invalid party size", "Enter a number between 1 and 20.");
      return;
    }
    if (!restaurant) return;

    setLoading(true);

    // Count parties truly in queue — those WITHOUT a reserved table.
    // Parties with a reservation aren't really waiting; their table is held.
    const { count } = await supabase
      .from("queue_entries")
      .select("*", { count: "exact", head: true })
      .eq("restaurant_id", restaurant.id)
      .eq("status", "waiting")
      .is("table_id", null);

    const position = (count ?? 0) + 1;

    // Look for the smallest fitting table that's free, and reserve it if found.
    // Uses a SECURITY DEFINER function to bypass RLS safely.
    let reservedTableId: string | null = null;
    if ((count ?? 0) === 0) {
      const { data, error: reserveError } = await supabase.rpc(
        "reserve_fitting_table",
        {
          p_restaurant_id: restaurant.id,
          p_party_size: size,
        }
      );
      if (reserveError) {
        console.warn("[join] reserve error", reserveError);
      } else if (typeof data === "string" && data.length > 0) {
        reservedTableId = data;
      }
    }

    // If a table was reserved, skip the wait. Otherwise predict.
    let estimatedWait: number;
    if (reservedTableId) {
      estimatedWait = 0;
    } else {
      const predicted = await predictWaitTime(restaurant.id, size, position);
      estimatedWait = predicted ?? (count ?? 0) * 5 + 10;
    }

    const { data, error } = await supabase
      .from("queue_entries")
      .insert({
        restaurant_id: restaurant.id,
        customer_name: name.trim(),
        party_size: size,
        phone: phone.trim() || null,
        position,
        estimated_wait_mins: estimatedWait,
        table_id: reservedTableId,
      })
      .select()
      .single();

    setLoading(false);

    if (error || !data) {
      Alert.alert("Error", "Could not join queue. Please try again.");
      return;
    }

    // Persist queue entry so customer can return to their status
    await AsyncStorage.setItem("cue_queue_entry_id", data.id);
    await AsyncStorage.setItem("cue_restaurant_id", restaurant.id);

    router.replace({
      pathname: "/(customer)/queue",
      params: { queueEntryId: data.id, restaurantId: restaurant.id },
    });
  }

  if (fetchingRestaurant) {
    return (
      <SafeAreaView className="flex-1 bg-white items-center justify-center">
        <Text className="text-gray-400">Loading restaurant…</Text>
      </SafeAreaView>
    );
  }

  if (!restaurant) {
    return (
      <SafeAreaView className="flex-1 bg-white items-center justify-center px-8">
        <Text className="text-2xl font-bold text-gray-900 mb-2">Not found</Text>
        <Text className="text-gray-500 text-center">
          This QR code doesn't match any restaurant. Ask the staff for help.
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-white">
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1"
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1 }}
          keyboardShouldPersistTaps="handled"
        >
          <View className="flex-1 px-6 pt-12 pb-8 justify-between">
            <View>
              {/* Restaurant header */}
              <View className="w-14 h-14 bg-orange-500 rounded-2xl items-center justify-center mb-6">
                <Text className="text-white text-2xl font-bold">C</Text>
              </View>
              <Text className="text-orange-500 font-semibold text-sm mb-1">
                {restaurant.name}
              </Text>
              <Text className="text-3xl font-bold text-gray-900 mb-2">
                Join the queue
              </Text>
              <Text className="text-gray-500 text-base">
                Get a table and order ahead — your food will be ready when you sit.
              </Text>

              {/* Form */}
              <View className="mt-8">
                <Input
                  label="Your name"
                  placeholder="e.g. Rahul"
                  value={name}
                  onChangeText={setName}
                  autoCapitalize="words"
                />
                <Input
                  label="Party size"
                  placeholder="How many guests?"
                  value={partySize}
                  onChangeText={setPartySize}
                  keyboardType="number-pad"
                />
                <Input
                  label="Phone (optional)"
                  placeholder="We'll text you when your table is ready"
                  value={phone}
                  onChangeText={setPhone}
                  keyboardType="phone-pad"
                />
              </View>
            </View>

            <View className="mt-6">
              <Button label="Join queue" onPress={handleJoin} loading={loading} />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

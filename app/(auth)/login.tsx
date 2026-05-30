import { useState } from "react";
import {
  View,
  Text,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Alert,
  TouchableOpacity,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { supabase } from "../../lib/supabase";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";

export default function LoginScreen() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleLogin() {
    if (!email || !password) {
      Alert.alert("Missing fields", "Please enter your email and password.");
      return;
    }
    setLoading(true);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setLoading(false);
      Alert.alert("Login failed", error.message);
      return;
    }
    // Look up staff role then route to the right screen
    const { data: staff } = await supabase
      .from("staff")
      .select("role")
      .eq("id", data.user.id)
      .maybeSingle();
    setLoading(false);
    if (!staff) {
      Alert.alert(
        "No staff account",
        "This user isn't linked to any restaurant. Contact your admin."
      );
      return;
    }
    if (staff.role === "host") router.replace("/(host)/");
    else if (staff.role === "kitchen") router.replace("/(kitchen)/");
    else router.replace("/(admin)/");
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
          <View className="flex-1 px-6 pt-16 pb-8 justify-between">
            {/* Header */}
            <View>
              <View className="w-14 h-14 bg-orange-500 rounded-2xl items-center justify-center mb-6">
                <Text className="text-white text-2xl font-bold">C</Text>
              </View>
              <Text className="text-3xl font-bold text-gray-900 mb-1">
                Staff Login
              </Text>
              <Text className="text-gray-500 text-base">
                Sign in to manage your restaurant
              </Text>
            </View>

            {/* Form */}
            <View className="mt-10">
              <Input
                label="Email"
                placeholder="you@restaurant.com"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
              />
              <Input
                label="Password"
                placeholder="••••••••"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoComplete="password"
              />
              <View className="mt-2">
                <Button label="Sign in" onPress={handleLogin} loading={loading} />
              </View>
            </View>

            <Text className="text-center text-gray-400 text-sm mt-8">
              Contact your admin to get access
            </Text>

            {/* Dev shortcut to view the customer flow */}
            <TouchableOpacity
              className="mt-6 self-center"
              onPress={() => router.push("/join/spice-garden")}
            >
              <Text className="text-orange-500 text-sm font-medium">
                → View as customer (dev)
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

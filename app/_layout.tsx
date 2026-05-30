import "../global.css";
import { useEffect } from "react";
import { Stack, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { AuthProvider, useAuth } from "../lib/auth";

function RootNavigator() {
  const { session, staff, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;

    const inAuth = segments[0] === "(auth)";
    // Customer-facing routes don't require login
    const isPublic = ["join", "(customer)"].includes(segments[0]);

    if (!session && !inAuth && !isPublic) {
      router.replace("/(auth)/login");
    } else if (session && staff && inAuth) {
      // Route staff to their role-specific screen
      if (staff.role === "host") router.replace("/(host)/");
      else if (staff.role === "kitchen") router.replace("/(kitchen)/");
      else router.replace("/(admin)/");
    }
  }, [session, staff, loading, segments]);

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="join" />
      <Stack.Screen name="(customer)" />
      <Stack.Screen name="(host)" />
      <Stack.Screen name="(kitchen)" />
      <Stack.Screen name="(admin)" />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <StatusBar style="dark" />
      <RootNavigator />
    </AuthProvider>
  );
}

import { Stack } from "expo-router";

export default function CustomerLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="queue" />
      <Stack.Screen name="menu" options={{ presentation: "modal" }} />
      <Stack.Screen name="confirmation" />
    </Stack>
  );
}

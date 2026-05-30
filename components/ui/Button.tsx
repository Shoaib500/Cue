import { TouchableOpacity, Text, ActivityIndicator } from "react-native";

interface Props {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
}

const base = "rounded-xl py-4 px-6 items-center justify-center flex-row";

const variants = {
  primary:   "bg-orange-500 active:bg-orange-600",
  secondary: "bg-gray-100 active:bg-gray-200",
  ghost:     "bg-transparent border border-gray-300 active:bg-gray-50",
  danger:    "bg-red-500 active:bg-red-600",
};

const labelVariants = {
  primary:   "text-white font-semibold text-base",
  secondary: "text-gray-800 font-semibold text-base",
  ghost:     "text-gray-700 font-semibold text-base",
  danger:    "text-white font-semibold text-base",
};

export default function Button({
  label,
  onPress,
  variant = "primary",
  loading = false,
  disabled = false,
  fullWidth = true,
}: Props) {
  return (
    <TouchableOpacity
      className={`${base} ${variants[variant]} ${fullWidth ? "w-full" : ""} ${disabled || loading ? "opacity-50" : ""}`}
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.8}
    >
      {loading && (
        <ActivityIndicator
          size="small"
          color={variant === "primary" || variant === "danger" ? "#fff" : "#374151"}
          style={{ marginRight: 8 }}
        />
      )}
      <Text className={labelVariants[variant]}>{label}</Text>
    </TouchableOpacity>
  );
}

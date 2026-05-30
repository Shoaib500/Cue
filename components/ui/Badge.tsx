import { View, Text } from "react-native";

type Color = "orange" | "green" | "yellow" | "red" | "gray" | "blue";

const colors: Record<Color, { bg: string; text: string }> = {
  orange: { bg: "bg-orange-100", text: "text-orange-700" },
  green:  { bg: "bg-green-100",  text: "text-green-700"  },
  yellow: { bg: "bg-yellow-100", text: "text-yellow-700" },
  red:    { bg: "bg-red-100",    text: "text-red-700"    },
  gray:   { bg: "bg-gray-100",   text: "text-gray-600"   },
  blue:   { bg: "bg-blue-100",   text: "text-blue-700"   },
};

interface Props {
  label: string;
  color?: Color;
}

export default function Badge({ label, color = "gray" }: Props) {
  const { bg, text } = colors[color];
  return (
    <View className={`${bg} px-2.5 py-1 rounded-full self-start`}>
      <Text className={`${text} text-xs font-medium`}>{label}</Text>
    </View>
  );
}

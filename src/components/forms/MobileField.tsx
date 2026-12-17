import { cloneElement, type ReactElement, type ReactNode } from "react";
import {
  StyleSheet,
  View,
  useWindowDimensions,
  type TextProps,
  type ViewStyle,
} from "react-native";
import { useAppearance } from "@/theme/AppearanceProvider";

/** Keep wider layouts intact while moving phone labels into the control border. */
export function MobileField({
  label,
  children,
}: {
  label: ReactElement<TextProps>;
  children: ReactElement<{ style?: ViewStyle | ViewStyle[] }>;
}) {
  const { width } = useWindowDimensions();
  const { palette } = useAppearance();
  if (width >= 768)
    return (
      <>
        {label}
        {children}
      </>
    );
  const backgroundColor =
    StyleSheet.flatten(children.props.style)?.backgroundColor ||
    palette.surface;
  return (
    <View style={{ marginTop: 8, minWidth: 0 }}>
      {children as ReactNode}
      {cloneElement(label, {
        pointerEvents: "none",
        style: [
          label.props.style,
          {
            position: "absolute",
            top: -8,
            left: 8,
            maxWidth: "92%",
            marginTop: 0,
            marginBottom: 0,
            paddingHorizontal: 4,
            fontSize: 12,
            lineHeight: 16,
            backgroundColor,
            color: palette.onSurfaceMuted,
          },
        ],
        numberOfLines: 1,
      })}
    </View>
  );
}

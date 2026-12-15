import type { PropsWithChildren } from "react";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { useAppearance } from "@/theme/AppearanceProvider";

/** The native modal has its own window, separate from the workspace's safe area. */
export function ShiftDialogSurface({ children }: PropsWithChildren) {
  const { palette } = useAppearance();
  return (
    <SafeAreaProvider style={{ flex: 1, backgroundColor: palette.scrim }}>
      <SafeAreaView style={{ flex: 1 }}>{children}</SafeAreaView>
    </SafeAreaProvider>
  );
}

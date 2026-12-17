
import { NavigationMenuButton } from "@/features/shell/components/NavigationMenu";
import { PropsWithChildren, useState } from "react";
import { HeaderModeSelector, type HeaderMode } from "@/features/shell/components/HeaderModeSelector";
import { RestaurantHeaderModeContext } from "./RestaurantHeaderMode";
import { StyleSheet, View } from "react-native";
import { Text } from "react-native-paper";
import { SafeAreaView } from "react-native-safe-area-context";

import { ConnectionBanner } from "@/features/restaurant/components/ConnectionBanner";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";
import { restaurantRoleLabel } from "@/features/restaurant/logic/restaurantRoles";
import { useAppearance } from "@/theme/AppearanceProvider";
import { spacing, typography } from "@/theme/tokens";

/** Top bar and connectivity banner around every restaurant screen. */
export function RestaurantChrome({ children, showProfileButton = true }: PropsWithChildren<{ showProfileButton?: boolean }>) {
  const { palette } = useAppearance();
  const restaurant = useRestaurant();
  const title = restaurant.settings.restaurant_name || restaurant.posProfile;
  const [mode, setMode] = useState<HeaderMode | null>(null);

  return (
    <RestaurantHeaderModeContext.Provider value={setMode}><SafeAreaView edges={["top"]} style={[styles.root, { backgroundColor: palette.background }]}>
      <View style={[styles.bar, { backgroundColor: palette.surface, borderBottomColor: palette.border }]}>
        {showProfileButton && <NavigationMenuButton/>}
        <View style={styles.titles}>
          <Text numberOfLines={1} style={[styles.title, { color: palette.onSurface }]}>
            {title}
          </Text>
          <Text numberOfLines={1} style={[styles.subtitle, { color: palette.onSurfaceMuted }]}>
            {restaurantRoleLabel(restaurant.roles)}
          </Text>
        </View>
        {showProfileButton && mode && <HeaderModeSelector {...mode} />}
      </View>
      <ConnectionBanner />
      <View style={styles.content}>{children}</View>
    </SafeAreaView></RestaurantHeaderModeContext.Provider>
  );
}

const styles = StyleSheet.create({
  bar: {
    alignItems: "center",
    borderBottomWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    height: 52,
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
  },
  content: { flex: 1 },
  root: { flex: 1 },
  subtitle: { fontFamily: typography.fontFamily.regular, fontSize: typography.size.tiny },
  title: { fontFamily: typography.fontFamily.semibold, fontSize: typography.size.body },
  titles: { flex: 1, minWidth: 0 },
});

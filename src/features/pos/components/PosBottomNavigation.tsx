import { MaterialCommunityIcons } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "react-native-paper";

import { PosNavigationTab } from "@/features/pos/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { radii, spacing, typography } from "@/theme/tokens";

const navigationItems = [
  { icon: "home-outline", label: "Home", tab: "Home" },
  { icon: "receipt-text-outline", label: "Sales", tab: "Invoices" },
  { icon: "credit-card-outline", label: "Payments", tab: "Payments" },
  { icon: "account-group-outline", label: "Customers", tab: "Customers" },
  { icon: "logout-variant", label: "Close Shift", tab: "Close Shift" },
] as const;

type PosBottomNavigationProps = {
  activeTab: PosNavigationTab;
  customersEnabled?: boolean;
  onTabChange: (tab: PosNavigationTab) => void;
  paymentsEnabled?: boolean;
};

function isImplementedTab(
  tab: PosNavigationTab,
  customersEnabled: boolean,
  paymentsEnabled: boolean,
): boolean {
  return (
    tab === "Home" ||
    tab === "Invoices" ||
    tab === "Close Shift" ||
    (tab === "Customers" && customersEnabled) ||
    (tab === "Payments" && paymentsEnabled)
  );
}

/** Native tabs become interactive only when their required profile feature is available. */
export function PosBottomNavigation({
  activeTab,
  customersEnabled = false,
  onTabChange,
  paymentsEnabled = false,
}: PosBottomNavigationProps) {
  return <WorkspaceBottomBar
    activeTab={activeTab}
    items={navigationItems.map(item => ({ ...item, disabled: !isImplementedTab(item.tab, customersEnabled, paymentsEnabled) }))}
    onTabChange={onTabChange}
  />;
}

export function WorkspaceBottomBar<T extends string>({ activeTab, items, onTabChange, bottomInset = 0 }: {
  activeTab: string | undefined;
  items: readonly { tab: T; label: string; icon: ComponentProps<typeof MaterialCommunityIcons>["name"]; disabled?: boolean; menuExpanded?: boolean }[];
  onTabChange: (tab: T) => void;
  bottomInset?: number;
}) {
  const { palette } = useAppearance();

  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.navigation,
        { backgroundColor: palette.surface, borderTopColor: palette.border, paddingBottom: bottomInset },
      ]}
    >
      {items.map(({ icon, label, tab, disabled, menuExpanded }) => {
        const isActive = menuExpanded === undefined && tab === activeTab;
        const color = isActive ? palette.onPrimary : palette.onSurfaceMuted;
        const itemContent = (
          <>
            <MaterialCommunityIcons color={color} name={icon} size={19} />
            <Text style={[styles.label, { color }]}>{label}</Text>
          </>
        );

        if (!disabled) {
          return (
            <Pressable
              accessibilityLabel={label}
              accessibilityRole={menuExpanded === undefined ? "tab" : "button"}
              accessibilityState={menuExpanded === undefined ? { selected: isActive } : { expanded: menuExpanded }}
              key={tab}
              onPress={() => onTabChange(tab)}
              style={[
                styles.item,
                isActive && { backgroundColor: palette.primary },
              ]}
            >
              {itemContent}
            </Pressable>
          );
        }

        return (
          <View
            accessibilityLabel={label}
            accessibilityRole="tab"
            accessibilityState={{ disabled: true }}
            key={tab}
            style={styles.item}
          >
            {itemContent}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  item: {
    alignItems: "center",
    borderRadius: radii.md,
    flex: 1,
    gap: 2,
    justifyContent: "center",
    minHeight: 52,
    paddingHorizontal: 2,
  },
  label: {
    fontFamily: typography.fontFamily.medium,
    fontSize: 10,
  },
  navigation: {
    borderTopWidth: 1,
    flexDirection: "row",
    gap: 4,
    paddingHorizontal: spacing.xs,
    paddingTop: spacing.xs,
  },
});

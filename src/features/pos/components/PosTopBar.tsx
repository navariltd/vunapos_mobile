import { NavigationMenuButton } from "@/features/shell/components/NavigationMenu";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useState } from "react";
import { Menu } from "react-native-paper";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { BrandMark } from "@/components/brand/BrandMark";

import { WorkspaceSettingsSheet } from "@/features/shell/components/WorkspaceSettingsSheet";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { PosOrderType } from "@/features/pos/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { radii, spacing } from "@/theme/tokens";

type PosTopBarProps = {
  heldCount?: number;
  onOpenHeld?: () => void;
  shiftCashier?: string;
  showMenu?:boolean;
  showOrderType?: boolean;
  settingsVisible:boolean;
  setSettingsVisible:(visible:boolean)=>void;
  orderType: PosOrderType;
  onLocalDataCleared: () => void;
  onOrderTypeChange: (orderType: PosOrderType) => void;
  allowOrderTypeChange?: boolean;
};

export function PosTopBar({
  shiftCashier, showMenu,
  showOrderType = true,
  heldCount, onOpenHeld,
  settingsVisible,setSettingsVisible,
  orderType,
  onLocalDataCleared,
  onOrderTypeChange,
  allowOrderTypeChange,
}: PosTopBarProps) {
  const { clearLocalPosData, signOut } = useAppSession();
  const { palette } = useAppearance();
  const { width } = useWindowDimensions();
  const [orderMenuVisible, setOrderMenuVisible] = useState(false);

  function selectOrderType(nextOrderType: PosOrderType) {
    onOrderTypeChange(nextOrderType);
    setSettingsVisible(false);
  }

  async function clearSavedPosData() {
    await clearLocalPosData();
    onLocalDataCleared();
  }

  return (
    <View
      style={[
        styles.bar,
        { backgroundColor: palette.surface, borderBottomColor: palette.border },
      ]}
    >
      {showMenu && <NavigationMenuButton/>}
      {width >= 600 && <View accessible accessibilityRole="image" accessibilityLabel="VunaPOS">
        <BrandMark size="small" />
      </View>}
      <View style={{ flex: 1 }} />
      {showMenu && onOpenHeld ? <Pressable accessibilityRole="button"
        accessibilityLabel={`Held invoices: ${heldCount === undefined ? "loading" : heldCount >= 20 ? "20 or more" : heldCount}`}
        onPress={onOpenHeld}
        style={[styles.orderType, { borderColor: palette.border }]}>
        <MaterialCommunityIcons name="pause-circle-outline" size={18} color={palette.onSurface} />
        {width >= 600 && <Text style={{ color: palette.onSurface, fontWeight: "600" }}>Held</Text>}
        <Text style={{ color: palette.onSurface, backgroundColor: palette.surfaceContainer, borderRadius: radii.pill, paddingHorizontal: 6, fontSize: 12, fontVariant: ["tabular-nums"] }}>
          {heldCount === undefined ? "—" : heldCount >= 20 ? "20+" : heldCount}
        </Text>
      </Pressable> : null}
      {showMenu && showOrderType ? <Menu
        visible={orderMenuVisible}
        onDismiss={() => setOrderMenuVisible(false)}
        anchor={<Pressable
          accessibilityRole="button"
          accessibilityLabel={`Order type: ${orderType}`}
          accessibilityState={{ disabled: allowOrderTypeChange === false, expanded: orderMenuVisible }}
          disabled={allowOrderTypeChange === false}
          onPress={() => setOrderMenuVisible(true)}
          style={[styles.orderType, { borderColor: palette.border, backgroundColor: palette.surfaceContainer }]}
        >
          <Text style={{ color: palette.onSurface, fontSize: 14, fontWeight: "500" }}>{orderType}</Text>
          <MaterialCommunityIcons name="chevron-down" size={20} color={palette.onSurfaceMuted} />
        </Pressable>}
      >
        {(["Invoice", "Order"] as const).map(option => <Menu.Item
          key={option}
          title={option}
          onPress={() => { setOrderMenuVisible(false); selectOrderType(option); }}
        />)}
      </Menu> : shiftCashier ? <Text numberOfLines={1} style={{ flex: 1, color: palette.onSurface, textAlign: "right" }}>{shiftCashier}</Text> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open user profile"
        onPress={() => setSettingsVisible(true)}
        style={[
          styles.profileButton,
          {
            borderColor: palette.border,
            backgroundColor: palette.surfaceContainer,
          },
        ]}
      >
        <MaterialCommunityIcons
          color={palette.onSurface}
          name="account-circle-outline"
          size={24}
        />
      </Pressable>
      <WorkspaceSettingsSheet
        onClose={() => setSettingsVisible(false)}
        onClearLocalData={clearSavedPosData}
        onOrderTypeChange={selectOrderType}
        onSignOut={signOut}
        allowOrderTypeChange={allowOrderTypeChange}
        orderType={orderType}
        visible={settingsVisible}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    alignItems: "center",
    borderBottomWidth: 1,
    flexDirection: "row",
    height: 48,
    justifyContent: "space-between",
    paddingHorizontal: spacing.xs,
    gap: spacing.xs,
  },
  orderType: {
    minHeight: 44,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderRadius: radii.md,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  profileButton: {
    alignItems: "center",
    borderRadius: radii.pill,
    flexDirection: "row",
    height: 44,
    justifyContent: "center",
    width: 44,
  },
});

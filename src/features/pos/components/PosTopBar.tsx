import { NavigationMenuButton } from "@/features/shell/components/NavigationMenu";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { BrandMark } from "@/components/brand/BrandMark";

import { WorkspaceSettingsSheet } from "@/features/shell/components/WorkspaceSettingsSheet";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { PosOrderType } from "@/features/pos/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { radii, spacing } from "@/theme/tokens";

type PosTopBarProps = {
  shiftCashier?: string;
  showMenu?:boolean;
  settingsVisible:boolean;
  setSettingsVisible:(visible:boolean)=>void;
  orderType: PosOrderType;
  onLocalDataCleared: () => void;
  onOrderTypeChange: (orderType: PosOrderType) => void;
  allowOrderTypeChange?: boolean;
};

export function PosTopBar({
  shiftCashier, showMenu,
  settingsVisible,setSettingsVisible,
  orderType,
  onLocalDataCleared,
  onOrderTypeChange,
  allowOrderTypeChange,
}: PosTopBarProps) {
  const { clearLocalPosData, signOut } = useAppSession();
  const { palette } = useAppearance();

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
      <View accessible accessibilityRole="image" accessibilityLabel="VunaPOS">
        <BrandMark size="small" />
      </View>
      {shiftCashier && (
        <Text numberOfLines={1} style={{ flex: 1, textAlign: "right", marginHorizontal: spacing.sm, color: palette.onSurface, fontWeight: "600" }}>
          {shiftCashier}
        </Text>
      )}
      {!showMenu && shiftCashier && <Pressable
        accessibilityLabel="Open workspace settings"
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
      </Pressable>}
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
    paddingHorizontal: spacing.md,
  },
  profileButton: {
    alignItems: "center",
    borderRadius: radii.pill,
    borderWidth: 1,
    flexDirection: "row",
    height: 34,
    justifyContent: "center",
    width: 34,
  },
});

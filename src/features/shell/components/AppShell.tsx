import { PropsWithChildren, useState } from "react";
import { StyleSheet, View } from "react-native";

import { Screen } from "@/components/layout/Screen";
import { PosBottomNavigation } from "@/features/pos/components/PosBottomNavigation";
import { PosTopBar } from "@/features/pos/components/PosTopBar";
import { PosNavigationTab, PosOrderType } from "@/features/pos/types";
import { useAppearance } from "@/theme/AppearanceProvider";

type AppShellProps = PropsWithChildren<{
  stockProfile?: string;
  shiftCashier?: string;
  activeTab: PosNavigationTab;
  onOrderTypeChange: (orderType: PosOrderType) => void;
  onTabChange: (tab: PosNavigationTab) => void;
  orderType: PosOrderType;
  customersEnabled?: boolean;
  allowOrderTypeChange?: boolean;
  paymentsEnabled?: boolean;
  showBottomNavigation?: boolean;
}>;

export function AppShell({
  stockProfile,
  shiftCashier,
  activeTab,
  children,
  onOrderTypeChange,
  onTabChange,
  orderType,
  customersEnabled,
  allowOrderTypeChange,
  paymentsEnabled,
  showBottomNavigation = true,
}: AppShellProps) {
  const { palette } = useAppearance();
  const [localDataGeneration, setLocalDataGeneration] = useState(0);
  const [settingsVisible,setSettingsVisible] = useState(false);
  return (
    <Screen style={{ backgroundColor: palette.background }}>
      <PosTopBar
        shiftCashier={shiftCashier}
        settingsVisible={settingsVisible} setSettingsVisible={setSettingsVisible}
        onLocalDataCleared={() => setLocalDataGeneration((value) => value + 1)}
        allowOrderTypeChange={allowOrderTypeChange}
        onOrderTypeChange={onOrderTypeChange}
        orderType={orderType}
      />
      <View key={localDataGeneration} style={styles.content}>
        {children}
      </View>
      {showBottomNavigation ? (
        <PosBottomNavigation
          onOpenSettings={()=>setSettingsVisible(true)}
          stockProfile={stockProfile}
          activeTab={activeTab}
          customersEnabled={customersEnabled}
          onTabChange={onTabChange}
          paymentsEnabled={paymentsEnabled}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({ content: { flex: 1 } });

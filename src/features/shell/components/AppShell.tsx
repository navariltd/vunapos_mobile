import { PropsWithChildren, useState } from "react";
import { StyleSheet, View } from "react-native";

import { Screen } from "@/components/layout/Screen";
import { NavigationProvider, useRail } from "./NavigationMenu";
import { PosBottomNavigation } from "@/features/pos/components/PosBottomNavigation";
import { PosTopBar } from "@/features/pos/components/PosTopBar";
import { PosNavigationTab, PosOrderType } from "@/features/pos/types";
import { useAppearance } from "@/theme/AppearanceProvider";

type AppShellProps = PropsWithChildren<{
  heldCount?: number;
  onOpenHeld?: () => void;
	stockProfile?: string;
	shiftCashier?: string;
	activeTab: PosNavigationTab;
	onOrderTypeChange: (orderType: PosOrderType) => void;
	onTabChange: (tab: PosNavigationTab) => void;
	orderType: PosOrderType;
	salesEnabled?: boolean;
 customersEnabled?: boolean;
	allowOrderTypeChange?: boolean;
	paymentsEnabled?: boolean;
	showBottomNavigation?: boolean;
	showHeader?: boolean;
}>;

export function AppShell({
  heldCount, onOpenHeld,
	stockProfile,
	shiftCashier,
	activeTab,
	children,
	onOrderTypeChange,
	onTabChange,
	orderType,
 salesEnabled,
	customersEnabled,
	allowOrderTypeChange,
	paymentsEnabled,
	showBottomNavigation = true,
	showHeader = true,
}: AppShellProps) {
	const { palette } = useAppearance();
	const [localDataGeneration, setLocalDataGeneration] = useState(0);
	const [settingsVisible, setSettingsVisible] = useState(false);
	const rail = useRail();
	return (
		<NavigationProvider>
			<Screen style={{ backgroundColor: palette.background }}>
				{showHeader && <PosTopBar
          heldCount={heldCount} onOpenHeld={onOpenHeld}
					showMenu={showBottomNavigation}
					shiftCashier={shiftCashier}
					settingsVisible={settingsVisible}
					setSettingsVisible={setSettingsVisible}
					onLocalDataCleared={() =>
						setLocalDataGeneration((value) => value + 1)
					}
					allowOrderTypeChange={allowOrderTypeChange}
					onOrderTypeChange={onOrderTypeChange}
					orderType={orderType}
          showOrderType={activeTab === "Home"}
				/>}
				<View
					style={{ flex: 1, flexDirection: rail ? "row-reverse" : "column" }}
				>
					<View key={localDataGeneration} style={styles.content}>
						{children}
					</View>
					{showBottomNavigation ? (
						<PosBottomNavigation
							onOpenSettings={() => setSettingsVisible(true)}
							stockProfile={stockProfile}
							activeTab={activeTab}
							customersEnabled={customersEnabled} salesEnabled={salesEnabled}
							onTabChange={onTabChange}
							paymentsEnabled={paymentsEnabled}
						/>
					) : null}
				</View>
			</Screen>
		</NavigationProvider>
	);
}

const styles = StyleSheet.create({ content: { flex: 1 } });

import {resolveNavigation} from "@/features/shell/navigation";
import {router} from "expo-router";
import {useRootPosBootstrapSnapshot} from "@/sync/PosBootstrapSnapshot";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { type ComponentProps } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { List, Text } from "react-native-paper";

import {
	NavigationDrawer,
	useRail,
} from "@/features/shell/components/NavigationMenu";
import { useStockAccess,hasStockAccess } from "@/features/stock/StockLauncher";
import { PosNavigationTab } from "@/features/pos/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { radii, spacing, typography } from "@/theme/tokens";

type Icon = ComponentProps<typeof MaterialCommunityIcons>["name"];
type Destination<T> = { tab: T; label: string; icon: Icon };
type Action = {
	label: string;
	icon: Icon;
	run: () => void;
	account?: boolean;
	selected?: boolean;
};
type Props = {
	onOpenSettings?: () => void;
	stockProfile?: string;
	activeTab: PosNavigationTab;
	salesEnabled?: boolean;
 customersEnabled?: boolean;
	onTabChange: (tab: PosNavigationTab) => void;
	paymentsEnabled?: boolean;
};
export function PosBottomNavigation(props: Props) {
	return props.stockProfile ? (
		<AuthorizedRetailNav
			key={props.stockProfile}
			{...props}
			profile={props.stockProfile}
		/>
	) : (
		<RetailNav {...props} />
	);
}
function AuthorizedRetailNav(props: Props & { profile: string }) {
	return <RetailNav {...props} stock={useHasStock(props.profile)} />;
}
function useHasStock(profile: string) {
	const { cap, isOnline } = useStockAccess(profile);
	return isOnline && hasStockAccess(cap);
}
function RetailNav({
	activeTab,
	onTabChange,
 salesEnabled,
	customersEnabled,
	paymentsEnabled,
	onOpenSettings,
	stock,
}: Props & { stock?: boolean }) {
  const returns=useRootPosBootstrapSnapshot()?.data?.pos_profile.return_requests;
  const nav=resolveNavigation({mode:"Retail",stock,sales:salesEnabled,customers:customersEnabled,payments:paymentsEnabled,returns:Boolean(returns?.customer||returns?.depot)});
  return <WorkspaceNavigation activeTab={activeTab} onTabChange={onTabChange}
    primary={nav.primary.map(d=>({tab:d.retailTab!,label:d.label,icon:d.icon}))}
    actions={nav.secondary.flatMap(d=>d.retailTab ? [{...d,selected:activeTab===d.retailTab,run:()=>onTabChange(d.retailTab!)}]
       : d.id !== "profile" && d.href ? [{...d,selected:false,run:()=>router.push(d.href!)}] : onOpenSettings ? [{...d,selected:false,account:true,run:onOpenSettings}] : [])}/>;
}
export function WorkspaceNavigation<T extends string>({
	activeTab,
	primary,
	actions,
	onTabChange,
	bottomInset,
}: {
	activeTab?: string;
	primary: readonly Destination<T>[];
	actions: Action[];
	onTabChange: (tab: T) => void;
	stockProfile?: string;
	bottomInset?: number;
}) {
	const { palette } = useAppearance();
	return (
		<>
			<WorkspaceBottomBar
				activeTab={activeTab}
				bottomInset={bottomInset}
				items={primary}
				onTabChange={onTabChange}
			/>
			<NavigationDrawer>
				{(dismiss) =>
					["Operations", "Account"].map((section) => {
						const group = actions.filter(
							(action) => Boolean(action.account) === (section === "Account")
						);
						if (!group.length)
							return null;
						return (
							<View key={section}>
								<Text style={{ padding: 12, color: palette.onSurfaceMuted }}>
									{section}
								</Text>
								{group.map(({ label, icon, run, selected }) => (
									<List.Item
										key={label}
										title={label}
										accessibilityState={{ selected }}
										style={
											selected
												? { backgroundColor: palette.navSelected }
												: undefined
										}
										left={(p) => <List.Icon {...p} icon={icon} />}
										onPress={() => {
											dismiss();
											run();
										}}
									/>
								))}
							</View>
						);
					})
				}
			</NavigationDrawer>
		</>
	);
}

export function WorkspaceBottomBar<T extends string>({
	activeTab,
	items,
	onTabChange,
	bottomInset = 0,
}: {
	activeTab: string | undefined;
	items: readonly {
		tab: T;
		label: string;
		icon: ComponentProps<typeof MaterialCommunityIcons>["name"];
	}[];
	onTabChange: (tab: T) => void;
	bottomInset?: number;
}) {
	const { palette } = useAppearance();
	const rail = useRail();
	if (!items.length || (items.length === 1 && items[0].tab === activeTab)) {
		return bottomInset && !rail ? <View style={{ height: bottomInset }} /> : null;
	}

	return (
		<View
			testID="workspace-primary-navigation"
      accessibilityRole="tablist"
			style={[
				styles.navigation,
				rail && {
					width: 88,
					flexDirection: "column",
					borderTopWidth: 0,
					borderRightWidth: 1,
					borderRightColor: palette.border,
				},
				{
					backgroundColor: palette.surface,
					borderTopColor: palette.border,
					paddingBottom: bottomInset,
				},
			]}
		>
			{items.map(({ icon, label, tab }) => {
				const isActive = tab === activeTab;
				const color = isActive ? palette.navActive : palette.onSurfaceMuted;
				const itemContent = (
					<>
						<MaterialCommunityIcons color={color} name={icon} size={19} />
						<Text style={[styles.label, { color }]}>{label}</Text>
					</>
				);

				return (
					<Pressable
						accessibilityLabel={label}
						accessibilityRole="tab"
						accessibilityState={{ selected: isActive }}
						key={tab}
						onPress={() => onTabChange(tab)}
						style={[
							styles.item,
							rail && { flex: 0 },
							isActive && { backgroundColor: palette.navSelected },
						]}
					>
						{itemContent}
					</Pressable>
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
		fontSize: 12,
	},
	navigation: {
		borderTopWidth: 1,
		flexDirection: "row",
		gap: 4,
		paddingHorizontal: spacing.xs,
		paddingTop: spacing.xs,
	},
});

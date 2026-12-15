import { useStockAccess, hasStockAccess } from "@/features/stock/StockLauncher";
import { matchesPath, resolveNavigation } from "@/features/shell/navigation";
import type { BottomTabBarProps } from "expo-router/js-tabs";
import { router, usePathname, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WorkspaceNavigation } from "@/features/pos/components/PosBottomNavigation";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";
import {
	moreDestinations,
	type RestaurantTabName,
} from "@/features/restaurant/navigation";

type Props = BottomTabBarProps & { visible: RestaurantTabName[] };
export function RestaurantTabBar(props: Props) {
	const r = useRestaurant();
	return !r.kitchenOnly && r.needsShift && r.shiftReady ? (
		<StockAwareBar {...props} profile={r.posProfile} />
	) : (
		<ResolvedBar {...props} />
	);
}
function StockAwareBar(props: Props & { profile: string }) {
	const { cap, isOnline } = useStockAccess(props.profile);
	return <ResolvedBar {...props} stock={isOnline && hasStockAccess(cap)} />;
}
function ResolvedBar({
	state,
	navigation,
	visible,
	stock,
}: Props & { stock?: boolean }) {
	const restaurant = useRestaurant();
	const pathname = usePathname();
	const allowed = moreDestinations(restaurant);
	const nav = resolveNavigation({
		mode: "Restaurant",
		kitchenOnly: restaurant.kitchenOnly,
		kitchen: restaurant.profile.navigation_access?.kitchen === true,
		stock,
		...allowed,
	});
	const go = (href: Href) => () => router.navigate(href);
	return (
		<WorkspaceNavigation<RestaurantTabName>
			activeTab={state.routes[state.index]?.name}
			bottomInset={useSafeAreaInsets().bottom}
			primary={nav.primary.flatMap((d) => {
				const tab = visible.find((name) => name === d.restaurantTab);
				return tab ? [{ tab, label: d.label, icon: d.icon }] : [];
			})}
			actions={nav.secondary.flatMap((d) =>
				d.href
					? [
							{
								label: d.label,
								icon: d.icon,
								account: d.id === "profile",
								selected: matchesPath(d, pathname),
								run: go(d.href),
							},
					  ]
					: []
			)}
			onTabChange={(name) => {
				const route = state.routes.find((row) => row.name === name);
				if (!route) return;
				const event = navigation.emit({
					type: "tabPress",
					target: route.key,
					canPreventDefault: true,
				});
				if (!event.defaultPrevented && state.routes[state.index]?.name !== name)
					navigation.navigate(name);
			}}
		/>
	);
}

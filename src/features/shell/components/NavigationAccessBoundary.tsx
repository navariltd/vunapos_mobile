import { type PropsWithChildren } from "react";
import { Redirect, router } from "expo-router";
import { ActivityIndicator, Button, Text, View } from "react-native";
import { useRootPosBootstrapSnapshot } from "@/sync/PosBootstrapSnapshot";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { isKitchenOnlyUser } from "@/features/restaurant/logic/restaurantRoles";
import {
	ScopedPinProvider,
	useSalespersonPin,
} from "@/features/pos/hooks/useSalespersonPin";
import {
	StockAccessProvider,
	hasStockAccess,
	useStockAccess,
} from "@/features/stock/StockLauncher";
import { LaunchReadyRoute } from "@/components/splash/LaunchReadiness";
import { resolveNavigation } from "../navigation";

function useScope() {
	const snapshot = useRootPosBootstrapSnapshot();
	const data = snapshot?.data,
		profile = data?.pos_profile,
		shift = data?.pos_session;
	const mode = profile?.pos_mode === "Restaurant" ? "Restaurant" : "Retail";
	const kitchenOnly =
		mode === "Restaurant" &&
		isKitchenOnlyUser(
			profile?.restaurant_roles ?? [],
			!!profile?.can_manage_restaurant
		);
	const ready =
		!!profile &&
		!!shift?.ready &&
		(!shift.pos_profile || shift.pos_profile === profile.name);
	return {
		loading: !data && !!snapshot?.isLoading,
		mode: mode as "Retail" | "Restaurant",
		profile,
		shift,
		kitchenOnly,
		ready,
	};
}
export function NavigationAccessBoundary({ children }: PropsWithChildren) {
	const { profile, shift, kitchenOnly, ready } = useScope();
	const { sessionId, companyUrl } = useAppSession();
	return (
		<ScopedPinProvider
			scope={JSON.stringify([
				companyUrl,
				sessionId,
				profile?.name,
				shift?.opening_entry,
			])}
		>
			<StockAccessProvider
				profile={ready && !kitchenOnly ? profile!.name : ""}
				warehouse={profile?.warehouse}
				revision={JSON.stringify([
					profile?.navigation_access,
					profile?.restaurant_roles,
				])}
			>
				{children}
			</StockAccessProvider>
		</ScopedPinProvider>
	);
}
export function ReturnRouteGuard({children}: PropsWithChildren) {
	const {profile,kitchenOnly,ready,loading}=useScope();
	const pin=useSalespersonPin();
	if(loading)return <LaunchReadyRoute><ActivityIndicator/></LaunchReadyRoute>;
	const allowed=ready&&!kitchenOnly&&(!profile?.enable_salesperson_pin||!!pin.session)&&Boolean(profile?.return_requests?.customer||profile?.return_requests?.depot);
	return allowed?children:<Redirect href="/"/>;
}

export function StockRouteGuard({
	children,
	kind,
}: PropsWithChildren<{ kind?: string }>) {
	const { profile, kitchenOnly, mode, ready, loading } = useScope();
	const pin = useSalespersonPin();
	const eligible =
		ready &&
		!kitchenOnly &&
		(!profile?.enable_salesperson_pin || !!pin.session);
	const { cap, error, retry, isOnline } = useStockAccess(
		eligible ? profile!.name : ""
	);
	if (loading)
		return (
			<LaunchReadyRoute>
				<ActivityIndicator accessibilityLabel="Checking workspace access" />
			</LaunchReadyRoute>
		);
	if (!eligible) return <Redirect href="/" />;
	if (!cap)
		return (
			<LaunchReadyRoute>
				<View>
					{error || !isOnline ? (
						<>
							<Text>{error || "Reconnect to check stock access."}</Text>
							<Button title="Retry" onPress={retry} />
							<Button title="Back to POS" onPress={() => router.replace("/")} />
						</>
					) : (
						<ActivityIndicator />
					)}
				</View>
			</LaunchReadyRoute>
		);
	const nav = resolveNavigation({
		mode,
		kitchenOnly,
		stock: hasStockAccess(cap),
	});
	const allowed =
		kind === undefined ||
		(kind === "new-request" && cap.can_request) ||
		(kind === "new-entry" && cap.can_create_entry) ||
		(kind === "entry" && cap.can_view_entries) ||
		(kind === "request" && cap.can_view_requests) ||
		(kind === "transit" && cap.can_receive);
	return nav.permits("stock") && allowed ? children : <Redirect href="/" />;
}

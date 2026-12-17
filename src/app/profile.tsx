import { router } from "expo-router";
import { ProfileScreen } from "@/features/shell/components/ProfileScreen";
import { useRootPosBootstrapSnapshot } from "@/sync/PosBootstrapSnapshot";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { readRestaurantBootstrap } from "@/features/restaurant/context/RestaurantContext";
import { needsRestaurantShift, restaurantRoleLabel } from "@/features/restaurant/logic/restaurantRoles";
import { useSignedInUser } from "@/features/restaurant/hooks/useSignedInUser";
import { profileIdentity } from "@/features/restaurant/logic/profileIdentity";

export default function ProfileRoute() {
	const snapshot = useRootPosBootstrapSnapshot();
	const { signOut } = useAppSession();
	const user = useSignedInUser();
	const profile = readRestaurantBootstrap(snapshot?.data)?.pos_profile;
	const restaurant = profile?.pos_mode === "Restaurant" ? profile : undefined;
	const shift = snapshot?.data?.pos_session;
	const roles = restaurant?.restaurant_roles ?? [];
	const requiresShift = needsRestaurantShift(roles, !!restaurant?.can_take_payment, !!restaurant?.can_manage_restaurant);
	return (
		<ProfileScreen
			bootstrap={snapshot?.data}
			displayName={profileIdentity(user).name}
			contextLabel={restaurant ? restaurantRoleLabel(roles) : undefined}
			contextFields={restaurant ? [
				{ label: "Restaurant", value: restaurant.restaurant?.restaurant_name || restaurant.restaurant?.restaurant },
				{ label: "Branch", value: restaurant.restaurant?.branch },
				{ label: "Shift", value: !requiresShift ? "Not required" : shift?.ready ? "Open" : "Not open" },
				...(requiresShift && shift?.ready ? [
					{ label: "Opening entry", value: shift.opening_entry },
					{ label: "Opened", value: shift.opened_at },
				] : []),
			] : undefined}
			onSignOut={signOut}
			onClose={() =>
				router.canGoBack() ? router.back() : router.replace("/(app)")
			}
		/>
	);
}

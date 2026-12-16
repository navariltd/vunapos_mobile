import { router } from "expo-router";
import { ProfileScreen } from "@/features/shell/components/ProfileScreen";
import { useRootPosBootstrapSnapshot } from "@/sync/PosBootstrapSnapshot";
import { useAppSession } from "@/features/auth/AppSessionProvider";

export default function ProfileRoute() {
	const snapshot = useRootPosBootstrapSnapshot();
	const { signOut } = useAppSession();
	return (
		<ProfileScreen
			bootstrap={snapshot?.data}
			onSignOut={signOut}
			onClose={() =>
				router.canGoBack() ? router.back() : router.replace("/(app)")
			}
		/>
	);
}

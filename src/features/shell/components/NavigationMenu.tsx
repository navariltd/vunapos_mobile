import {
	createContext,
	useContext,
	useState,
	type PropsWithChildren,
} from "react";
import {
	Modal,
	Pressable,
	ScrollView,
	View,
	Text,
	useWindowDimensions,
	StyleSheet,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useAppearance } from "@/theme/AppearanceProvider";
import { useRootPosBootstrapSnapshot } from "@/sync/PosBootstrapSnapshot";

const Menu = createContext({ open: false, setOpen: (_open: boolean) => {} });
export function NavigationProvider({ children }: PropsWithChildren) {
	const [open, setOpen] = useState(false);
	return <Menu.Provider value={{ open, setOpen }}>{children}</Menu.Provider>;
}
export const useRail = () => useWindowDimensions().width >= 768;
export function NavigationMenuButton() {
	const menu = useContext(Menu);
	const { palette } = useAppearance();
	return (
		<Pressable
			accessibilityLabel="Open navigation menu"
			accessibilityRole="button"
			accessibilityState={{ expanded: menu.open }}
			onPress={() => menu.setOpen(true)}
			style={styles.button}
		>
			<MaterialCommunityIcons name="menu" size={24} color={palette.onSurface} />
		</Pressable>
	);
}
export function NavigationDrawer({
	children,
}: {
	children: (dismiss: () => void) => React.ReactNode;
}) {
	const { open, setOpen } = useContext(Menu);
	const snapshot = useRootPosBootstrapSnapshot();
	const profileName = snapshot?.data?.pos_profile?.name;
	const { palette } = useAppearance();
	const insets = useSafeAreaInsets();
	const dismiss = () => setOpen(false);
	if (!open) return null;
	return (
		<Modal transparent visible onRequestClose={dismiss} animationType="fade">
			<View
				accessibilityViewIsModal
				style={{ flex: 1, backgroundColor: palette.scrim }}
			>
				<Pressable
					accessible={false}
					onPress={dismiss}
					style={StyleSheet.absoluteFill}
				/>
				<View
					style={{
						width: "84%",
						maxWidth: 384,
						flex: 1,
						backgroundColor: palette.surface,
						paddingTop: insets.top,
						paddingBottom: insets.bottom,
						paddingLeft: insets.left,
					}}
				>
					<View
						style={{
							flexDirection: "row",
							alignItems: "center",
							justifyContent: "space-between",
							paddingLeft: 16,
						}}
					>
						<Text
							accessibilityRole="header"
							style={{
								fontWeight: "600",
								fontSize: 18,
								flex: 1,
								paddingRight: 12,
								color: palette.onSurface,
							}}
						>
							{profileName || "POS Profile"}
						</Text>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Close navigation menu"
							style={styles.button}
							onPress={dismiss}
						>
							<MaterialCommunityIcons
								name="close"
								size={24}
								color={palette.onSurface}
							/>
						</Pressable>
					</View>
					<ScrollView>{children(dismiss)}</ScrollView>
				</View>
			</View>
		</Modal>
	);
}
const styles = StyleSheet.create({
	button: {
		width: 48,
		height: 48,
		alignItems: "center",
		justifyContent: "center",
	},
});

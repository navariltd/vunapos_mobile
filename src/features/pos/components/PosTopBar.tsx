import { router } from "expo-router";
import { NavigationMenuButton } from "@/features/shell/components/NavigationMenu";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { HeaderModeSelector } from "@/features/shell/components/HeaderModeSelector";
import {
	Pressable,
	StyleSheet,
	Text,
	View,
	useWindowDimensions,
} from "react-native";
import { BrandMark } from "@/components/brand/BrandMark";

import { PosOrderType } from "@/features/pos/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { radii, spacing } from "@/theme/tokens";

type PosTopBarProps = {
	heldCount?: number;
	onOpenHeld?: () => void;
	shiftCashier?: string;
	showMenu?: boolean;
	showOrderType?: boolean;
	orderType: PosOrderType;
	onOrderTypeChange: (orderType: PosOrderType) => void;
	allowOrderTypeChange?: boolean;
};

export function PosTopBar({
	shiftCashier,
	showMenu,
	showOrderType = true,
	heldCount,
	onOpenHeld,
	orderType,
	onOrderTypeChange,
	allowOrderTypeChange,
}: PosTopBarProps) {
	const { palette } = useAppearance();
	const { width } = useWindowDimensions();

	return (
		<View
			style={[
				styles.bar,
				{ backgroundColor: palette.surface, borderBottomColor: palette.border },
			]}
		>
			{showMenu && <NavigationMenuButton />}
			{width >= 600 && (
				<View accessible accessibilityRole="image" accessibilityLabel="VunaPOS">
					<BrandMark size="small" />
				</View>
			)}
			<View style={{ flex: 1 }} />
			{showMenu && onOpenHeld ? (
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={`Held invoices: ${heldCount === undefined ? "loading" : heldCount >= 20 ? "20 or more" : heldCount}`}
					onPress={onOpenHeld}
					style={[styles.orderType, { borderColor: palette.border }]}
				>
					<MaterialCommunityIcons
						name="pause-circle-outline"
						size={18}
						color={palette.onSurface}
					/>
					{width >= 600 && (
						<Text style={{ color: palette.onSurface, fontWeight: "600" }}>
							Held
						</Text>
					)}
					<Text
						style={{
							color: palette.onSurface,
							backgroundColor: palette.surfaceContainer,
							borderRadius: radii.pill,
							paddingHorizontal: 6,
							fontSize: 12,
							fontVariant: ["tabular-nums"],
						}}
					>
						{heldCount === undefined
							? "—"
							: heldCount >= 20
								? "20+"
								: heldCount}
					</Text>
				</Pressable>
			) : null}
			{showMenu && showOrderType ? (
				<HeaderModeSelector label="Order type" value={orderType} disabled={allowOrderTypeChange === false}
					options={["Invoice", "Order"].map(value => ({ value, label: value }))}
					onChange={value => onOrderTypeChange(value as PosOrderType)} />
			) : shiftCashier ? (
				<Text
					numberOfLines={1}
					style={{ flex: 1, color: palette.onSurface, textAlign: "right" }}
				>
					{shiftCashier}
				</Text>
			) : null}
			<Pressable
				accessibilityRole="button"
				accessibilityLabel="Open user profile"
				onPress={() => router.push("/profile")}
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

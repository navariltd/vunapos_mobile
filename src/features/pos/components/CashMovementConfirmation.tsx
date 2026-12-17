import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Button, Text } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { radii, spacing, typography } from "@/theme/tokens";

/** Presentation only; callers retain the validated command and retry identity. */
export function CashMovementConfirmation({
	title,
	amount,
	details,
	retry,
	onCancel,
	onConfirm,
}: {
	title: string;
	amount: string;
	details: string;
	retry: boolean;
	onCancel: () => void;
	onConfirm: () => void;
}) {
	const palette = useSellingPalette();
	const insets = useSafeAreaInsets();
	return (
		<Modal
			visible
			transparent
			animationType="fade"
			statusBarTranslucent
			onRequestClose={onCancel}
		>
			<View
				style={{
					flex: 1,
					justifyContent: "center",
					alignItems: "center",
					backgroundColor: palette.scrim,
					padding: spacing.lg,
					paddingTop: Math.max(insets.top, spacing.lg),
					paddingBottom: Math.max(insets.bottom, spacing.lg),
				}}
			>
				<Pressable
					accessibilityLabel="Cancel confirmation"
					onPress={onCancel}
					style={StyleSheet.absoluteFill}
				/>
				<View
					accessibilityViewIsModal
					style={{
						width: "100%",
						maxWidth: 480,
						maxHeight: "100%",
						borderRadius: radii.lg,
						borderWidth: 1,
						borderColor: palette.border,
						backgroundColor: palette.surface,
						padding: spacing.lg,
						gap: spacing.md,
					}}
				>
					<ScrollView
						style={{ flexGrow: 0 }}
						contentContainerStyle={{ gap: spacing.sm }}
					>
						<Text
							accessibilityRole="header"
							style={{
								color: palette.onSurface,
								fontFamily: typography.fontFamily.semibold,
								fontSize: 18,
							}}
						>
							{title}
						</Text>
						<Text
							style={{
								color: palette.onSurface,
								fontFamily: typography.fontFamily.semibold,
								fontSize: 24,
								fontVariant: ["tabular-nums"],
							}}
						>
							{amount}
						</Text>
						<Text
							style={{
								color: palette.onSurfaceMuted,
								fontSize: typography.size.body,
							}}
						>
							{details}
						</Text>
					</ScrollView>
					<View style={{ flexDirection: "row", gap: spacing.xs }}>
						<Button
							mode="outlined"
							accessibilityLabel="Cancel cash movement confirmation"
							textColor={palette.onSurface}
							onPress={onCancel}
							contentStyle={{ minHeight: 44 }}
							style={{ borderRadius: radii.md, borderColor: palette.border }}
						>
							Cancel
						</Button>
						<Button
							mode="contained"
							buttonColor={palette.primary}
							textColor={palette.onPrimary}
							onPress={onConfirm}
							contentStyle={{ minHeight: 44 }}
							style={{ flex: 1, borderRadius: radii.md }}
						>
							{retry ? "Retry" : "Confirm"}
						</Button>
					</View>
				</View>
			</View>
		</Modal>
	);
}

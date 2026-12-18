import { ProfileVersion } from "./ProfileVersion";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
	BackHandler,
	Modal,
	Pressable,
	ScrollView,
	StyleSheet,
	View,
} from "react-native";
import { useEffect, useState } from "react";
import { Text } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
	ProfileAppearance,
	ProfileInformation,
	ProfileConfiguration,
} from "./ProfileSettings";
import { useSellingPalette } from "@/theme/useSellingPalette";
import type { PosBootstrapData } from "@/features/pos/types";
import { useAppUpdate } from "@/features/appUpdates/AppUpdateProvider";
import { profileUpdateLabel } from "@/features/appUpdates/profileUpdateLabel";

import { radii, spacing, typography } from "@/theme/tokens";

type ProfileScreenProps = {
	bootstrap?: PosBootstrapData | null;
	displayName?: string;
	contextLabel?: string;
	contextFields?: { label: string; value?: string | null }[];
	onClose: () => void;
	onSignOut?: () => Promise<void>;
};

/** Full-screen account and preferences content. */
export function ProfileScreen({
	bootstrap,
	displayName,
	contextLabel,
	contextFields,
	onClose,
	onSignOut,
}: ProfileScreenProps) {
	const palette = useSellingPalette();
	const profile = bootstrap?.pos_profile;
	const customer = bootstrap?.default_customer ?? profile?.default_customer;
	const customerName =
		typeof customer === "string"
			? customer
			: customer?.customer_name || customer?.customer;
	const {
		availableRelease,
		checkForUpdates,
		reopenUpdateSheet,
		status: updateStatus,
	} = useAppUpdate();
	const insets = useSafeAreaInsets();
	const [confirmingSignOut, setConfirmingSignOut] = useState(false);
	const [isSigningOut, setIsSigningOut] = useState(false);

	async function confirmSignOut() {
		if (!onSignOut || isSigningOut) return;
		setIsSigningOut(true);
		try {
			await onSignOut();
			setConfirmingSignOut(false);
			onClose();
		} finally {
			setIsSigningOut(false);
		}
	}

	useEffect(() => {
		const subscription = BackHandler.addEventListener(
			"hardwareBackPress",
			() => isSigningOut,
		);
		return () => subscription.remove();
	}, [isSigningOut]);
	const busy = isSigningOut;
	const dismiss = () => {
		if (!busy) onClose();
	};

	return (
		<View
			style={{
				flex: 1,
				backgroundColor: palette.surface,
				paddingTop: insets.top,
				paddingBottom: insets.bottom,
			}}
		>
			<View
				style={{
					flex: 1,
					width: "100%",
					maxWidth: 768,
					alignSelf: "center",
					paddingHorizontal: spacing.md,
				}}
			>
				<View
					style={{
						flexDirection: "row",
						alignItems: "center",
						gap: spacing.sm,
						paddingVertical: spacing.sm,
					}}
				>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Back"
						disabled={busy}
						onPress={dismiss}
						style={styles.back}
					>
						<MaterialCommunityIcons
							name="arrow-left"
							size={24}
							color={palette.onSurface}
						/>
					</Pressable>
					<Text style={[styles.title, { color: palette.onSurface }]}>
						Profile
					</Text>
				</View>
				<View
					style={[
						styles.header,
						{
							backgroundColor: palette.surface,
							zIndex: 1,
							paddingBottom: spacing.sm,
						},
					]}
				>
					<View
						style={[
							styles.avatar,
							{ backgroundColor: palette.surfaceContainer },
						]}
					>
						<MaterialCommunityIcons
							color={palette.onSurfaceMuted}
							name="account-outline"
							size={22}
						/>
					</View>
					<View style={styles.headerCopy}>
						<Text style={[styles.subtitle, { color: palette.onSurfaceMuted }]}>
							{bootstrap?.pos_session?.cashier_full_name ||
								displayName ||
								bootstrap?.pos_session?.cashier ||
								"Signed in"}
						</Text>
						{profile?.name ? (
							<Text
								style={[styles.subtitle, { color: palette.onSurfaceMuted }]}
							>
								{profile.name}
							</Text>
						) : null}
						{contextLabel ? <Text style={[styles.subtitle, { color: palette.onSurfaceMuted }]}>{contextLabel}</Text> : null}
					</View>
				</View>

				<ScrollView
					style={{ flex: 1, overflow: "hidden" }}
					contentContainerStyle={{ paddingBottom: spacing.md }}
					keyboardShouldPersistTaps="handled"
				>
					<Text
						style={[
							styles.subtitle,
							{
								color: palette.onSurface,
								marginTop: spacing.md,
								marginBottom: 8,
								fontFamily: typography.fontFamily.semibold,
							},
						]}
					>
						Appearance
					</Text>
					<ProfileAppearance />
					<ProfileConfiguration summary={profile?.name}>
						<View
							style={{
								backgroundColor: palette.surfaceContainer,
								borderRadius: radii.md,
								overflow: "hidden",
							}}
						>
							<ProfileInformation
								title="Workplace"
								stacked
								fields={[
									{ label: "Default customer", value: customerName },
									{ label: "Warehouse", value: profile?.warehouse },
								]}
							/>
							{contextFields?.length ? <ProfileInformation title="Restaurant" fields={contextFields} /> : null}
							<View
								style={{
									borderTopWidth: StyleSheet.hairlineWidth,
									borderTopColor: palette.border,
								}}
							>
								<ProfileInformation
									title="Selling defaults"
									fields={[
										{ label: "Price list", value: profile?.price_list },
										{ label: "Currency", value: profile?.currency },
										{ label: "Invoice mode", value: profile?.invoice_mode },
										{
											label: "Default sale type",
											value: profile?.default_sale_type,
										},
									]}
								/>
							</View>
						</View>
					</ProfileConfiguration>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={
							availableRelease ? "View app update" : "Check for app updates"
						}
						onPress={() => {
							onClose();
							reopenUpdateSheet();
							if (!availableRelease) void checkForUpdates({ force: true });
						}}
						style={{
							flexDirection: "row",
							alignItems: "center",
							gap: spacing.sm,
							borderTopWidth: 1,
							borderTopColor: palette.border,
							marginTop: spacing.md,
							paddingVertical: spacing.md,
							minHeight: 56,
						}}
					>
						<MaterialCommunityIcons
							name="update"
							size={22}
							color={palette.onSurfaceMuted}
						/>
						<View style={{ flex: 1 }}>
							<Text
								style={{
									fontFamily: typography.fontFamily.semibold,
									color: palette.onSurface,
								}}
							>
								App updates
							</Text>
							<Text
								style={{
									color: palette.onSurfaceMuted,
									fontSize: typography.size.small,
								}}
							>
								{availableRelease
									? profileUpdateLabel(
											updateStatus,
											availableRelease.versionName,
										)
									: profileUpdateLabel(updateStatus)}
							</Text>
						</View>
						<MaterialCommunityIcons
							name="chevron-right"
							size={22}
							color={palette.primary}
						/>
					</Pressable>
					{onSignOut ? (
						<>
							<Text
								style={[
									styles.sectionLabel,
									{
										color: palette.onSurface,
										borderTopColor: palette.border,
									},
								]}
							>
								Account
							</Text>
								<Pressable
									accessibilityRole="button"
									disabled={busy}
									accessibilityLabel="Sign out"
									onPress={() => setConfirmingSignOut(true)}
									style={[
										styles.clearDataButton,
										{ borderColor: palette.error },
									]}
								>
									<MaterialCommunityIcons
										color={palette.error}
										name="logout"
										size={18}
									/>
									<Text
										style={[styles.clearDataLabel, { color: palette.error }]}
									>
										Sign out
									</Text>
								</Pressable>

						</>
					) : null}
				</ScrollView>
				<ProfileVersion />
			</View>

			<Modal
				testID="sign-out-modal"
				visible={confirmingSignOut}
				transparent
				animationType="fade"
				statusBarTranslucent
				onRequestClose={() => { if (!busy) setConfirmingSignOut(false); }}
			>
				<View style={{
					flex: 1, justifyContent: "center", alignItems: "center",
					backgroundColor: palette.scrim, padding: spacing.lg,
					paddingTop: Math.max(insets.top, spacing.lg),
					paddingBottom: Math.max(insets.bottom, spacing.lg),
				}}>
					<Pressable
						accessibilityLabel="Dismiss sign out confirmation"
						disabled={busy}
						onPress={() => setConfirmingSignOut(false)}
						style={StyleSheet.absoluteFill}
					/>
					<ScrollView style={{ flexGrow: 0, width: "100%", maxWidth: 480 }}
						contentContainerStyle={{ flexGrow: 0 }}>
								<View
									accessibilityViewIsModal
									testID="sign-out-dialog"
									style={[
										styles.clearConfirmation,
										{
											backgroundColor: palette.surface,
											borderColor: palette.border,
										},
									]}
								>
									<Text
										style={[
											styles.confirmationTitle,
											{ color: palette.onSurface },
										]}
									>
										Sign out?
									</Text>
									<Text
										style={[
											styles.confirmationCopy,
											{ color: palette.onSurface },
										]}
									>
										Your saved workspace data will be cleared from this device.
									</Text>
									<View style={styles.confirmationActions}>
										<Pressable
											accessibilityLabel="Cancel signing out"
											accessibilityRole="button"
											disabled={isSigningOut}
											onPress={() => setConfirmingSignOut(false)}
											style={[
												styles.clearAction,
												{ borderColor: palette.border },
											]}
										>
											<Text
												style={[
													styles.clearActionLabel,
													{ color: palette.onSurface },
												]}
											>
												Cancel
											</Text>
										</Pressable>
										<Pressable
											accessibilityLabel="Confirm signing out"
											accessibilityRole="button"
											disabled={isSigningOut}
											onPress={() => void confirmSignOut()}
											style={[
												styles.clearAction,
												{ backgroundColor: palette.error },
											]}
										>
											<Text
												style={[
													styles.clearActionLabel,
													{ color: palette.onPrimary },
												]}
											>
												{isSigningOut ? "Signing out…" : "Sign out"}
											</Text>
										</Pressable>
									</View>
								</View>

					</ScrollView>
				</View>
			</Modal>
		</View>
	);
}

const styles = StyleSheet.create({
	appearanceOption: {
		alignItems: "center",
		borderRadius: radii.md,
		borderWidth: 1,
		flex: 1,
		gap: 4,
		justifyContent: "center",
		minHeight: 58,
		padding: spacing.xs,
	},
	avatar: {
		alignItems: "center",
		borderRadius: radii.pill,
		height: 42,
		justifyContent: "center",
		width: 42,
	},
	back: {
		alignItems: "center",
		borderRadius: radii.pill,
		height: 44,
		justifyContent: "center",
		width: 44,
	},
	clearAction: {
		alignItems: "center",
		borderRadius: radii.md,
		borderWidth: 1,
		flex: 1,
		justifyContent: "center",
		minHeight: 44,
		paddingHorizontal: spacing.sm,
	},
	clearActionLabel: {
		fontFamily: typography.fontFamily.semibold,
		fontSize: typography.size.small,
	},
	clearConfirmation: {
		borderRadius: radii.lg,
		borderWidth: 1,
		gap: spacing.md,
		padding: spacing.lg,
	},
	clearDataButton: {
		alignItems: "center",
		borderRadius: radii.md,
		borderWidth: 1,
		flexDirection: "row",
		gap: spacing.xs,
		justifyContent: "center",
		marginTop: spacing.sm,
		minHeight: 46,
		paddingHorizontal: spacing.sm,
	},
	clearDataLabel: {
		fontFamily: typography.fontFamily.semibold,
		fontSize: typography.size.small,
	},
	confirmationActions: { flexDirection: "row", gap: spacing.sm },
	confirmationCopy: {
		fontFamily: typography.fontFamily.regular,
		fontSize: typography.size.small,
		lineHeight: typography.lineHeight.compact,
	},
	confirmationTitle: {
		fontFamily: typography.fontFamily.semibold,
		fontSize: typography.size.body,
	},
	handle: {
		alignSelf: "center",
		borderRadius: radii.pill,
		height: 4,
		marginBottom: spacing.md,
		width: 42,
	},
	header: { alignItems: "center", flexDirection: "row", gap: spacing.sm },
	headerCopy: { flex: 1 },
	localDataCopy: {
		fontFamily: typography.fontFamily.regular,
		fontSize: typography.size.small,
		lineHeight: typography.lineHeight.compact,
	},
	option: {
		alignItems: "center",
		borderRadius: radii.md,
		borderWidth: 1,
		flex: 1,
		justifyContent: "center",
		minHeight: 46,
		paddingHorizontal: spacing.sm,
	},
	optionLabel: {
		fontFamily: typography.fontFamily.semibold,
		fontSize: typography.size.small,
	},
	optionRow: { flexDirection: "row", gap: spacing.sm },
	scrim: { flex: 1, justifyContent: "flex-end" },
	sectionLabel: {
		fontFamily: typography.fontFamily.semibold,
		fontSize: typography.size.body,
		marginBottom: spacing.xs,
		marginTop: spacing.md,
		paddingTop: spacing.sm,
		borderTopWidth: StyleSheet.hairlineWidth,
	},
	sheet: {
		borderTopLeftRadius: radii.lg,
		borderTopRightRadius: radii.lg,
		borderWidth: 1,
		paddingHorizontal: spacing.md,
		paddingTop: spacing.sm,
	},
	subtitle: {
		fontFamily: typography.fontFamily.regular,
		fontSize: typography.size.small,
	},
	title: { fontFamily: typography.fontFamily.semibold, fontSize: 20 },
});

import { useState, type PropsWithChildren } from "react";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Pressable, View, useWindowDimensions } from "react-native";
import { Text } from "react-native-paper";
import { useAppearance } from "@/theme/AppearanceProvider";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { radii, spacing, typography } from "@/theme/tokens";

export function ProfileAppearance() {
	const { preference, setPreference } = useAppearance();
	const palette = useSellingPalette();
	return (
		<View
			style={{
				flexDirection: "row",
				padding: 4,
				gap: 4,
				borderWidth: 1,
				borderColor: palette.border,
				borderRadius: radii.md,
			}}
		>
			{(
				[
					{ value: "light", label: "Light", icon: "white-balance-sunny" },
					{ value: "dark", label: "Dark", icon: "weather-night" },
					{ value: "system", label: "Auto", icon: "brightness-6" },
				] as const
			).map((option) => (
				<Pressable
					key={option.value}
					accessibilityRole="radio"
					accessibilityLabel={option.label}
					accessibilityState={{ selected: preference === option.value }}
					onPress={() => void setPreference(option.value)}
					style={{
						flex: 1,
						flexDirection: "row",
						flexWrap: "wrap",
						alignItems: "center",
						justifyContent: "center",
						minHeight: 44,
						gap: 6,
						padding: 4,
						borderRadius: radii.sm,
						backgroundColor:
							preference === option.value
								? palette.navSelected
								: palette.surface,
					}}
				>
					<MaterialCommunityIcons
						name={option.icon}
						size={18}
						color={
							preference === option.value
								? palette.primary
								: palette.onSurfaceMuted
						}
					/>
					<Text
						style={{
							fontSize: typography.size.body,
							color:
								preference === option.value
									? palette.primary
									: palette.onSurfaceMuted,
						}}
					>
						{option.label}
					</Text>
				</Pressable>
			))}
		</View>
	);
}

export function ProfileInformation({
	fields,
	title,
	stacked: stackFields = false,
}: {
	fields: { label: string; value?: string | null; stacked?: boolean }[];
	title: string;
	stacked?: boolean;
}) {
	const palette = useSellingPalette();
	const { width, fontScale } = useWindowDimensions();
	return (
		<View style={{ padding: spacing.md, gap: spacing.sm }}>
			<Text
				accessibilityRole="header"
				style={{
					fontFamily: typography.fontFamily.semibold,
					fontSize: typography.size.small,
					color: palette.onSurface,
					marginBottom: spacing.xs,
				}}
			>
				{title}
			</Text>
			{fields.map((field) => {
				const stacked =
					stackFields || field.stacked || width < 340 || fontScale > 1.3;
				return (
					<View
						key={field.label}
						style={{
							flexDirection: stacked ? "column" : "row",
							gap: stacked ? 4 : spacing.sm,
							paddingVertical: 4,
						}}
					>
						<Text
							style={{
								width: stacked ? undefined : "42%",
								fontSize: typography.size.small,
								color: palette.onSurfaceMuted,
							}}
						>
							{field.label}
						</Text>
						<Text
							style={{
								flex: stacked ? undefined : 1,
								fontSize: typography.size.small,
								color: palette.onSurface,
								fontFamily: typography.fontFamily.medium,
								textAlign: stacked ? "left" : "right",
							}}
						>
							{field.value || "—"}
						</Text>
					</View>
				);
			})}
		</View>
	);
}

export function ProfileConfiguration({
	children,
	summary,
}: PropsWithChildren<{ summary?: string }>) {
	const palette = useSellingPalette();
	const { width } = useWindowDimensions();
	const [open, setOpen] = useState(false);
	const expanded = width >= 768 || open;
	return (
		<View
			style={{
				borderTopWidth: 1,
				borderTopColor: palette.border,
				marginTop: spacing.md,
				paddingTop: spacing.sm,
			}}
		>
			{width >= 768 ? (
				<Text
					style={{
						fontFamily: typography.fontFamily.semibold,
						color: palette.onSurface,
						marginBottom: spacing.sm,
					}}
				>
					POS configuration
				</Text>
			) : (
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="POS configuration"
					accessibilityState={{ expanded }}
					onPress={() => setOpen(!open)}
					style={{
						minHeight: 52,
						flexDirection: "row",
						alignItems: "center",
						gap: spacing.sm,
						paddingVertical: spacing.sm,
					}}
				>
					<View style={{ flex: 1 }}>
						<Text
							style={{
								fontFamily: typography.fontFamily.semibold,
								color: palette.onSurface,
							}}
						>
							POS configuration
						</Text>
						{summary ? (
							<Text
								style={{
									color: palette.onSurfaceMuted,
									fontSize: typography.size.small,
								}}
							>
								{summary}
							</Text>
						) : null}
					</View>
					<MaterialCommunityIcons
						name={expanded ? "chevron-up" : "chevron-down"}
						size={22}
						color={palette.onSurfaceMuted}
					/>
				</Pressable>
			)}
			{expanded ? (
				<View style={{ paddingVertical: spacing.sm }}>{children}</View>
			) : null}
		</View>
	);
}

import { useEffect, useState } from "react";
import Constants from "expo-constants";
import { Text } from "react-native-paper";
import { View } from "react-native";
import { getNativeUpdater } from "@vunapos/updater";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { spacing, typography } from "@/theme/tokens";

/** Installed binary version, never the available update's version. */
export function ProfileVersion() {
	const palette = useSellingPalette();
	const [version, setVersion] = useState(Constants.expoConfig?.version ?? "—");
	useEffect(() => {
		let active = true;
		const updater = getNativeUpdater();
		if (updater) {
			void updater
				.getInstalledApplication()
				.then((installed) => {
					if (active) setVersion(installed.versionName);
				})
				.catch(() => {
					/* Keep bundled version if native metadata is unavailable. */
				});
		}
		return () => {
			active = false;
		};
	}, []);
	return (
		<View style={{alignItems: "center", gap: 4, paddingVertical: spacing.sm}}>
		<Text style={{color: palette.onSurfaceMuted, fontFamily: typography.fontFamily.medium, fontSize: typography.size.small}}>VunaPOS</Text>
		<Text
			style={{
				textAlign: "center",
				color: palette.onSurfaceMuted,
				fontSize: typography.size.tiny,
			}}
		>
			Version {version}
		</Text>
		</View>
	);
}

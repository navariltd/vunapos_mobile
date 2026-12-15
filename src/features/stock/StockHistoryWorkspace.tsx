import { router, useIsFocused } from "expo-router";
import storage from "expo-sqlite/kv-store";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { LaunchReadyRoute } from "@/components/splash/LaunchReadiness";
import { StockWorkspace } from "@/features/stock/StockLauncher";
import {
	posWorkspaceScopeKey,
	useRootPosBootstrapSnapshot,
} from "@/sync/PosBootstrapSnapshot";

export function StockHistoryWorkspace({ onBack }: { onBack?: () => void }) {
	const data = useRootPosBootstrapSnapshot()?.data;
	const focused = useIsFocused();
	const { companyUrl } = useAppSession();
	const key =
		companyUrl && data?.pos_session?.cashier
			? JSON.stringify([
					"stock-tab-v1",
					companyUrl,
					data.pos_session.cashier,
					data.pos_profile.name,
			  ])
			: null;
	return (
		<LaunchReadyRoute>
			{data && (
				<StockWorkspace
					embedded={Boolean(onBack)}
					key={JSON.stringify([posWorkspaceScopeKey(data), key])}
					profile={data.pos_profile.name}
					focused={focused}
					history={{
						open: (kind, name) =>
							router.push({
								pathname: "/stock-document",
								params: { kind, name },
							}),
						restore: () => {
							try {
								return key ? storage.getItemSync(key) : null;
							} catch {
								return null;
							}
						},
						remember: (tab) => {
							try {
								if (key) storage.setItemSync(key, tab);
							} catch {
								/* preference is optional */
							}
						},
					}}
					onNew={(kind) =>
						router.push({ pathname: "/stock-new", params: { kind } })
					}
					close={
						onBack ??
						(() => (router.canGoBack() ? router.back() : router.replace("/")))
					}
				/>
			)}
		</LaunchReadyRoute>
	);
}

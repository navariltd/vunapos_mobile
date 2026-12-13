import { router, useIsFocused } from "expo-router";
import { LaunchReadyRoute } from "@/components/splash/LaunchReadiness";
import { StockWorkspace } from "@/features/stock/StockLauncher";
import { posWorkspaceScopeKey, useRootPosBootstrapSnapshot } from "@/sync/PosBootstrapSnapshot";

export default function StockRoute() {
  const data = useRootPosBootstrapSnapshot()?.data;
  const focused = useIsFocused();
  return <LaunchReadyRoute>
    {data && <StockWorkspace key={posWorkspaceScopeKey(data)} profile={data.pos_profile.name} focused={focused}
      onNew={kind => router.push({pathname:"/stock-new",params:{kind}})}
      close={() => router.canGoBack() ? router.back() : router.replace("/")} />}
  </LaunchReadyRoute>;
}

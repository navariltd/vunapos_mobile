import { router, useLocalSearchParams } from "expo-router";
import { LaunchReadyRoute } from "@/components/splash/LaunchReadiness";
import { StockWorkspace } from "@/features/stock/StockLauncher";
import { posWorkspaceScopeKey, useRootPosBootstrapSnapshot } from "@/sync/PosBootstrapSnapshot";

export default function NewStockRoute() {
  const { kind } = useLocalSearchParams<{ kind: string }>();
  const data = useRootPosBootstrapSnapshot()?.data;
  return <LaunchReadyRoute>
    {data && <StockWorkspace key={posWorkspaceScopeKey(data)} profile={data.pos_profile.name}
      mode={kind === "request" ? "request" : "entry"}
      close={() => router.canGoBack() ? router.back() : router.replace("/stock")} />}
  </LaunchReadyRoute>;
}

import { router } from "expo-router";
import { ReturnRouteGuard } from "@/features/shell/components/NavigationAccessBoundary";
import { ReturnHistory } from "@/features/returns/ReturnHistory";
import { posWorkspaceScopeKey, useRootPosBootstrapSnapshot } from "@/sync/PosBootstrapSnapshot";
export default function ReturnRequestsRoute() {
  const data=useRootPosBootstrapSnapshot()?.data;
  return <ReturnRouteGuard>{data&&<ReturnHistory key={posWorkspaceScopeKey(data)} profile={data.pos_profile.name} close={()=>router.canGoBack()?router.back():router.replace("/")}/>}</ReturnRouteGuard>;
}

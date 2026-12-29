import {StockRouteGuard} from "@/features/shell/components/NavigationAccessBoundary";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useLayoutEffect } from "react";
import { useAppearance } from "@/theme/AppearanceProvider";
import { LaunchReadyRoute } from "@/components/splash/LaunchReadiness";
import { StockDocumentScreen } from "@/features/stock/StockDocumentScreen";
import { TransferScreen } from "@/features/stock/TransferScreen";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { posWorkspaceScopeKey, useRootPosBootstrapSnapshot } from "@/sync/PosBootstrapSnapshot";

export default function StockDocumentRoute() {
  const navigation=useNavigation();
  const {appearance}=useAppearance();
  useLayoutEffect(()=>{
    navigation.setOptions({statusBarStyle:appearance==="dark"?"light":"dark"});
  },[navigation,appearance]);
  const data=useRootPosBootstrapSnapshot()?.data;
  const {kind,name,edit}=useLocalSearchParams<{kind:string;name:string;edit?:string}>();
  const {companyUrl}=useAppSession();
  const close=()=>router.canGoBack()?router.back():router.replace("/stock");
  if(kind==="transit"){
    const scope=companyUrl && data?.pos_session?.cashier?JSON.stringify([companyUrl,data.pos_session.cashier]):null;
    return <StockRouteGuard kind={kind || 'invalid'}><LaunchReadyRoute>{data && <TransferScreen key={JSON.stringify([scope,posWorkspaceScopeKey(data),name])}
      profile={data.pos_profile.name} name={name} scope={scope} close={close}/>}</LaunchReadyRoute></StockRouteGuard>;
  }
  return <StockRouteGuard kind={kind || 'invalid'}><LaunchReadyRoute>{data && <StockDocumentScreen
    key={JSON.stringify([posWorkspaceScopeKey(data),kind,name])} profile={data.pos_profile.name}
    kind={kind} name={name} autoEdit={edit==="1"} close={close}/>}</LaunchReadyRoute></StockRouteGuard>;
}

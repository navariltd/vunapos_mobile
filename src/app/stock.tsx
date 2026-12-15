import { StockRouteGuard } from "@/features/shell/components/NavigationAccessBoundary";
import { StockHistoryWorkspace } from "@/features/stock/StockHistoryWorkspace";
export default function StockRoute() {
	return (
		<StockRouteGuard>
			<StockHistoryWorkspace />
		</StockRouteGuard>
	);
}

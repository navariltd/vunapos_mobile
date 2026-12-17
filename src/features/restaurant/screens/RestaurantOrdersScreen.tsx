import { MaterialCommunityIcons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { FlashList } from "@shopify/flash-list";
import {
	Pressable,
	RefreshControl,
	StyleSheet,
	useWindowDimensions,
	View,
} from "react-native";
import {
	Button,
	IconButton,
	Searchbar,
	Text,
	Checkbox,
	RadioButton,
} from "react-native-paper";

import { MobileField } from "@/components/forms/MobileField";
import { useToast } from "@/components/feedback/ToastProvider";
import { getLoggedUser } from "@/features/restaurant/api/restaurantApi";
import { Sheet } from "@/features/restaurant/components/Sheet";
import { RestaurantPlaceholder } from "@/features/restaurant/components/RestaurantPlaceholder";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";
import { useFloorPlan } from "@/features/restaurant/hooks/useFloorData";
import { useNow } from "@/features/restaurant/hooks/useNow";
import { useOpenOrders } from "@/features/restaurant/hooks/useOpenOrders";
import {
	DEFAULT_ORDERS_FILTER,
	filterOrders,
	isAwaitingPayment,
	isFiltered,
	isPaidKioskOrder,
	type OrdersFilter,
} from "@/features/restaurant/logic/ordersFilter";
import { sortedServiceTypes } from "@/features/restaurant/logic/tableStatus";
import {
	elapsedLabel,
	parseServerDatetime,
} from "@/features/restaurant/logic/timeLabels";
import { kitchenStatusTone } from "@/features/restaurant/theme";
import type { RestaurantOrderSummaryDTO } from "@/features/restaurant/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { radii, spacing, typography } from "@/theme/tokens";

/** Open orders (visits) across the restaurant: search, filter and open one in Sell. */
export function RestaurantOrdersScreen() {
	const { palette } = useAppearance();
	const toast = useToast();
	const restaurant = useRestaurant();
	const orders = useOpenOrders();
	const floorPlan = useFloorPlan();
	const now = useNow();
	const { width } = useWindowDimensions();
	const wide = width >= 1024;
	const [draft, setDraft] = useState<OrdersFilter | null>(null);
	const [filter, setFilter] = useState<OrdersFilter>(DEFAULT_ORDERS_FILTER);
	const [currentUser, setCurrentUser] = useState<string | null>(null);
	const serviceTypes = sortedServiceTypes(restaurant.settings.service_types);

	useEffect(() => {
		let active = true;
		getLoggedUser(restaurant.connection)
			.then((user) => active && setCurrentUser(user))
			.catch(() => undefined);
		return () => {
			active = false;
		};
	}, [restaurant.connection]);

	const floorOfTable = useMemo(
		() =>
			new Map(
				floorPlan.floors.flatMap((floor) =>
					floor.tables.map((table) => [table.name, floor.name] as const),
				),
			),
		[floorPlan.floors],
	);
	const visible = orders.data
		? filterOrders(orders.data, filter, { currentUser, floorOfTable })
		: null;
	const update = (patch: Partial<OrdersFilter>) =>
		setFilter((current) => ({ ...current, ...patch }));

	const filterCount = [
		filter.mine,
		filter.awaitingPayment,
		filter.floor,
		filter.serviceType,
	].filter(Boolean).length;

	function open(order: RestaurantOrderSummaryDTO) {
		if (!order.restaurant_session) {
			toast.warning(
				`${order.name} is an older order. Open it from the web POS.`,
			);
			return;
		}
		// Open the visit showing what was ordered; the menu behind it takes the next round.
		router.navigate({
			pathname: "/(restaurant)/sell",
			params: { session: order.restaurant_session, view: "orders" },
		});
	}

	return (
		<View style={[styles.root, { backgroundColor: palette.surface }]}>
			<Text style={[styles.heading, { color: palette.onSurface }]}>
				Open Orders{visible ? ` · ${visible.length}` : ""}
			</Text>
			<View style={styles.searchRow}>
				<Searchbar
					onChangeText={(query) => update({ query })}
					placeholder="Table, customer or order"
					inputStyle={styles.searchInput}
					style={[
						styles.search,
						{ backgroundColor: palette.surface, borderColor: palette.border },
					]}
					value={filter.query}
				/>
				<IconButton
					accessibilityLabel={
						filter.sort === "oldest" ? "Show newest first" : "Show oldest first"
					}
					icon={
						filter.sort === "oldest"
							? "sort-clock-ascending-outline"
							: "sort-clock-descending-outline"
					}
					onPress={() =>
						update({ sort: filter.sort === "oldest" ? "newest" : "oldest" })
					}
				/>
				<View>
					<IconButton
						accessibilityLabel={`Filters${filterCount ? ` (${filterCount})` : ""}`}
						icon="tune-variant"
						iconColor={filterCount ? palette.primary : palette.onSurface}
						onPress={() => setDraft({ ...filter })}
					/>
					{filterCount ? (
						<Text style={[styles.filterCount, { color: palette.primary }]}>
							{filterCount}
						</Text>
					) : null}
				</View>
			</View>
			{wide ? (
				<View style={[styles.tableHeader, { borderColor: palette.border }]}>
					{[
						"Order / Table",
						"Customer",
						"Waiter",
						"Opened / Elapsed",
						"Status",
					].map((label, index) => (
						<Text
							key={label}
							style={[
								styles.meta,
								{ flex: index === 0 ? 2 : 1, color: palette.onSurfaceMuted },
							]}
						>
							{label}
						</Text>
					))}
					<View style={{ width: 22 }} />
				</View>
			) : null}
			{orders.error && visible ? (
				<Text style={{ color: palette.error, paddingHorizontal: spacing.md }}>
					Orders could not be refreshed. Retrying.
				</Text>
			) : null}
			{!visible && orders.isLoading ? (
				<RestaurantPlaceholder
					icon="clipboard-text-outline"
					title="Loading orders"
				/>
			) : !visible ? (
				<RestaurantPlaceholder
					description={orders.error ?? undefined}
					icon="alert-circle-outline"
					title="Orders unavailable"
				>
					<Button mode="contained" onPress={() => void orders.refresh()}>
						Try again
					</Button>
				</RestaurantPlaceholder>
			) : (
				<FlashList
					contentContainerStyle={styles.list}
					data={visible}
					extraData={now}
					keyExtractor={(order) => order.name}
					ListEmptyComponent={
						isFiltered(filter) ? (
							<RestaurantPlaceholder
								icon="filter-remove-outline"
								title="No matching orders"
							>
								<Button onPress={() => setFilter(DEFAULT_ORDERS_FILTER)}>
									Clear filters
								</Button>
							</RestaurantPlaceholder>
						) : (
							<RestaurantPlaceholder
								description="Orders you place appear here until they are billed."
								icon="clipboard-check-outline"
								title="No open orders"
							/>
						)
					}
					refreshControl={
						<RefreshControl
							onRefresh={() => void orders.refresh()}
							refreshing={false}
						/>
					}
					renderItem={({ item }) => (
						<OrderRow
							wide={wide}
							now={now}
							onPress={() => open(item)}
							order={item}
							serviceTypes={serviceTypes}
						/>
					)}
				/>
			)}
			{draft ? (
				<Sheet
					visible
					title="Filters"
					maxWidth={440}
					onClose={() => setDraft(null)}
					footer={
						<>
							<Button
								mode="outlined"
								style={{ flex: 1 }}
								onPress={() =>
									setDraft({
										...DEFAULT_ORDERS_FILTER,
										query: draft.query,
										sort: draft.sort,
									})
								}
							>
								Clear
							</Button>
							<Button
								mode="contained"
								style={{ flex: 1 }}
								onPress={() => {
									setFilter(draft);
									setDraft(null);
								}}
							>
								Apply
							</Button>
						</>
					}
				>
					<Checkbox.Item
						label="My orders"
						status={draft.mine ? "checked" : "unchecked"}
						disabled={!currentUser}
						onPress={() => setDraft({ ...draft, mine: !draft.mine })}
					/>
					{restaurant.settings.kiosk_mode || filter.awaitingPayment ? (
						<Checkbox.Item
							label="Awaiting payment"
							status={draft.awaitingPayment ? "checked" : "unchecked"}
							onPress={() =>
								setDraft({ ...draft, awaitingPayment: !draft.awaitingPayment })
							}
						/>
					) : null}
					{serviceTypes.length > 1 ? (
						<FilterChoice
							label="Service type"
							value={draft.serviceType ?? ""}
							onChange={(value) =>
								setDraft({ ...draft, serviceType: value || null })
							}
							options={[
								{ label: "All types", value: "" },
								...serviceTypes.map((type) => ({
									label: type.service_type_name,
									value: type.name,
								})),
							]}
						/>
					) : null}
					{floorPlan.floors.length > 1 ? (
						<FilterChoice
							label="Floor"
							value={draft.floor ?? ""}
							onChange={(value) => setDraft({ ...draft, floor: value || null })}
							options={[
								{ label: "All floors", value: "" },
								...floorPlan.floors.map((floor) => ({
									label: floor.floor_name,
									value: floor.name,
								})),
							]}
						/>
					) : null}
				</Sheet>
			) : null}
		</View>
	);
}

/** Compact filter choices stay within the shared, scrollable filter sheet. */
function FilterChoice({
	label,
	value,
	options,
	onChange,
}: {
	label: string;
	value: string;
	options: { label: string; value: string }[];
	onChange: (value: string) => void;
}) {
	const { palette } = useAppearance();
	const [expanded, setExpanded] = useState(false);
	return (
		<View style={{ gap: spacing.xs, paddingVertical: spacing.xs }}>
			<MobileField
				label={
					<Text style={{ color: palette.onSurfaceMuted, fontSize: 14 }}>
						{label}
					</Text>
				}
			>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={`Select ${label.toLowerCase()}`}
					accessibilityState={{ expanded }}
					onPress={() => setExpanded(!expanded)}
					style={{
						minHeight: 48,
						borderWidth: 1,
						borderColor: palette.border,
						borderRadius: radii.md,
						backgroundColor: palette.surface,
						paddingHorizontal: spacing.sm,
						flexDirection: "row",
						alignItems: "center",
						gap: spacing.sm,
					}}
				>
					<Text style={{ flex: 1, color: palette.onSurface, fontSize: 14 }}>
						{options.find((option) => option.value === value)?.label ?? label}
					</Text>
					<MaterialCommunityIcons
						name={expanded ? "chevron-up" : "chevron-down"}
						size={20}
						color={palette.onSurfaceMuted}
					/>
				</Pressable>
			</MobileField>
			{expanded ? (
				<RadioButton.Group
					value={value}
					onValueChange={(next) => {
						onChange(next);
						setExpanded(false);
					}}
				>
					{options.map((option) => (
						<RadioButton.Item
							key={option.value}
							label={option.label}
							value={option.value}
							labelStyle={{ fontSize: 14 }}
						/>
					))}
				</RadioButton.Group>
			) : null}
		</View>
	);
}

function OrderRow({
	wide,
	order,
	now,
	serviceTypes,
	onPress,
}: {
	wide: boolean;
	order: RestaurantOrderSummaryDTO;
	now: Date;
	serviceTypes: { name: string; service_type_name: string }[];
	onPress: () => void;
}) {
	const { appearance, palette } = useAppearance();
	const service =
		serviceTypes.find((row) => row.name === order.service_type)
			?.service_type_name ?? order.service_type;
	const elapsed = elapsedLabel(order.opened_at, now);
	const prep =
		order.preparation_status && order.preparation_status !== "No preparation"
			? order.preparation_status
			: null;
	const tone = prep ? kitchenStatusTone(prep, appearance === "dark") : null;
	const title = order.table_label
		? `Table ${order.table_label}`
		: order.order_number
			? `Order ${order.order_number}`
			: service;

	const opened = order.opened_at
		? parseServerDatetime(order.opened_at).toLocaleString("en-GB", {
				day: "2-digit",
				month: "2-digit",
				year: "numeric",
				hour: "2-digit",
				minute: "2-digit",
			})
		: "—";
	const badges = (
		<View style={styles.badges}>
			{prep && tone ? (
				<View
					style={[
						styles.badge,
						{ backgroundColor: tone.fill, borderColor: tone.stroke },
					]}
				>
					<Text style={[styles.badgeText, { color: palette.onSurface }]}>
						Kitchen: {prep}
					</Text>
				</View>
			) : null}
			{order.billing_pending ? <Badge label="Billing pending" /> : null}
			{isAwaitingPayment(order) ? <Badge label="Awaiting payment" /> : null}
			{isPaidKioskOrder(order) ? <Badge label="Paid" success /> : null}
			{!order.restaurant_session ? <Badge label="Older order" neutral /> : null}
		</View>
	);
	const identity = (
		<View style={{ flex: wide ? 2 : 1, minWidth: 0, gap: 2 }}>
			<Text style={[styles.title, { color: palette.onSurface }]}>
				{title}
				{order.table_label || order.order_number ? ` · ${service}` : ""}
			</Text>
			<Text style={[styles.meta, { color: palette.onSurfaceMuted }]}>
				{order.name}
			</Text>
		</View>
	);
	const timestamp = (
		<View
			style={{
				flex: wide ? 1 : undefined,
				maxWidth: wide ? undefined : "42%",
				gap: 2,
			}}
		>
			<Text
				style={[
					styles.meta,
					{ color: palette.onSurfaceMuted, textAlign: wide ? "left" : "right" },
				]}
			>
				{elapsed}
			</Text>
			<Text
				style={[
					styles.meta,
					{ color: palette.onSurfaceMuted, textAlign: wide ? "left" : "right" },
				]}
			>
				{opened}
			</Text>
		</View>
	);
	return (
		<Pressable
			accessibilityRole="button"
			onPress={onPress}
			style={({ pressed }) => [
				styles.row,
				{
					borderColor: palette.border,
					backgroundColor: pressed ? palette.surfaceContainer : palette.surface,
				},
			]}
		>
			{wide ? (
				<>
					{identity}
					<Text style={[styles.meta, { flex: 1, color: palette.onSurface }]}>
						{order.customer || "—"}
					</Text>
					<Text
						style={[styles.meta, { flex: 1, color: palette.onSurfaceMuted }]}
					>
						{order.waiter_name || order.waiter || "—"}
					</Text>
					{timestamp}
					<View style={{ flex: 1 }}>{badges}</View>
				</>
			) : (
				<View style={styles.rowMain}>
					<View style={styles.rowTop}>
						{identity}
						{timestamp}
					</View>
					<Text style={{ color: palette.onSurface }}>
						{order.customer || "—"}
					</Text>
					<Text style={[styles.meta, { color: palette.onSurfaceMuted }]}>
						{order.waiter_name || order.waiter || "—"}
					</Text>
					{badges}
				</View>
			)}
			<MaterialCommunityIcons
				color={palette.onSurfaceMuted}
				name="chevron-right"
				size={22}
			/>
		</Pressable>
	);
}

function Badge({
	label,
	success,
	neutral,
}: {
	label: string;
	success?: boolean;
	neutral?: boolean;
}) {
	const { palette } = useAppearance();
	return (
		<View
			style={[
				styles.badge,
				{
					backgroundColor:
						success || neutral
							? palette.surfaceContainer
							: palette.warningSurface,
					borderColor: success
						? palette.success
						: neutral
							? palette.border
							: palette.warning,
				},
			]}
		>
			<Text
				style={[
					styles.badgeText,
					{
						color: success
							? palette.success
							: neutral
								? palette.onSurfaceMuted
								: palette.warning,
					},
				]}
			>
				{label}
			</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	badge: {
		borderRadius: radii.pill,
		borderWidth: 1,
		paddingHorizontal: spacing.xs,
		paddingVertical: 2,
	},
	badgeText: {
		fontFamily: typography.fontFamily.medium,
		fontSize: typography.size.tiny,
	},
	badges: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	list: { paddingHorizontal: spacing.md, paddingBottom: spacing.md },
	heading: {
		paddingHorizontal: spacing.md,
		paddingTop: spacing.sm,
		fontSize: 16,
		fontFamily: typography.fontFamily.semibold,
	},
	filterLabel: {
		fontFamily: typography.fontFamily.medium,
		paddingHorizontal: spacing.md,
		paddingTop: spacing.sm,
	},
	filterCount: { position: "absolute", right: 2, top: 0, fontSize: 12 },
	tableHeader: {
		flexDirection: "row",
		gap: spacing.sm,
		padding: spacing.md,
		borderBottomWidth: 1,
	},
	searchInput: { fontSize: 14, minHeight: 44 },
	separator: { height: spacing.xs },
	meta: {
		fontFamily: typography.fontFamily.regular,
		fontSize: typography.size.small,
	},
	root: { flex: 1 },
	row: {
		alignItems: "center",
		borderBottomWidth: 1,
		flexDirection: "row",
		gap: spacing.sm,
		paddingVertical: spacing.md,
	},
	rowMain: { flex: 1, gap: 4 },
	rowTop: {
		alignItems: "baseline",
		flexDirection: "row",
		justifyContent: "space-between",
		gap: spacing.sm,
	},
	search: {
		elevation: 0,
		flex: 1,
		borderWidth: 1,
		borderRadius: radii.md,
		height: 44,
	},
	searchRow: {
		alignItems: "center",
		flexDirection: "row",
		paddingLeft: spacing.md,
		paddingTop: spacing.sm,
		paddingBottom: spacing.sm,
	},
	title: { fontFamily: typography.fontFamily.semibold, fontSize: 14 },
});

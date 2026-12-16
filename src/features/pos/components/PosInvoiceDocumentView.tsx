import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
	ActivityIndicator,
	BackHandler,
	Modal,
	Pressable,
	ScrollView,
	StyleSheet,
	useWindowDimensions,
	View,
} from "react-native";
import { Text } from "react-native-paper";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { AppPalette, radii, spacing, typography } from "@/theme/tokens";
import { useInvoiceReceipt } from "../hooks/useInvoiceReceipt";
import { formatPosCurrency } from "../currency";
import { getPosStatusPresentation } from "../status";
import { PosErpNextRecordLink } from "./PosErpNextRecordLink";
import type {
	PosInvoiceDetail,
	PosInvoicePaymentEntry,
	PosInvoiceReturn,
} from "../types";

type Props = {
	invoice: PosInvoiceDetail;
	currency: string;
	precision: number;
	printFormat?: string | null;
	onBack: () => void;
	onEdit?: () => Promise<void>;
	onReceive?: () => void;
	onReturn?: () => void;
	onCustomer?: () => void;
	onNewSale?: () => void;
	onOpenReturn: (row: PosInvoiceReturn) => void;
	onOpenPayment?: (row: PosInvoicePaymentEntry, currency: string) => void;
	workflowAction?: ReactNode;
	workflowError?: string | null;
};
const date = (value?: string | null) => {
	const [y, m, d] = (value || "").split(" ")[0].split("-");
	return d ? `${d}/${m}/${y}` : "—";
};

function Section({
	title,
	children,
	collapsible = false,
	hint,
}: {
	title: string;
	children: ReactNode;
	collapsible?: boolean;
	hint?: string;
}) {
	const palette = useSellingPalette();
	const styles = createStyles(palette);
	const [expanded, setExpanded] = useState(false);
	return (
		<View style={styles.section}>
			{collapsible ? (
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={title}
					accessibilityState={{ expanded }}
					onPress={() => setExpanded(!expanded)}
					style={styles.disclosure}
				>
					<View style={styles.flex}>
						<Text style={styles.sectionTitle}>{title}</Text>
						{hint && <Text style={styles.meta}>{hint}</Text>}
					</View>
					<MaterialCommunityIcons
						name={expanded ? "chevron-up" : "chevron-down"}
						size={20}
						color={palette.onSurfaceMuted}
					/>
				</Pressable>
			) : (
				<Text style={styles.sectionTitle}>{title}</Text>
			)}
			{(!collapsible || expanded) && children}
		</View>
	);
}
function Value({
	label,
	value,
	emphasis = false,
}: {
	label: string;
	value?: string;
	emphasis?: boolean;
}) {
	const palette = useSellingPalette();
	const styles = createStyles(palette);
	return (
		<View style={styles.valueRow}>
			<Text style={styles.valueLabel}>{label}</Text>
			<Text style={[styles.value, emphasis && { color: palette.warning }]}>
				{value || "—"}
			</Text>
		</View>
	);
}
function ItemRow({
	item,
	money,
}: {
	item: PosInvoiceDetail["items"][number];
	money: (amount: number) => string;
}) {
	const palette = useSellingPalette();
	const styles = createStyles(palette);
	const [expanded, setExpanded] = useState(false);
	const batch =
		item.batch_allocations?.map((b) => `${b.batch_no} (${b.qty})`).join(", ") ||
		item.batch_no;
	const serials = item.serial_allocations?.map((s) => s.serial_no).join(", ");
	const hasDetails =
		batch ||
		serials ||
		item.discount_amount ||
		item.discount_percentage ||
		item.warehouse ||
		item.item_note;
	return (
		<View style={styles.item}>
			<Text style={styles.itemName}>{item.item_name}</Text>
			<Text style={styles.meta}>{item.item_code}</Text>
			<View style={styles.itemValues}>
				<Text style={styles.itemQuantity}>
					{item.qty} {item.uom || ""} · {money(item.rate)}
				</Text>
				<Text style={styles.itemAmount}>{money(item.amount)}</Text>
			</View>
			{!!hasDetails && (
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={`Item details ${item.item_code}`}
					accessibilityState={{ expanded }}
					onPress={() => setExpanded(!expanded)}
					style={styles.itemDisclosure}
				>
					<Text style={styles.meta}>Item details</Text>
					<MaterialCommunityIcons
						name={expanded ? "chevron-up" : "chevron-down"}
						size={16}
						color={palette.onSurfaceMuted}
					/>
				</Pressable>
			)}
			{expanded && (
				<View style={styles.itemDetails}>
					{batch && <Text style={styles.meta}>Batch · {batch}</Text>}
					{serials && <Text style={styles.meta}>Serial · {serials}</Text>}
					{!!item.discount_percentage && (
						<Text style={styles.meta}>
							Discount · {item.discount_percentage}%
						</Text>
					)}
					{!!item.discount_amount && (
						<Text style={styles.meta}>
							Discount amount · {money(item.discount_amount)}
						</Text>
					)}
					{item.warehouse && (
						<Text style={styles.meta}>Warehouse · {item.warehouse}</Text>
					)}
					{item.item_note && <Text style={styles.meta}>{item.item_note}</Text>}
				</View>
			)}
		</View>
	);
}

export function PosInvoiceDocumentView({
	invoice,
	currency,
	precision,
	printFormat,
	onBack,
	onEdit,
	onReceive,
	onReturn,
	onCustomer,
	onNewSale,
	onOpenReturn,
	onOpenPayment,
	workflowAction,
	workflowError,
}: Props) {
	const palette = useSellingPalette();
	const styles = createStyles(palette);
	const { width } = useWindowDimensions();
	const wide = width >= 1024;
	const [more, setMore] = useState(false);
	const [editing, setEditing] = useState(false);
	const editLock = useRef(false);
	const [editError, setEditError] = useState<string | null>(null);
	useEffect(() => {
		const subscription = BackHandler.addEventListener(
			"hardwareBackPress",
			() => {
				onBack();
				return true;
			},
		);
		return () => subscription.remove();
	}, [onBack]);
	const receipt = useInvoiceReceipt();
	const request = {
		invoiceDoctype: invoice.doctype,
		invoiceName: invoice.name,
		printFormat,
	};
	const money = (amount: number) =>
		formatPosCurrency(amount, currency, precision);
	const isOrder = invoice.doctype === "Sales Order";
	const total = invoice.totals.rounded_total || invoice.totals.grand_total || 0;
	const outstanding = invoice.totals.outstanding_amount || 0;
	const status = getPosStatusPresentation({
		status: invoice.status,
		workflowEnabled: Boolean(invoice.workflow_enabled),
		workflowState: invoice.workflow_state,
	});
	const statusColors =
		status.tone === "error"
			? { color: palette.error, backgroundColor: palette.errorSurface }
			: status.tone === "warning"
				? { color: palette.warning, backgroundColor: palette.warningSurface }
				: status.tone === "success"
					? {
							color: palette.success,
							backgroundColor: palette.surfaceContainer,
						}
					: status.tone === "workflow"
						? { color: palette.primary, backgroundColor: palette.navSelected }
						: {
								color: palette.onSurface,
								backgroundColor: palette.surfaceContainer,
							};
	async function edit() {
		if (!onEdit || editLock.current) return;
		editLock.current = true;
		setEditing(true);
		setEditError(null);
		try {
			await onEdit();
		} catch (error) {
			setEditError(
				error instanceof Error ? error.message : "Unable to open draft",
			);
		} finally {
			editLock.current = false;
			setEditing(false);
		}
	}
	const primaryLabel = onEdit
		? isOrder
			? "Resume order"
			: "Resume sale"
		: onReceive
			? "Receive payment"
			: "Print receipt";
	const primary = onEdit
		? () => void edit()
		: onReceive || (() => void receipt.printReceipt(request));
	const button = (
		label: string,
		action: () => void,
		primaryButton = false,
		disabled = false,
		loading = false,
		accessibilityLabel = label,
	) => (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={accessibilityLabel}
			accessibilityState={{ disabled, busy: loading }}
			disabled={disabled}
			onPress={action}
			style={({ pressed }) => [
				styles.button,
				primaryButton && styles.primaryButton,
				pressed && styles.pressed,
				disabled && styles.disabled,
			]}
		>
			{["Print receipt", "Return items", "Share"].includes(label) && (
				<MaterialCommunityIcons
					name={
						label === "Print receipt"
							? "printer-outline"
							: label === "Return items"
								? "restore"
								: "share-variant-outline"
					}
					size={18}
					color={primaryButton ? palette.onPrimary : palette.onSurface}
				/>
			)}
			{loading ? (
				<ActivityIndicator
					testID={
						label === "Print receipt" ? "receipt-print-loading" : undefined
					}
					color={primaryButton ? palette.onPrimary : palette.onSurface}
				/>
			) : (
				<Text
					style={[styles.buttonLabel, primaryButton && styles.primaryLabel]}
				>
					{label}
				</Text>
			)}
		</Pressable>
	);
	const summary = (
		<View style={styles.summary}>
			<Text style={styles.meta}>Grand total</Text>
			<Text style={styles.grandTotal}>{money(total)}</Text>
			<View style={styles.summaryValues}>
				<Value
					label={isOrder ? "Advance paid" : "Paid"}
					value={money(invoice.totals.paid_amount || 0)}
				/>
				{!isOrder && (
					<Value
						label="Outstanding"
						value={money(outstanding)}
						emphasis={outstanding > 0}
					/>
				)}
				{!isOrder && invoice.due_date && (
					<Value label="Payment due" value={date(invoice.due_date)} />
				)}
			</View>
		</View>
	);
	const customer = (
		<Section title="Customer">
			<View style={styles.customer}>
				<MaterialCommunityIcons
					name="account-outline"
					size={22}
					color={palette.onSurfaceMuted}
				/>
				<View style={styles.flex}>
					<Text style={styles.itemName}>
						{invoice.customer_name || invoice.customer || "No customer"}
					</Text>
					<Text style={styles.meta}>{invoice.customer || "—"}</Text>
				</View>
			</View>
		</Section>
	);
	const items = (
		<Section title={`Items · ${invoice.items.length}`}>
			<Text style={styles.meta}>
				Total quantity ·{" "}
				{invoice.items.reduce((sum, item) => sum + Number(item.qty || 0), 0)}
			</Text>
			{invoice.items.map((item) => (
				<ItemRow key={item.row_name} item={item} money={money} />
			))}
		</Section>
	);
	const payments = (
		<Section title="Payments">
			<Text style={styles.meta}>Checkout payments</Text>
			{!!invoice.loyalty_points && (
				<Value
					label="Loyalty points redeemed"
					value={invoice.loyalty_points.toLocaleString()}
				/>
			)}
			{!!invoice.loyalty_amount && (
				<Value label="Loyalty credit" value={money(invoice.loyalty_amount)} />
			)}
			{invoice.payments?.length ? (
				invoice.payments.map((p, i) => (
					<View key={i}>
						<Value label={p.mode_of_payment} value={money(p.amount)} />
						{(p.transaction_reference ||
							p.reference_no ||
							p.ke_payment_request) && (
							<Text style={styles.meta}>
								{p.transaction_reference ||
									p.reference_no ||
									p.ke_payment_request}
								{p.transaction_date ? ` · ${date(p.transaction_date)}` : ""}
							</Text>
						)}
					</View>
				))
			) : (
				<Text style={styles.body}>No deposit was received at checkout.</Text>
			)}
			<Text style={[styles.meta, styles.subheading]}>
				Linked Payment Entries
			</Text>
			{invoice.payment_entries?.length ? (
				invoice.payment_entries.map((p) => (
					<Pressable
						key={p.name}
						accessibilityRole="button"
						accessibilityLabel={`View payment ${p.name}`}
						disabled={!onOpenPayment}
						onPress={() => onOpenPayment?.(p, currency)}
						style={styles.related}
					>
						<Text style={styles.link}>{p.name}</Text>
						<Value
							label={`${date(p.posting_date)} · ${p.mode_of_payment || "Unspecified"}`}
							value={`Allocated ${money(p.allocated_amount)}`}
						/>
						<Text style={styles.meta}>
							{p.docstatus === 2
								? "Cancelled"
								: p.docstatus === 0
									? "Draft"
									: "Submitted"}
						</Text>
					</Pressable>
				))
			) : (
				<Text style={styles.body}>No linked Payment Entries.</Text>
			)}
		</Section>
	);
	const taxes = (
		<Section title="Taxes and totals" collapsible={!wide}>
			<Value label="Net total" value={money(invoice.totals.net_total || 0)} />
			{invoice.taxes?.map((t, i) => (
				<Value
					key={i}
					label={t.description || t.account_head || "Tax"}
					value={money(t.tax_amount || 0)}
				/>
			))}
			{total !== invoice.totals.grand_total && (
				<Value
					label="Grand total before rounding"
					value={money(invoice.totals.grand_total || 0)}
				/>
			)}
			{invoice.totals.total_taxes_and_charges != null && (
				<Value
					label="Taxes"
					value={money(invoice.totals.total_taxes_and_charges)}
				/>
			)}
			{!!invoice.totals.change_amount && (
				<Value label="Change" value={money(invoice.totals.change_amount)} />
			)}
			{!!invoice.loyalty_amount && (
				<Value
					label="Loyalty redemption"
					value={money(invoice.loyalty_amount)}
				/>
			)}
		</Section>
	);
	const returns = (
		<Section
			title="Returns and credit notes"
			collapsible={!wide && !invoice.returns?.length}
		>
			{invoice.returns?.length ? (
				invoice.returns.map((r) => (
					<Pressable
						key={r.name}
						accessibilityRole="button"
						accessibilityLabel={`View credit note ${r.name}`}
						onPress={() => onOpenReturn(r)}
						style={styles.related}
					>
						<Text style={styles.link}>{r.name}</Text>
						<Value label={date(r.posting_date)} value={money(r.grand_total)} />
						<Text style={styles.meta}>
							{r.docstatus === 2
								? "Cancelled"
								: r.docstatus === 0
									? "Draft"
									: "Submitted"}
						</Text>
					</Pressable>
				))
			) : (
				<Text style={styles.body}>No returns have been created.</Text>
			)}
		</Section>
	);
	const audit = (
		<Section
			title="POS audit"
			collapsible={!wide}
			hint={[invoice.cashier, invoice.pos_profile].filter(Boolean).join(" · ")}
		>
			<Value label="Cashier" value={invoice.cashier} />
			<Value label="POS Profile" value={invoice.pos_profile} />
			<Value label="Opening Entry" value={invoice.opening_entry} />
			<Value label="Closing Entry" value={invoice.closing_entry} />
			<Value label="Warehouse" value={invoice.warehouse} />
			{wide && (
				<PosErpNextRecordLink doctype={invoice.doctype} name={invoice.name} />
			)}
		</Section>
	);
	const actions = (
		<View style={styles.actions}>
			{!!(workflowError || editError || receipt.error) && (
				<Text accessibilityRole="alert" style={styles.error}>
					{workflowError || editError || receipt.error}
				</Text>
			)}
			<View style={styles.secondaryActions}>
				{onReturn && button("Return items", onReturn)}
				{primaryLabel !== "Print receipt" &&
					button(
						"Print receipt",
						() => void receipt.printReceipt(request),
						false,
						receipt.isWorking,
						receipt.activeAction === "print",
					)}
				{workflowAction}
			</View>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel={
					onEdit
						? isOrder
							? "Edit draft order"
							: "Edit draft invoice"
						: primaryLabel
				}
				disabled={
					editing || (primaryLabel === "Print receipt" && receipt.isWorking)
				}
				onPress={primary}
				style={({ pressed }) => [
					styles.button,
					styles.primaryButton,
					pressed && styles.pressed,
					(editing ||
						(primaryLabel === "Print receipt" && receipt.isWorking)) &&
						styles.disabled,
				]}
			>
				<MaterialCommunityIcons
					name={
						primaryLabel === "Print receipt"
							? "printer-outline"
							: primaryLabel === "Receive payment"
								? "credit-card-outline"
								: "cart-outline"
					}
					size={18}
					color={palette.onPrimary}
				/>
				{editing ||
				(primaryLabel === "Print receipt" &&
					receipt.activeAction === "print") ? (
					<ActivityIndicator
						testID={
							primaryLabel === "Print receipt"
								? "receipt-print-loading"
								: undefined
						}
						color={palette.onPrimary}
					/>
				) : (
					<Text style={[styles.buttonLabel, styles.primaryLabel]}>
						{primaryLabel}
					</Text>
				)}
			</Pressable>
		</View>
	);
	return (
		<View style={styles.screen}>
			<View style={styles.header}>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Back to invoices"
					onPress={onBack}
					style={styles.iconButton}
				>
					<MaterialCommunityIcons
						name="arrow-left"
						size={22}
						color={palette.onSurface}
					/>
				</Pressable>
				<View style={styles.flex}>
					<Text style={styles.title}>{invoice.name}</Text>
					<View style={styles.badges}>
						<Text style={[styles.badge, statusColors]}>{status.label}</Text>
						{!isOrder && invoice.is_credit_sale && (
							<Text style={styles.badge}>Credit Sale</Text>
						)}
					</View>
					<Text style={styles.meta}>
						{date(invoice.posting_date)} ·{" "}
						{invoice.posting_time
							?.split(".")[0]
							?.split(":")
							.slice(0, 2)
							.map((part) => part.padStart(2, "0"))
							.join(":") || "—"}
					</Text>
				</View>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="More invoice actions"
					accessibilityState={{ expanded: more }}
					onPress={() => setMore(true)}
					style={styles.iconButton}
				>
					<MaterialCommunityIcons
						name="dots-horizontal"
						size={22}
						color={palette.onSurface}
					/>
				</Pressable>
			</View>
			<ScrollView
				contentContainerStyle={styles.content}
				showsVerticalScrollIndicator={false}
			>
				{wide ? (
					<View style={styles.columns}>
						<View style={styles.main}>
							{customer}
							{items}
							{payments}
							{!isOrder && returns}
						</View>
						<View style={styles.aside}>
							{summary}
							{taxes}
							{audit}
						</View>
					</View>
				) : (
					<>
						{summary}
						{customer}
						{items}
						{payments}
						{taxes}
						{!isOrder && returns}
						{audit}
					</>
				)}
			</ScrollView>
			{actions}
			<Modal
				visible={more}
				transparent
				animationType="fade"
				onRequestClose={() => setMore(false)}
			>
				<View style={styles.overlay}>
					<Pressable
						accessibilityLabel="Dismiss invoice actions"
						onPress={() => setMore(false)}
						style={StyleSheet.absoluteFill}
					/>
					<View style={styles.menu}>
						<Text style={styles.sectionTitle}>Invoice actions</Text>
						{onCustomer &&
							button("View customer", () => {
								setMore(false);
								onCustomer();
							})}
						{onNewSale &&
							button(
								"New sale",
								() => {
									setMore(false);
									onNewSale();
								},
								false,
								false,
								false,
								"Start new sale",
							)}
						{button(
							"Share",
							() => void receipt.shareReceipt(request),
							false,
							receipt.isWorking,
							receipt.activeAction === "share",
							"Share receipt",
						)}
						<PosErpNextRecordLink
							doctype={invoice.doctype}
							name={invoice.name}
						/>
						{receipt.error && (
							<Text accessibilityRole="alert" style={styles.error}>
								{receipt.error}
							</Text>
						)}
						{button("Close", () => setMore(false))}
					</View>
				</View>
			</Modal>
		</View>
	);
}
function createStyles(palette: AppPalette) {
	return StyleSheet.create({
		screen: { flex: 1, backgroundColor: palette.surface },
		flex: { flex: 1, minWidth: 0 },
		header: {
			flexDirection: "row",
			alignItems: "flex-start",
			gap: spacing.sm,
			padding: spacing.md,
			borderBottomWidth: 1,
			borderColor: palette.border,
		},
		title: {
			fontFamily: typography.fontFamily.semibold,
			fontSize: typography.size.body,
			color: palette.onSurface,
		},
		iconButton: {
			minWidth: 44,
			minHeight: 44,
			alignItems: "center",
			justifyContent: "center",
			borderRadius: radii.sm,
			backgroundColor: palette.surfaceContainer,
		},
		badges: {
			flexDirection: "row",
			flexWrap: "wrap",
			gap: spacing.xs,
			marginVertical: spacing.xs,
		},
		badge: {
			fontSize: typography.size.tiny,
			color: palette.onSurface,
			backgroundColor: palette.surfaceContainer,
			paddingHorizontal: spacing.sm,
			paddingVertical: spacing.xs,
			borderRadius: radii.pill,
		},
		content: { padding: spacing.md, paddingBottom: spacing.xl },
		columns: {
			flexDirection: "row",
			gap: spacing.xl,
			maxWidth: 1280,
			width: "100%",
			alignSelf: "center",
		},
		main: { flex: 1.65, minWidth: 0 },
		aside: { flex: 1, minWidth: 0 },
		summary: {
			backgroundColor: palette.surfaceContainer,
			padding: spacing.md,
			borderRadius: radii.md,
		},
		grandTotal: {
			color: palette.onSurface,
			fontFamily: typography.fontFamily.semibold,
			fontSize: 24,
			fontVariant: ["tabular-nums"],
			marginTop: spacing.xs,
		},
		summaryValues: {
			borderTopWidth: 1,
			borderColor: palette.border,
			marginTop: spacing.md,
			paddingTop: spacing.sm,
		},
		section: {
			paddingVertical: spacing.lg,
			borderBottomWidth: 1,
			borderColor: palette.border,
			gap: spacing.sm,
		},
		sectionTitle: {
			fontFamily: typography.fontFamily.semibold,
			fontSize: typography.size.small,
			color: palette.onSurface,
		},
		disclosure: {
			flexDirection: "row",
			alignItems: "center",
			minHeight: 44,
			gap: spacing.sm,
		},
		valueRow: {
			flexDirection: "row",
			flexWrap: "wrap",
			alignItems: "baseline",
			justifyContent: "space-between",
			gap: spacing.sm,
			paddingVertical: spacing.xs,
		},
		valueLabel: {
			color: palette.onSurfaceMuted,
			fontSize: typography.size.small,
			flexShrink: 1,
		},
		value: {
			color: palette.onSurface,
			fontSize: typography.size.small,
			fontVariant: ["tabular-nums"],
			textAlign: "right",
			flexShrink: 1,
		},
		customer: { flexDirection: "row", gap: spacing.sm },
		meta: { fontSize: typography.size.tiny, color: palette.onSurfaceMuted },
		body: { fontSize: typography.size.small, color: palette.onSurfaceMuted },
		itemName: {
			fontSize: typography.size.small,
			fontFamily: typography.fontFamily.semibold,
			color: palette.onSurface,
		},
		item: {
			paddingVertical: spacing.md,
			borderBottomWidth: StyleSheet.hairlineWidth,
			borderColor: palette.border,
			gap: spacing.xs,
		},
		itemValues: {
			flexDirection: "row",
			flexWrap: "wrap",
			justifyContent: "space-between",
			gap: spacing.sm,
			marginTop: spacing.xs,
		},
		itemQuantity: {
			flexShrink: 1,
			color: palette.onSurfaceMuted,
			fontSize: typography.size.small,
			fontVariant: ["tabular-nums"],
		},
		itemAmount: {
			flexShrink: 1,
			color: palette.onSurface,
			fontSize: typography.size.small,
			fontFamily: typography.fontFamily.semibold,
			fontVariant: ["tabular-nums"],
		},
		itemDisclosure: {
			alignSelf: "flex-start",
			flexDirection: "row",
			alignItems: "center",
			gap: spacing.xs,
			minHeight: 44,
		},
		itemDetails: {
			backgroundColor: palette.surfaceContainer,
			padding: spacing.sm,
			borderRadius: radii.sm,
			gap: spacing.xs,
		},
		subheading: { marginTop: spacing.md },
		related: {
			paddingVertical: spacing.sm,
			minHeight: 44,
			borderBottomWidth: StyleSheet.hairlineWidth,
			borderColor: palette.border,
		},
		link: {
			color: palette.primary,
			fontSize: typography.size.small,
			fontFamily: typography.fontFamily.semibold,
		},
		actions: {
			borderTopWidth: 1,
			borderColor: palette.border,
			padding: spacing.md,
			gap: spacing.sm,
		},
		secondaryActions: {
			flexDirection: "row",
			flexWrap: "wrap",
			gap: spacing.sm,
		},
		button: {
			flexDirection: "row",
			gap: spacing.xs,
			minHeight: 44,
			flexGrow: 1,
			alignItems: "center",
			justifyContent: "center",
			paddingHorizontal: spacing.md,
			paddingVertical: spacing.sm,
			borderWidth: 1,
			borderColor: palette.border,
			borderRadius: radii.sm,
		},
		primaryButton: {
			backgroundColor: palette.primary,
			borderColor: palette.primary,
		},
		buttonLabel: {
			fontSize: typography.size.small,
			fontFamily: typography.fontFamily.semibold,
			color: palette.onSurface,
		},
		primaryLabel: { color: palette.onPrimary },
		disabled: { opacity: 0.5 },
		pressed: { opacity: 0.75 },
		error: { color: palette.error, fontSize: typography.size.small },
		overlay: {
			flex: 1,
			backgroundColor: palette.scrim,
			alignItems: "center",
			justifyContent: "center",
			padding: spacing.lg,
		},
		menu: {
			backgroundColor: palette.surface,
			width: "100%",
			maxWidth: 400,
			padding: spacing.md,
			borderRadius: radii.md,
			gap: spacing.sm,
		},
	});
}

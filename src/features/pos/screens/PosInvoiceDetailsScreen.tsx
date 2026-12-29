import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { Text } from "react-native-paper";

import { PosInvoiceDocumentView } from "@/features/pos/components/PosInvoiceDocumentView";
import { ReturnRequests } from "@/features/returns/ReturnRequests";
import { useToast } from "@/components/feedback/ToastProvider";
import { usePosBootstrap } from "@/features/pos/hooks/usePosBootstrap";
import { usePosInvoiceDetails } from "@/features/pos/hooks/usePosInvoiceDetails";
import { usePosWorkflowActions } from "@/features/pos/hooks/usePosWorkflowActions";
import {
	PosCartSource,
	PosInvoicePaymentEntry,
	PosInvoiceReturn,
	PosSaleCustomer,
} from "@/features/pos/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { AppPalette, radii, spacing, typography } from "@/theme/tokens";

type PosInvoiceDetailsScreenProps = {
	invoiceDoctype?: string;
	invoiceName: string;
	onBack: () => void;
	onEditDraft?: (source: PosCartSource) => Promise<void>;
	onOpenCustomer?: (customer: string) => void;
	onOpenPaymentEntry?: (
		paymentEntry: PosInvoicePaymentEntry,
		currency: string,
	) => void;
	onOpenReturn: (invoiceReturn: PosInvoiceReturn) => void;
	onStartReturn?: (invoiceName: string) => void;
	onReceivePayment?: (customer: PosSaleCustomer, invoice: string) => void;
	onStartSale?: (customer: PosSaleCustomer) => void;
};

export function PosInvoiceDetailsScreen({
	invoiceDoctype,
	invoiceName,
	onBack,
	onEditDraft,
	onOpenCustomer,
	onOpenPaymentEntry,
	onOpenReturn,
	onStartReturn,
	onReceivePayment,
	onStartSale,
}: PosInvoiceDetailsScreenProps) {
	const { palette } = useAppearance();
	const toast = useToast();
	const styles = createStyles(palette);
	const [workflowActionsVisible, setWorkflowActionsVisible] = useState(false);
	const bootstrap = usePosBootstrap({
		manageFreshness: false,
	});
	const details = usePosInvoiceDetails({
		invoiceDoctype,
		invoiceName,
		posProfile: bootstrap.data?.pos_profile.name,
	});
	const workflowActions = usePosWorkflowActions({
		doctype: invoiceDoctype || "Sales Invoice",
		name: invoiceName,
		posProfile: bootstrap.data?.pos_profile.name,
	});
	const error = bootstrap.error ?? details.error;
	useEffect(() => {
		const message = error || workflowActions.error;
		if (message) {
			toast.error(message, {
				title: "Could not load invoice",
				dedupeKey: `invoice-details-error:${invoiceDoctype}:${invoiceName}:${message}`,
			});
		}
	}, [error, invoiceDoctype, invoiceName, toast, workflowActions.error]);

	const hasUsableDetails = Boolean(
		bootstrap.data &&
		!bootstrap.isScopeInvalidated &&
		details.data &&
		(!details.error || details.isRecoverableError),
	);
	if ((bootstrap.isLoading || details.isLoading) && !hasUsableDetails) {
		return (
			<View style={styles.state}>
				<Text style={styles.stateText}>Loading invoice…</Text>
			</View>
		);
	}

	if (!details.data || !hasUsableDetails) {
		return (
			<View style={styles.state}>
				<Text style={styles.errorText}>{error || "Invoice not found."}</Text>
				<Pressable onPress={onBack} style={styles.backButton}>
					<Text style={styles.backButtonLabel}>Back to invoices</Text>
				</Pressable>
			</View>
		);
	}

	const invoice = details.data;
	const currency =
		invoice.currency ?? bootstrap.data?.pos_profile.currency ?? "KES";
	const precision = bootstrap.data?.pos_profile.currency_precision ?? 2;
	const invoiceCustomer = invoice.customer;
	const outstandingAmount = invoice.totals.outstanding_amount || 0;
	const canReceivePayment = Boolean(
		bootstrap.data?.pos_profile.allow_customer_payments !== false &&
		invoice.doctype !== "Sales Order" &&
		invoiceCustomer &&
		outstandingAmount > 0 &&
		onReceivePayment,
	);
	const canStartReturn = Boolean(
		invoice.docstatus === 1 &&
		invoice.doctype !== "Sales Order" &&
		!invoice.is_return &&
		bootstrap.data?.pos_profile.name &&
		bootstrap.data?.pos_profile.allow_returns !== false,
	);
	const canRunWorkflowAction = Boolean(
		invoice.docstatus === 0 && workflowActions.actions.length,
	);
	const canEditDraft = Boolean(
		invoice.docstatus === 0 && invoice.can_edit !== false && onEditDraft,
	);

	const workflowModal = (
		<Modal
			animationType="fade"
			onRequestClose={() => setWorkflowActionsVisible(false)}
			transparent
			visible={workflowActionsVisible}
		>
			<View style={styles.workflowModalBackdrop}>
				<Pressable
					accessibilityLabel="Dismiss workflow actions"
					onPress={() => setWorkflowActionsVisible(false)}
					style={StyleSheet.absoluteFill}
				/>
				<View style={styles.workflowModalCard}>
					<Text style={styles.workflowModalTitle}>Actions</Text>
					{workflowActions.actions.map((transition) => (
						<Pressable
							accessibilityLabel={`Apply workflow action ${transition.action}`}
							disabled={Boolean(workflowActions.isApplying)}
							key={transition.action}
							onPress={() =>
								void workflowActions
									.apply(transition.action)
									.then((applied) => {
										if (!applied) return;
										setWorkflowActionsVisible(false);
										details.reload();
									})
							}
							style={styles.workflowActionOption}
						>
							<Text style={styles.workflowActionOptionLabel}>
								{workflowActions.isApplying === transition.action
									? "Applying…"
									: transition.action}
							</Text>
							<Text style={styles.workflowActionNextState}>
								{transition.next_state}
							</Text>
						</Pressable>
					))}
					<Pressable
						onPress={() => setWorkflowActionsVisible(false)}
						style={styles.workflowModalCancel}
					>
						<Text style={styles.workflowModalCancelLabel}>Cancel</Text>
					</Pressable>
				</View>
			</View>
		</Modal>
	);
	return (
		<>
			<PosInvoiceDocumentView
				invoice={invoice}
				returnRequests={invoice.doctype === "Sales Invoice" && invoice.docstatus === 1 && !invoice.is_return && bootstrap.data?.pos_profile.name ? <ReturnRequests profile={bootstrap.data.pos_profile.name} context="Customer" sourceDoctype="Sales Invoice" sourceName={invoice.name} /> : null}
				currency={currency}
				precision={precision}
				printFormat={bootstrap.data?.pos_profile.print_format}
				onBack={onBack}
				onEdit={
					canEditDraft
						? () =>
								onEditDraft!({ doctype: invoice.doctype, name: invoice.name })
						: undefined
				}
				onReceive={
					canReceivePayment
						? () =>
								onReceivePayment!(
									{
										customer: invoiceCustomer!,
										customerName: invoice.customer_name || invoiceCustomer!,
									},
									invoice.name,
								)
						: undefined
				}
				onReturn={
					canStartReturn && onStartReturn
						? () => onStartReturn(invoice.name)
						: undefined
				}
				onCustomer={
					invoiceCustomer && onOpenCustomer
						? () => onOpenCustomer(invoiceCustomer)
						: undefined
				}
				onNewSale={
					invoiceCustomer && onStartSale
						? () =>
								onStartSale({
									customer: invoiceCustomer,
									customerName: invoice.customer_name || invoiceCustomer,
								})
						: undefined
				}
				onOpenReturn={onOpenReturn}
				onOpenPayment={onOpenPaymentEntry}
				workflowError={workflowActions.error}
				workflowAction={
					canRunWorkflowAction ? (
						<Pressable
							accessibilityLabel="Open workflow actions"
							disabled={Boolean(workflowActions.isApplying)}
							onPress={() => setWorkflowActionsVisible(true)}
							style={styles.editDraftButton}
						>
							<Text style={styles.editDraftButtonLabel}>Actions</Text>
						</Pressable>
					) : null
				}
			/>
			{workflowModal}
		</>
	);
}

function createStyles(palette: AppPalette) {
	return StyleSheet.create({
		backButton: {
			borderColor: palette.border,
			borderRadius: radii.md,
			borderWidth: 1,
			paddingHorizontal: spacing.md,
			paddingVertical: spacing.sm,
		},
		backButtonLabel: {
			color: palette.onSurface,
			fontFamily: typography.fontFamily.semibold,
			fontSize: typography.size.small,
		},
		editDraftButton: {
			alignItems: "center",
			alignSelf: "flex-start",
			borderColor: palette.border,
			borderRadius: radii.md,
			borderWidth: 1,
			flexDirection: "row",
			gap: spacing.xs,
			paddingHorizontal: spacing.md,
			paddingVertical: spacing.sm,
		},
		editDraftButtonLabel: {
			color: palette.onSurface,
			fontFamily: typography.fontFamily.semibold,
			fontSize: typography.size.small,
		},
		errorText: {
			color: palette.error,
			fontFamily: typography.fontFamily.regular,
			fontSize: typography.size.body,
			textAlign: "center",
		},
		state: {
			alignItems: "center",
			flex: 1,
			gap: spacing.md,
			justifyContent: "center",
			padding: spacing.lg,
		},
		stateText: {
			color: palette.onSurfaceMuted,
			fontFamily: typography.fontFamily.regular,
			fontSize: typography.size.body,
		},
		workflowActionNextState: {
			color: palette.onSurfaceMuted,
			fontFamily: typography.fontFamily.regular,
			fontSize: typography.size.tiny,
		},
		workflowActionOption: {
			borderColor: palette.border,
			borderRadius: radii.md,
			borderWidth: 1,
			gap: 2,
			padding: spacing.md,
		},
		workflowActionOptionLabel: {
			color: palette.onSurface,
			fontFamily: typography.fontFamily.semibold,
			fontSize: typography.size.body,
		},
		workflowModalBackdrop: {
			alignItems: "center",
			backgroundColor: palette.scrim,
			flex: 1,
			justifyContent: "center",
			padding: spacing.lg,
		},
		workflowModalCancel: {
			alignItems: "center",
			borderColor: palette.border,
			borderRadius: radii.md,
			borderWidth: 1,
			paddingVertical: spacing.sm,
		},
		workflowModalCancelLabel: {
			color: palette.onSurface,
			fontFamily: typography.fontFamily.semibold,
			fontSize: typography.size.small,
		},
		workflowModalCard: {
			backgroundColor: palette.surfaceContainer,
			borderColor: palette.border,
			borderRadius: radii.lg,
			borderWidth: 1,
			gap: spacing.sm,
			maxWidth: 420,
			padding: spacing.lg,
			width: "100%",
		},
		workflowModalTitle: {
			color: palette.onSurface,
			fontFamily: typography.fontFamily.semibold,
			fontSize: 19,
			marginBottom: spacing.xs,
		},
	});
}

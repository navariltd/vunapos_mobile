import { useRef, useState } from "react";
import { View } from "react-native";
import { Button, Chip, HelperText, TextInput } from "react-native-paper";
import type { PosPricingOverride } from "@/features/pos/types";
import { formatMoney } from "../format";
import { spacing } from "@/theme/tokens";

type Kind = PosPricingOverride["type"];
const labels: Record<Kind, string> = {
	rate: "Selling rate",
	discount_percentage: "Discount %",
	discount_amount: "Discount amount",
};
type Props = {
	name: string;
	value?: PosPricingOverride;
	allowRate: boolean;
	allowDiscount: boolean;
	disabled: boolean;
	currency: string;
	precision: number;
	onApply: (override?: PosPricingOverride) => void;
};

/** An override is per selling unit, not a discount against the whole bill. */
export function LinePricing({
	name,
	value,
	allowRate,
	allowDiscount,
	disabled,
	currency,
	precision,
	onApply,
}: Props) {
	const [open, setOpen] = useState(false);
	const input = useRef<{ focus: () => void } | null>(null);
	const kinds: Kind[] = [
		...(allowRate ? ["rate" as const] : []),
		...(allowDiscount
			? ["discount_percentage" as const, "discount_amount" as const]
			: []),
	];
	const [selected, select] = useState<Kind>(value?.type ?? "rate");
	const kind = kinds.includes(selected) ? selected : kinds[0];
	const [raw, change] = useState(""),
		[error, report] = useState("");
	if (!kind) return null;
	const summary = !value
		? "Edit price"
		: value.type === "rate"
			? "Rate: " + formatMoney(value.value, currency, precision)
			: value.type === "discount_percentage"
				? value.value + "% discount"
				: formatMoney(value.value, currency, precision) + " discount";
	function choose(k: Kind) {
		select(k);
		change(value?.type === k ? String(value.value) : "");
		report("");
	}
	function apply() {
		const number = Number(raw.trim());
		if (
			!/^\d+(?:\.\d*)?$/.test(raw.trim()) ||
			!Number.isFinite(number) ||
			(kind === "discount_percentage" && number > 100)
		) {
			report(
				kind === "discount_percentage"
					? "Enter a percentage from 0 to 100."
					: "Enter a non-negative amount.",
			);
			input.current?.focus();
			return;
		}
		onApply({ type: kind, value: number });
		setOpen(false);
	}
	return (
		<View style={{ gap: spacing.xs }}>
			<Button
				compact
				disabled={disabled}
				accessibilityLabel={"Edit price for " + name}
				onPress={() => {
					if (!open)
						choose(value && kinds.includes(value.type) ? value.type : kind);
					setOpen(!open);
				}}
			>
				{summary}
			</Button>
			{open && (
				<>
					{kinds.length > 1 && (
						<View
							style={{
								flexDirection: "row",
								flexWrap: "wrap",
								gap: spacing.xs,
							}}
						>
							{kinds.map((k) => (
								<Chip
									key={k}
									disabled={disabled}
									selected={kind === k}
									onPress={() => choose(k)}
								>
									{labels[k]}
								</Chip>
							))}
						</View>
					)}
					<TextInput
						ref={(node: { focus: () => void } | null) => { input.current = node; }}
						error={!!error}
						accessibilityHint={error || undefined}
						dense
						mode="outlined"
						label={
							labels[kind] +
							(kind === "discount_percentage"
								? ""
								: " (" + currency + " per unit)")
						}
						accessibilityLabel={labels[kind] + " for " + name}
						keyboardType="decimal-pad"
						disabled={disabled}
						value={raw}
						onChangeText={(v) => {
							change(v);
							report("");
						}}
					/>
					{!!error && <HelperText type="error">{error}</HelperText>}
					<View style={{ flexDirection: "row", gap: spacing.xs }}>
						<Button mode="contained-tonal" disabled={disabled} onPress={apply}>
							Apply
						</Button>
						{value && kinds.includes(value.type) && (
							<Button
								disabled={disabled}
								onPress={() => {
									onApply(undefined);
									setOpen(false);
								}}
							>
								Reset price
							</Button>
						)}
					</View>
				</>
			)}
		</View>
	);
}

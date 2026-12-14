import { useState } from "react";
import { Modal, View } from "react-native";
import { Button, IconButton, Text, TextInput } from "react-native-paper";
import { PosBarcodeScannerModal } from "./PosBarcodeScannerModal";
import { receiptPin } from "../receiptPin";
import { useAppearance } from "@/theme/AppearanceProvider";

export function ReceiptPinPrompt({
	choose,
	back,
}: {
	choose: (pin: string) => void;
	back: () => void;
}) {
	const { palette } = useAppearance();
	const [value, setValue] = useState("");
	const [invalid, setInvalid] = useState(false);
	const [scanning, setScanning] = useState(false);
	const hint = "Use a letter, nine digits and a final letter.";
	function accept() {
		const pin = receiptPin(value);
		if (pin) choose(pin);
		else setInvalid(true);
	}
	if (scanning)
		return (
			<PosBarcodeScannerModal
				visible
				receiptMode
				onClose={() => setScanning(false)}
				onScan={async (raw) => {
					const pin = receiptPin(raw);
					if (!pin) return hint;
					setValue(pin);
					setInvalid(false);
					return null;
				}}
			/>
		);
	return (
		<Modal transparent visible onRequestClose={back} animationType="fade">
			<View
				style={{
					flex: 1,
					backgroundColor: "rgba(0,0,0,0.45)",
					justifyContent: "center",
					padding: 24,
				}}
			>
				<View
					style={{
						backgroundColor: palette.surface,
						borderRadius: 12,
						padding: 20,
						gap: 12,
					}}
				>
					<Text accessibilityRole="header" variant="titleMedium">
						KRA PIN for this receipt?
					</Text>
					<View style={{ flexDirection: "row", alignItems: "center" }}>
						<TextInput
							style={{ flex: 1 }}
							label="KRA PIN"
							accessibilityLabel="Receipt KRA PIN"
							autoFocus
							autoCapitalize="characters"
							autoCorrect={false}
							value={value}
							onChangeText={(v) => {
								setValue(v.toUpperCase());
								setInvalid(false);
							}}
							onSubmitEditing={accept}
						/>
						<IconButton
							icon="barcode-scan"
							accessibilityLabel="Scan receipt KRA PIN"
							onPress={() => setScanning(true)}
						/>
					</View>
					{invalid && (
						<Text accessibilityRole="alert" style={{ color: palette.error }}>
							{hint}
						</Text>
					)}
					<View
						style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}
					>
						<Button onPress={() => choose("")}>No</Button>
						<Button mode="contained" onPress={accept}>
							Yes
						</Button>
					</View>
				</View>
			</View>
		</Modal>
	);
}

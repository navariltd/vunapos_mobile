// Accept only a plain token, never extract an identifier from a URL or QR payload.
export function receiptPin(raw?: string | null) {
	const token = raw?.trim().toUpperCase() || "";
	return /^[A-Z][0-9]{9}[A-Z]$/.test(token) ? token : null;
}

export function needsReceiptPin(
	enabled?: boolean,
	walkIn?: boolean,
	existing?: string | null,
) {
	return Boolean(enabled && walkIn && !existing?.trim());
}

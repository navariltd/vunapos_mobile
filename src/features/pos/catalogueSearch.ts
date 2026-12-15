type Searchable = { item_code: string; item_name: string; barcode?: string | null; barcodes?: string[] };

export function barcodeMatch(item: Searchable, query: string) {
	const needle = query.trim().toLowerCase();
	if (!needle) return null;
	return matchBarcode(item, needle, /^\d{4,}$/.test(needle));
}

function matchBarcode(item: Searchable, needle: string, partial: boolean) {
	if (item.barcode?.toLowerCase() === needle || item.barcodes?.some(code => code.toLowerCase() === needle)) return "exact";
	if (partial && (item.barcode?.includes(needle) || item.barcodes?.some(code => code.includes(needle)))) return "partial";
	return null;
}

// One insertion, deletion, substitution or adjacent transposition.
function nearWord(a: string, b: string): boolean {
	if (a.length < 4 || !/^\p{L}+$/u.test(a) || !/^\p{L}+$/u.test(b) || Math.abs(a.length - b.length) > 1) return false;
	let i = 0;
	while (i < Math.min(a.length, b.length) && a[i] === b[i]) i++;
	if (a.length !== b.length) return a.slice(i + Number(a.length > b.length)) === b.slice(i + Number(b.length > a.length));
	return a.slice(i + 1) === b.slice(i + 1) ||
		(a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

function nameSuggestion(name: string, tokens: string[]): boolean {
	const words: string[] = name.match(/[\p{L}\p{N}]+/gu) ?? [];
	if (tokens.length > words.length) return false;
	// Reserve literal words first, so a typo cannot take a word needed by
	// another token. Each query token needs a distinct word in the name.
	const rest = tokens.filter((token) => {
		const idx = words.indexOf(token);
		if (idx < 0) return true;
		words.splice(idx, 1);
		return false;
	});
	return rest.every((token) => {
		const idx = words.findIndex((word) => nearWord(token, word));
		if (idx < 0) return false;
		words.splice(idx, 1);
		return true;
	});
}

export function catalogueMatch(item: Searchable, query: string) {
	return prepareCatalogueQuery(query).match(item);
}

export function prepareCatalogueQuery(query: string) {
	const needle = query.trim().toLowerCase();
	const tokens = needle ? needle.split(/\s+/) : [];
	const partial = /^\d{4,}$/.test(needle);
	// A single short word can only match literally (already checked below).
	const suggest = (tokens.length > 1 || needle.length >= 4) && /\p{L}/u.test(needle)
		&& tokens.every(word => /^[\p{L}\p{N}]+$/u.test(word));
	function match(item: Searchable) {
		if (!needle) return null;
		const barcode = matchBarcode(item, needle, partial);
		if (barcode) return barcode;
		const code = item.item_code.toLowerCase();
		if (code.startsWith(needle)) return "codePrefix";
		const name = item.item_name.toLowerCase();
		if (name.includes(needle) || code.includes(needle)) return "literal";
		return suggest && nameSuggestion(name, tokens) ? "suggestion" : null;
	}
	function accepts(item: Searchable) {
		if (!needle || match(item)) return true;
		if (tokens.length < 2) return false;
		const text = `${item.item_name} ${item.item_code} ${item.barcode || ""}`.toLowerCase();
		return tokens.every(word => text.includes(word));
	}
	return { match, accepts };
}

export function requiresManualSelection(item: Searchable, query: string) {
	const match = catalogueMatch(item, query);
	return match === "partial" || match === "suggestion";
}

export function searchCatalogue<T extends Searchable>(items: T[], query: string, includeServerMatches = false): T[] {
	const needle = query.trim().toLowerCase();
	if (!needle) return items;
	const groups: Record<string, T[]> = { exact: [], partial: [], codePrefix: [], literal: [], suggestion: [] };
	const matcher = prepareCatalogueQuery(needle);
	for (const item of items) {
		const match = matcher.match(item);
		if (match) groups[match].push(item);
		else if (includeServerMatches) groups.literal.push(item); // serial or batch
	}
	return Object.values(groups).flat();
}

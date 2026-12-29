import { profileAccess, resolveNavigation } from "@/features/shell/navigation";

test("returns has its own permitted destination independently of stock",()=>{
	for(const mode of ["Retail","Restaurant"] as const){
		const access=profileAccess({return_requests:{customer:true,depot:false}},mode);
		const nav=resolveNavigation({mode,...access,stock:false});
		expect(nav.secondary.some(item=>item.id==="returns"&&item.href==="/return-requests")).toBe(true);
		expect(nav.permits("stock")).toBe(false);
		expect(resolveNavigation({mode,returns:false}).permits("returns")).toBe(false);
	}
});

test("restaurant payment history does not grant cashier actions", () => {
	const profile = { allow_customer_payments: true, navigation_access: {
		sales: true, customers: true, receive: true, history: true, reconcile: true,
	} };
	expect(profileAccess(profile, "Restaurant", false)).toMatchObject({
		payments: true, history: true, receive: false, reconcile: false,
	});
	expect(profileAccess({ ...profile, allow_payment_history: false }, "Restaurant", false).payments).toBe(false);
	expect(profileAccess({ ...profile, allow_customer_payments: false }, "Restaurant", true).payments).toBe(false);
});

test("recomputes retail routes from both current grants and profile switches", () => {
	const grants = {
		sales: true,
		customers: true,
		receive: false,
		history: true,
		reconcile: false,
	};
	const resolve = (
		profile: Parameters<typeof profileAccess>[0],
		stock = false
	) =>
		resolveNavigation({
			mode: "Retail",
			stock,
			...profileAccess(profile, "Retail"),
		});
	expect(
		resolve({ navigation_access: grants }, true).primary.map((d) => d.label)
	).toEqual(["Home", "Sales", "Payments", "Stock", "Shift"]);
	const limited = resolve({
		navigation_access: grants,
		allow_payment_history: false,
		allow_customer_management: false,
	});
	expect(limited.permits("customers")).toBe(false);
	expect(limited.allowsTab("Payments")).toBe(false);
	expect(limited.permits("stock")).toBe(false);
	expect(resolve({}).primary.map((d) => d.id)).toEqual(["home", "shift"]);
});

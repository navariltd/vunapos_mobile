import { customerSaleBlocker } from "@/features/restaurant/logic/customerSale";
import { newOrderDraft } from "@/features/restaurant/logic/orderDraft";
const draft = newOrderDraft({ pos_profile: "Cafe", service_type: "Takeaway", idempotency_key: "draft" });
it("allows an empty cart but never drops a pending attempt or local edits", () => {
  expect(customerSaleBlocker(null)).toBeNull();
  expect(customerSaleBlocker(draft)).toBeNull();
  expect(customerSaleBlocker({ ...draft, placement: {} })).toMatch(/recover/);
  expect(customerSaleBlocker({ ...draft, opened_visit: "VISIT" })).toMatch(/recover/);
  expect(customerSaleBlocker({ ...draft, headerEdits: { order_note: "Keep me" } })).toMatch(/current cart/);
  expect(customerSaleBlocker({ ...draft, edits: { line: { qty: 2 } } })).toMatch(/current cart/);
});

import { pendingBill } from "../src/features/restaurant/logic/pendingBill";

it.each([
  ["Queued", "Bill queued"],
  ["Processing", "Submitting bill"],
  ["Failed", "Submission failed"],
  ["Requires Review", "Bill needs review"],
  ["Cancelled", "Bill cancelled"],
])("does not offer workflow approval for %s", (status, title) => {
  expect(pendingBill({ docstatus: 0, queue_status: status })).toMatchObject({ title, workflow: false });
});

it("recognizes legacy workflow drafts and terminal document states", () => {
  expect(pendingBill({ docstatus: 0 })).toMatchObject({ workflow: true });
  expect(pendingBill({ docstatus: 2 })).toMatchObject({ title: "Bill cancelled", workflow: false });
  expect(pendingBill({ docstatus: 1, queue_status: "Processing" })).toBeNull();
});

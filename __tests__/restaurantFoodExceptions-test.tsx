import { fireEvent, render, screen } from "@testing-library/react-native";
import { applyFoodException, reviewFood } from "@/features/restaurant/api/restaurantApi";
import { RestaurantApiError } from "@/features/restaurant/api/restaurantClient";
import { FoodExceptions } from "@/features/restaurant/components/FoodExceptions";
import { foodCommand, type FoodReview } from "@/features/restaurant/logic/foodException";
import type { KitchenTicketDTO } from "@/features/restaurant/types";

const mockStore = new Map<string,string>();
jest.mock("expo-sqlite/kv-store", () => ({
  getItemSync: (k:string) => mockStore.get(k) ?? null, setItemSync: (k:string,v:string) => mockStore.set(k,v),
  removeItemSync: (k:string) => mockStore.delete(k),
}));
jest.mock("expo-font", () => ({ ...jest.requireActual("expo-font"), isLoaded: () => true }));
const mockRestaurant = { connection: { companyUrl:"site",sessionId:"sid" }, posProfile:"Till" };
jest.mock("@/features/restaurant/context/RestaurantContext", () => ({ useRestaurant: () => mockRestaurant }));
jest.mock("@/features/restaurant/api/restaurantApi", () => ({ applyFoodException: jest.fn(), reviewFood: jest.fn() }));
const quote = {ticket:"K1",fingerprint:"v1",lines:[{line_id:"l1",item_name:"Pizza",max_qty:2,uom:"Nos"}]};
const ticket = {name:"K1",can_reject:true,status:"Ready",modified:"m1"} as KitchenTicketDTO;
const element = (can_reject=true) => <FoodExceptions user="manager" ticket={{...ticket,can_reject}} changed={jest.fn()} />;
const submit = jest.mocked(applyFoodException);
beforeEach(() => {jest.resetAllMocks();mockStore.clear();jest.mocked(reviewFood).mockResolvedValue(quote);});
async function reject() {
  await fireEvent.press(screen.getByText("Food exceptions"));
  expect(screen.queryByText("Request remake")).toBeNull();
  await fireEvent.press(screen.getByText("Record rejected food"));
  await fireEvent.changeText(await screen.findByLabelText("Portions of Pizza"),"1");
  await fireEvent.changeText(screen.getByLabelText("Exception reason"),"Cold");
  await fireEvent.press(screen.getByLabelText("Remove charge"));
  await fireEvent.press(screen.getByText("Confirm: Record rejected food"));
}
it("identifies reason, quantity and outcome requirements before saving a request", async () => {
  await render(element());
  await fireEvent.press(screen.getByText("Food exceptions"));
  await fireEvent.press(screen.getByText("Record rejected food"));
  await screen.findByLabelText("Portions of Pizza");
  await fireEvent.press(screen.getByText("Confirm: Record rejected food"));
  expect(screen.getByText("Enter a reason of up to 500 characters.")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Exception reason"), "Cold");
  expect(screen.queryByText("Enter a reason of up to 500 characters.")).toBeNull();
  expect(screen.getByText("Enter at least one eligible portion.")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Portions of Pizza"), "3");
  expect(screen.getByText("Check the quantity for Pizza.")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Portions of Pizza"), "1");
  expect(screen.getByText("Choose an outcome before confirming.")).toBeTruthy();
  expect(submit).not.toHaveBeenCalled();
  expect(mockStore.size).toBe(0);
  await fireEvent.press(screen.getByLabelText("Remove charge"));
  expect(screen.queryByText("Choose an outcome before confirming.")).toBeNull();
});
it("replays a lost response with the original reviewed quantities and charge decision", async () => {
  submit.mockRejectedValueOnce(new Error("Connection lost"));
  const first = await render(element());
  await reject();
  await screen.findByText("Retry original request");
  await first.unmount(); await render(element(false));
  await fireEvent.press(screen.getByText("Review unconfirmed request"));
  await fireEvent.press(screen.getByText("Retry original request"));
  await screen.findByText("Rejection recorded.");
  expect(submit.mock.calls[1]).toEqual(submit.mock.calls[0]);
  expect(submit.mock.calls[0][2]).toMatchObject({charge:"Remove charge",quantities:{l1:1},fingerprint:"v1"});
  expect(mockStore.size).toBe(0);
});
it("discards a stale review without silently updating the fingerprint and retrying", async () => {
  submit.mockRejectedValueOnce(new RestaurantApiError("Review changed",{code:"REJECTION_CHANGED"}));
  await render(element()); await reject(); await screen.findByText("Review changed");
  expect(mockStore.size).toBe(0); expect(screen.queryByText("Retry original request")).toBeNull();
});
it.each(["remake","waste","cancel"] as const)("builds the exact %s server command", kind => {
  const review: FoodReview = { kind, quote, status:"Sent", modified:"m1" };
  const form = {amounts:{l1:"1"},decision:"Discard",reason:"Guest request"};
  const payload = foodCommand(review,form,"key");
  expect(payload).toEqual({ticket:"K1",reason:"Guest request",request_key:"key", ...(kind === "cancel" ?
    {expected_status:"Sent",expected_modified:"m1"} : {fingerprint:"v1",quantities:{l1:1},...(kind === "remake" ? {disposition:"Discard"} : {})})});
  if (kind !== "cancel") expect(() => foodCommand(review,{...form,amounts:{l1:"3"}},"key")).toThrow(/quantity/);
});

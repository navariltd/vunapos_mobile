import { render, screen, fireEvent, waitFor } from "@testing-library/react-native";
import { BillSheet, PaymentStep, walkoutAllowed } from "@/features/restaurant/components/BillSheet";
import { checkoutSession, recordWalkout } from "@/features/restaurant/api/restaurantApi";
import type { SessionBillDTO, SessionSettlementDTO } from "@/features/restaurant/types";
import type { PosCheckoutFieldDefinition } from "@/features/pos/types";

const mockProfile = { allow_credit_sales: true, ask_walkin_kra_pin: true, checkout_fields: [] as PosCheckoutFieldDefinition[] };

const mockBill = { can_record_walkout:true, can_checkout:true,fingerprint:"review",
  session:{name:"visit",status:"Open",customer_name:"Guest",currency:"KES"},
  invoice:{items:[],totals:{grand_total:150}}, gateway_links:[] } as unknown as SessionBillDTO;
jest.mock("@/features/pos/hooks/usePosCustomerLoyalty",()=>({usePosCustomerLoyalty:()=>({data:null})}));
jest.mock("@/features/pos/hooks/usePosCustomerShippingAddresses",()=>({usePosCustomerShippingAddresses:()=>({data:[]})}));
jest.mock("@/features/pos/hooks/usePosWorkflowActions",()=>({usePosWorkflowActions:()=>({actions:[{action:"Approve",next_state:"Approved"}],apply:jest.fn().mockResolvedValue(true)})}));
jest.mock("@/features/restaurant/hooks/usePolledResource", () => ({ usePolledResource: () => ({data:mockBill,refresh:jest.fn()}) }));
jest.mock("@/features/restaurant/hooks/useReceipt", () => ({useReceipt:()=>({})}));
jest.mock("@/features/restaurant/api/restaurantApi", () => ({recordWalkout:jest.fn(),checkoutSession:jest.fn()}));
jest.mock("@/features/restaurant/components/Sheet", () => ({Sheet:({children,footer}:{children:React.ReactNode;footer:React.ReactNode})=><>{children}{footer}</>}));
jest.mock("@/features/pos/components/CheckoutWorkflowFrame", () => ({ CheckoutWorkflowFrame: ({ children, footer, summary }: any) => <>{children}{summary}{footer}</> }));
jest.mock("@/features/restaurant/context/RestaurantContext", () => ({useRestaurant:()=>({
  connection:{companyUrl:"site",sessionId:"sid"}, shiftReady:true,canTakePayment:true,currencyPrecision:2,posProfile:"Till",profile:mockProfile,paymentModes:[{mode_of_payment:"Cash",type:"Cash"},{mode_of_payment:"Bank",type:"Bank"}],
})}));
jest.mock("@/features/restaurant/context/RestaurantPin", () => ({useRestaurantPin:()=>({credentials:()=>({salesperson:"Pat",salesperson_token:"pin"}),completed:jest.fn(),failed:jest.fn()})}));
jest.mock("expo-font", () => ({ ...jest.requireActual("expo-font"), isLoaded: () => true }));

it("marks configured required invoice details before restaurant checkout", async () => {
  const previous = mockBill.invoice.doctype;
  mockBill.invoice.doctype = "Sales Invoice";
  mockProfile.checkout_fields = [{ doctype: "Sales Invoice", fieldname: "custom_note", label: "Delivery note", fieldtype: "Data", required: true }];
  jest.mocked(checkoutSession).mockClear();
  try {
    await render(<PaymentStep bill={mockBill} currency="KES" precision={2} onBack={jest.fn()} onBillChanged={jest.fn()} onClose={jest.fn()} onSettled={jest.fn()} />);
    await fireEvent.press(screen.getByText("Complete sale"));
    expect(checkoutSession).not.toHaveBeenCalled();
    expect(screen.getByText("This field is required.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Delivery note"), "Reception");
    expect(screen.queryByText("This field is required.")).toBeNull();
  } finally { mockProfile.checkout_fields = []; mockBill.invoice.doctype = previous; }
});
it("blocks walkout for a blocked checkout, pending payment, handover or fully covered bill", () => {
  expect(walkoutAllowed({...mockBill,can_checkout:false})).toBe(false);
  const link = {name:"P",mode_of_payment:"Card",payment_gateway:"Bank",amount:50,status:"Paid"};
  for (const extra of [{status:"Pending"},{handover_required:true},{amount:150}])
    expect(walkoutAllowed({...mockBill,gateway_links:[{...link,...extra}]})).toBe(false);
  expect(walkoutAllowed({...mockBill,gateway_links:[link]})).toBe(true);
});
it("identifies a missing walkout reason without recording a transaction", async () => {
  jest.mocked(recordWalkout).mockClear();
  await render(<BillSheet session={mockBill.session} onClose={jest.fn()} onSettled={jest.fn()} />);
  await fireEvent.press(screen.getByText("Record walkout"));
  await fireEvent.changeText(screen.getByLabelText("Walkout reason"), "   ");
  await fireEvent.press(screen.getByText("Confirm walkout"));
  expect(screen.getByText("Enter a reason for the walkout.")).toBeTruthy();
  expect(recordWalkout).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Walkout reason").props.editable).not.toBe(false);
  await fireEvent.changeText(screen.getByLabelText("Walkout reason"), "Guest left");
  expect(screen.queryByText("Enter a reason for the walkout.")).toBeNull();
});
it("sends a reviewed unpaid bill and reason, with PIN credentials but no invented payment", async () => {
  const result = {session:{walkout_reason:"Guest left",status:"Settling"},invoice:{docstatus:0}} as SessionSettlementDTO;
  jest.mocked(recordWalkout).mockResolvedValue(result);
  const settled = jest.fn();
  await render(<BillSheet session={mockBill.session} onClose={jest.fn()} onSettled={settled} />);
  await fireEvent.press(screen.getByText("Record walkout"));
  await fireEvent.changeText(screen.getByLabelText("Walkout reason")," Guest left ");
  await fireEvent.press(screen.getByText("Confirm walkout"));
  await waitFor(()=>expect(settled).toHaveBeenCalledWith(result));
  expect(jest.mocked(recordWalkout).mock.calls[0][1]).toEqual({session:"visit",pos_profile:"Till",fingerprint:"review",reason:"Guest left",salesperson:"Pat",salesperson_token:"pin"});
});
it("a credit checkout does not retain the default cash allocation",async()=>{
  const result={session:{status:"Settling"},invoice:{docstatus:0}} as SessionSettlementDTO;
  jest.mocked(checkoutSession).mockResolvedValue(result);
  const settled=jest.fn();
  await render(<BillSheet session={mockBill.session} onClose={jest.fn()} onSettled={settled}/>);
  await fireEvent.press(screen.getByText("Checkout"));
  await fireEvent.press(screen.getByRole("switch", { name: "Credit sale" }));
  expect(screen.getByLabelText("Cash amount").props.editable).toBe(false);
  expect(screen.getByLabelText("Bank amount").props.editable).toBe(false);
  await fireEvent.press(screen.getByText("Complete credit sale"));
  await waitFor(()=>expect(settled).toHaveBeenCalledWith(result));
  expect(jest.mocked(checkoutSession).mock.calls[0][1]).toMatchObject({is_credit_sale:true,payments:[],fingerprint:"review"});
});
it("supports one-click allocation and manually edited splits through the shared controls", async () => {
  jest.mocked(checkoutSession).mockClear();
  jest.mocked(checkoutSession).mockResolvedValue({ session: { status: "Settling" }, invoice: { docstatus: 0 } } as SessionSettlementDTO);
  await render(<PaymentStep bill={mockBill} currency="KES" precision={2} onBack={jest.fn()} onBillChanged={jest.fn()} onClose={jest.fn()} onSettled={jest.fn()} />);
  await fireEvent.press(screen.getByLabelText("Allocate all to Bank"));
  expect(screen.getByLabelText("Cash amount").props.value).toBe("");
  expect(screen.getByLabelText("Bank amount").props.value).toBe("150");
  await fireEvent.changeText(screen.getByLabelText("Bank amount"), "50");
  await fireEvent.changeText(screen.getByLabelText("Cash amount"), "100");
  await fireEvent.press(screen.getByText("Complete sale"));
  await waitFor(() => expect(checkoutSession).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
    fingerprint: "review", payments: [{ mode_of_payment: "Cash", amount: 100 }, { mode_of_payment: "Bank", amount: 50 }],
  })));
});
it("reopens a workflow bill without offering collection again",async()=>{
  const original=mockBill.session.status;
  try {
    mockBill.session.status="Settling"; mockBill.invoice.docstatus=0;
    const close=jest.fn();
    await render(<BillSheet session={mockBill.session} onClose={close} onSettled={jest.fn()}/>);
    expect(screen.queryByText("Checkout")).toBeNull();
    await fireEvent.press(screen.getByText("Approve → Approved"));
    expect(close).toHaveBeenCalled();
  } finally { mockBill.session.status=original; }
});
it("retains the original reason after an uncertain result and retries unchanged", async () => {
  jest.mocked(recordWalkout).mockClear();
  jest.mocked(recordWalkout).mockRejectedValue(new Error("Connection lost"));
  const settled = jest.fn();
  await render(<BillSheet session={mockBill.session} onClose={jest.fn()} onSettled={settled} />);
  await fireEvent.press(screen.getByText("Record walkout"));
  await fireEvent.changeText(screen.getByLabelText("Walkout reason"), "Guest left");
  await fireEvent.press(screen.getByText("Confirm walkout"));
  await screen.findByText("Connection lost");
  expect(settled).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Walkout reason").props.editable).toBe(false);
  expect(screen.getByLabelText("Walkout reason").props.value).toBe("Guest left");
  await fireEvent.press(screen.getByText("Confirm walkout"));
  await waitFor(() => expect(recordWalkout).toHaveBeenCalledTimes(2));
  expect(jest.mocked(recordWalkout).mock.calls[1][1]).toEqual(jest.mocked(recordWalkout).mock.calls[0][1]);
});
it.each([null,"A123456789Z"])("uses the visit PIN if scanned, otherwise offers a receipt without PIN (%s)",async scanned=>{
  mockBill.session.customer_is_walkin=true;
  mockBill.session.receipt_kra_pin=scanned;
  try{
    await render(<BillSheet session={mockBill.session} onClose={jest.fn()} onSettled={jest.fn()}/>);
    await fireEvent.press(screen.getByText("Checkout"));
    if(!scanned)await fireEvent.press(screen.getByText("No"));
    expect(screen.queryByText("KRA PIN for this receipt?")).toBeNull();
    await fireEvent.press(screen.getByText("Complete sale"));
    await waitFor(()=>expect(checkoutSession).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({session:"visit",tax_id:scanned||""})));
  }finally{delete mockBill.session.customer_is_walkin;delete mockBill.session.receipt_kra_pin}
});

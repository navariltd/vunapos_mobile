import { useState } from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { ReceiveStockForm } from "@/features/stock/ReceiveStockForm";
import type { Transfer } from "@/features/stock/receiveTransfer";

jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);
jest.mock("@/components/feedback/ToastProvider", () => ({
  useToast: () => ({ error: jest.fn() }), ToastProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("@/features/pos/components/PosItemSearch", () => ({ PosItemSearch: () => null }));
jest.mock("@/features/pos/components/PosSellingWorkspace", () => ({
  PosSellingWorkspace: ({ onOpenCart }: { onOpenCart: () => void }) => {
    const { Button } = require("react-native");
    return <Button title="Open cart" onPress={onOpenCart}/>;
  },
}));
jest.mock("@/features/pos/components/PosCartDrawer", () => ({ PosCartDrawer: ({ children }: { children: React.ReactNode }) => children }));
const transfer = { name:"OUT-1", warehouse:"Depot", items:[{
  name:"row-1", item_code:"MILK", item_name:"Milk", remaining_qty:10, stock_uom:"Pc", uom:"Pc",
  tracking:[{batch_no:"A",qty:5},{batch_no:"B",qty:5}],
}],receipts:[],status:"Awaiting receipt",fingerprint:null } satisfies Transfer;

it("reveals a mismatched receipt allocation, clears it when corrected and only saves from review", async () => {
  const save = jest.fn();
  function Harness() {
    const [qty,setQty] = useState<Record<string,string>>({});
    const [units,setUnits] = useState<Record<string,string>>({});
    const [parts,setParts] = useState<Record<string,string[]>>({});
    return <ReceiveStockForm transfer={transfer} qty={qty} setQty={setQty} units={units} setUnits={setUnits}
      parts={parts} setParts={setParts} busy={false} online error="" onBack={()=>{}} onReceive={save}/>;
  }
  const screen = await render(<Harness/>);
  await fireEvent.press(screen.getByText("Open cart"));
  await fireEvent.changeText(screen.getByLabelText("Quantity for Milk"), "8");
  await fireEvent.press(screen.getByText("Confirm items"));
  expect(screen.getByText("Select batches or serial numbers totalling 8 Pc for Milk.")).toBeTruthy();
  expect(screen.getByLabelText("Accepted quantity from B")).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText("Accepted quantity from B"), "3");
  expect(screen.queryByText("Select batches or serial numbers totalling 8 Pc for Milk.")).toBeNull();
  await fireEvent.press(screen.getByText("Confirm items"));
  expect(screen.getByText("Receipt draft")).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Save"));
  expect(save).toHaveBeenCalledTimes(1);
});

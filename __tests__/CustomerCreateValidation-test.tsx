import { fireEvent, render } from "@testing-library/react-native";
import { CustomerCreateSheet } from "@/features/pos/components/CustomerCreateSheet";
const mockCreate = jest.fn().mockResolvedValue({ customer: "Customer 1" });
jest.mock("@/features/pos/hooks/useCreatePosCustomer", () => ({
  useCreatePosCustomer: () => ({ create: mockCreate, isCreating: false, error: null }),
}));
jest.mock("@/features/restaurant/components/Sheet", () => ({
  Sheet: ({ children, footer }: { children: React.ReactNode; footer: React.ReactNode }) => <>{children}{footer}</>,
}));
jest.mock("@/theme/useSellingPalette", () => ({
  useSellingPalette: () => ({ primary: "orange", onPrimary: "white", error: "red", border: "gray", surface: "white", onSurface: "black" }),
}));
it("explains a missing name on Save, clears the error and submits valid input", async () => {
  const created = jest.fn();
  const screen = await render(<CustomerCreateSheet posProfile="Retail" onClose={() => {}} onCreated={created} />);
  expect(screen.queryByText("Enter a customer name.")).toBeNull();
  await fireEvent.press(screen.getByText("Save"));
  expect(screen.getByText("Enter a customer name.")).toBeTruthy();
  expect(mockCreate).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText("Customer name"), "Test customer");
  expect(screen.queryByText("Enter a customer name.")).toBeNull();
  await fireEvent.press(screen.getByText("Save"));
  expect(mockCreate).toHaveBeenCalledWith("Test customer", "Retail");
  expect(created).toHaveBeenCalledWith("Customer 1");
});

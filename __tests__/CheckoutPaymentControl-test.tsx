import { fireEvent, render, screen } from "@testing-library/react-native";
import { CheckoutPaymentControl } from "@/features/pos/components/CheckoutPaymentControl";
jest.mock("expo-font", () => ({ ...jest.requireActual("expo-font"), isLoaded: () => true }));
it("shares editable amount and one-click allocation without owning payment state", async () => {
  const onChange = jest.fn(), onAllocate = jest.fn();
  const props = { mode: "Cash", amount: "150", currency: "KES", onChange, onAllocate };
  const view = await render(<CheckoutPaymentControl {...props} />);
  await fireEvent.changeText(screen.getByLabelText("Cash amount"), "125.50");
  expect(onChange).toHaveBeenCalledWith("125.50");
  await fireEvent.press(screen.getByLabelText("Allocate all to Cash"));
  expect(onAllocate).toHaveBeenCalledTimes(1);
  await view.rerender(<CheckoutPaymentControl {...props} disabled />);
  expect(screen.getByLabelText("Cash amount").props.editable).toBe(false);
  await fireEvent.changeText(screen.getByLabelText("Cash amount"), "90");
  await fireEvent.press(screen.getByLabelText("Allocate all to Cash"));
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onAllocate).toHaveBeenCalledTimes(1);
});

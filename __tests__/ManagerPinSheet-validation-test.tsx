import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ManagerPinSheet } from "@/features/restaurant/components/ManagerPinSheet";
import { verifyManagerPin } from "@/features/restaurant/api/restaurantApi";

jest.mock("@/features/restaurant/components/Sheet", () => ({
  Sheet: ({ children, footer }: { children: React.ReactNode; footer: React.ReactNode }) => <>{children}{footer}</>,
}));
jest.mock("@/features/restaurant/context/RestaurantContext", () => ({
  useRestaurant: () => ({ connection: { companyUrl: "site", sessionId: "sid" }, posProfile: "Till" }),
}));
jest.mock("@/features/restaurant/api/restaurantApi", () => ({ verifyManagerPin: jest.fn() }));

it("marks an empty PIN, clears feedback on correction and preserves approval context", async () => {
  const approved = jest.fn();
  jest.mocked(verifyManagerPin).mockResolvedValue({ token: "approval-token" });
  await render(<ManagerPinSheet action="item_removal" approvalProfile="Manager Till" onApproved={approved} onClose={jest.fn()} />);
  await fireEvent.press(screen.getByText("Approve"));
  expect(screen.getByText("Enter a manager PIN.")).toBeTruthy();
  expect(verifyManagerPin).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText("Manager PIN"), "1234");
  expect(screen.queryByText("Enter a manager PIN.")).toBeNull();
  await fireEvent.press(screen.getByText("Approve"));
  await waitFor(() => expect(approved).toHaveBeenCalledWith("approval-token"));
  expect(verifyManagerPin).toHaveBeenCalledWith(expect.anything(), {
    pos_profile: "Manager Till", pin: "1234", action: "item_removal",
  });
});

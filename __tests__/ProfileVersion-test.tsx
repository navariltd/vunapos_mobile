import { render, waitFor } from "@testing-library/react-native";
import { ProfileVersion } from "@/features/shell/components/ProfileVersion";
jest.mock("@vunapos/updater", () => ({
  getNativeUpdater: () => ({
    getInstalledApplication: async () => ({versionName:"2.3.4",versionCode:123}),
  }),
}));
it("shows the app name above the installed version without the build", async () => {
  const screen = await render(<ProfileVersion />);
  expect(screen.getByText("VunaPOS")).toBeTruthy();
  await waitFor(() => expect(screen.getByText("Version 2.3.4")).toBeTruthy());
  expect(screen.queryByText(/Build/)).toBeNull();
});

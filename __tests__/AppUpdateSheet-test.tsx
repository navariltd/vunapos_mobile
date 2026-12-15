import { fireEvent, render } from "@testing-library/react-native";

import { AppUpdateSheet } from "@/features/appUpdates/AppUpdateSheet";

const mockUseAppUpdate = jest.fn();
const mockUseNetworkStatus = jest.fn();
const checkForUpdates = jest.fn();
const dismissReadyUpdate = jest.fn();
const downloadUpdate = jest.fn();
const installUpdate = jest.fn();
const reopenUpdateSheet = jest.fn();

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 20, left: 0, right: 0, top: 24 }),
}));
jest.mock("@/theme/AppearanceProvider", () => ({
  useAppearance: () => ({ palette: jest.requireActual("@/theme/tokens").lightPalette }),
}));
jest.mock("@/features/appUpdates/AppUpdateProvider", () => ({
  useAppUpdate: () => mockUseAppUpdate(),
}));
jest.mock("@/services/NetworkStatusProvider", () => ({
  useNetworkStatus: () => mockUseNetworkStatus(),
}));

const release = {
  downloadUrl: "https://releases.example.test/files/vunapos.apk",
  fileSize: 10485760,
  mandatory: true,
  release: "MOBILE-REL-101",
  releaseNotes: "Reliable checkout\nPrinter fixes",
  sha256: "a".repeat(64),
  versionCode: 101,
  versionName: "1.0.1",
};

function state(overrides: Record<string, unknown> = {}) {
  return {
    availableRelease: release,
    bytesDownloaded: 5242880,
    checkForUpdates,
    dismissReadyUpdate,
    downloadUpdate,
    error: null,
    installUpdate,
    installAttempted: false,
    isCheckoutActive: false,
    isReadyUpdateDismissed: false,
    reopenUpdateSheet,
    status: "downloading",
    ...overrides,
  };
}

describe("AppUpdateSheet stage flows", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "online", isOnline: true });
  });

  it("shows a non-dismissible required download with real progress", async () => {
    mockUseAppUpdate.mockReturnValue(state());
    const screen = await render(<AppUpdateSheet />);
    expect(screen.getByText("Required")).toBeTruthy();
    expect(screen.getByText("Downloading update")).toBeTruthy();
    expect(screen.getByText("5.0 MB of 10.0 MB")).toBeTruthy();
    expect(screen.getByText("50%")).toBeTruthy();
    expect(screen.getByText("This update is required to continue.")).toBeTruthy();
    expect(screen.queryByLabelText("Install update later")).toBeNull();
    const modal = screen.toJSON() as unknown as { props: { onRequestClose: () => void } };
    modal.props.onRequestClose();
    expect(dismissReadyUpdate).not.toHaveBeenCalled();
  });

  it("transitions through verification and a ready install action", async () => {
    mockUseAppUpdate.mockReturnValue(state({ status: "verifying" }));
    const screen = await render(<AppUpdateSheet />);
    expect(screen.getByText("Verifying update")).toBeTruthy();
    expect(screen.getByText("◌  Security checks in progress…")).toBeTruthy();
    mockUseAppUpdate.mockReturnValue(state({ status: "ready" }));
    await screen.rerender(<AppUpdateSheet />);
    expect(screen.getByText("Update downloaded")).toBeTruthy();
    expect(screen.getByText("✓  Verified and ready to install")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Install update"));
    expect(installUpdate).toHaveBeenCalledTimes(1);
  });

  it("keeps the verified APK available when Android installation was cancelled", async () => {
    mockUseAppUpdate.mockReturnValue(state({ status: "ready", installAttempted: true }));
    const screen = await render(<AppUpdateSheet />);
    expect(screen.getByText("Installation incomplete")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Install update"));
    expect(installUpdate).toHaveBeenCalledTimes(1);
  });

  it("offers retry after a required failure and waits when offline", async () => {
    mockUseAppUpdate.mockReturnValue(state({ error: "Android download failed", status: "error" }));
    const screen = await render(<AppUpdateSheet />);
    expect(screen.getByText("Download unsuccessful")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Retry update"));
    expect(checkForUpdates).toHaveBeenCalledWith({ force: true });
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "offline", isOnline: false });
    await screen.rerender(<AppUpdateSheet />);
    expect(screen.getAllByText("Waiting for connection").length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("Retry update")).toBeNull();
  });

  it("shows confirmed connection loss during an active required download", async () => {
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "offline", isOnline: false });
    mockUseAppUpdate.mockReturnValue(state({ status: "downloading" }));
    const screen = await render(<AppUpdateSheet />);
    expect(screen.getAllByText("Waiting for connection").length).toBeGreaterThan(0);
    expect(screen.getByText("50%")).toBeTruthy();
    expect(screen.queryByLabelText("Retry update")).toBeNull();
  });

  it("defers the required screen while checkout is open", async () => {
    mockUseAppUpdate.mockReturnValue(state({ isCheckoutActive: true }));
    const screen = await render(<AppUpdateSheet />);
    expect(screen.queryByText("Downloading update")).toBeNull();
  });

  it("does not label unknown reachability as a confirmed outage", async () => {
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "unknown", isOnline: false });
    mockUseAppUpdate.mockReturnValue(state({ error: "Download failed", status: "error" }));
    const screen = await render(<AppUpdateSheet />);
    expect(screen.getByText("Download unsuccessful")).toBeTruthy();
    expect(screen.queryByText("Waiting for connection")).toBeNull();
  });

  it("offers an optional download with release notes and Maybe later", async () => {
    mockUseAppUpdate.mockReturnValue(state({ availableRelease: { ...release, mandatory: false }, status: "available" }));
    const screen = await render(<AppUpdateSheet />);
    expect(screen.getByText("A new update is available")).toBeTruthy();
    expect(screen.getByText("Reliable checkout")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Download update"));
    expect(downloadUpdate).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByLabelText("Install update later"));
    expect(dismissReadyUpdate).toHaveBeenCalledTimes(1);
  });

  it("lets an optional download continue without a floating banner", async () => {
    mockUseAppUpdate.mockReturnValue(state({ availableRelease: { ...release, mandatory: false }, status: "downloading" }));
    const screen = await render(<AppUpdateSheet />);
    await fireEvent.press(screen.getAllByLabelText("Continue working")[1]!);
    expect(dismissReadyUpdate).toHaveBeenCalled();
    mockUseAppUpdate.mockReturnValue(state({ availableRelease: { ...release, mandatory: false }, isReadyUpdateDismissed: true, status: "downloading" }));
    await screen.rerender(<AppUpdateSheet />);
    expect(screen.queryByText("Update downloading")).toBeNull();
    expect(screen.queryByLabelText("Open app update")).toBeNull();
    expect(screen.queryByText("Downloading update")).toBeNull();
  });

  it("keeps optional verification dismissible and its completed APK installable", async () => {
    mockUseAppUpdate.mockReturnValue(state({ availableRelease: { ...release, mandatory: false }, status: "verifying" }));
    const screen = await render(<AppUpdateSheet />);
    expect(screen.getByText("Verifying update")).toBeTruthy();
    await fireEvent.press(screen.getAllByLabelText("Continue working")[1]!);
    expect(dismissReadyUpdate).toHaveBeenCalled();

    mockUseAppUpdate.mockReturnValue(state({ availableRelease: { ...release, mandatory: false }, status: "ready" }));
    await screen.rerender(<AppUpdateSheet />);
    expect(screen.getByText("Update ready to install")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Install update"));
    expect(installUpdate).toHaveBeenCalledTimes(1);
  });

  it("lets an optional failed download be retried or deferred", async () => {
    mockUseAppUpdate.mockReturnValue(state({ availableRelease: { ...release, mandatory: false }, error: "Download failed", status: "error" }));
    const screen = await render(<AppUpdateSheet />);
    expect(screen.getByText("Download unsuccessful")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Retry update"));
    expect(downloadUpdate).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByLabelText("Install update later"));
    expect(dismissReadyUpdate).toHaveBeenCalledTimes(1);
  });

  it("keeps a confirmed verification failure distinct from connection loss after restart", async () => {
    mockUseNetworkStatus.mockReturnValue({ connectionStatus: "offline", isOnline: false });
    mockUseAppUpdate.mockReturnValue(state({ availableRelease: { ...release, mandatory: false }, bytesDownloaded: 0, error: "The downloaded APK has an incompatible signing identity.", status: "error" }));
    const screen = await render(<AppUpdateSheet />);
    expect(screen.getByText("Verification unsuccessful")).toBeTruthy();
    expect(screen.getByLabelText("Download complete")).toBeTruthy();
    expect(screen.getByLabelText("Verify failed")).toBeTruthy();
    expect(screen.queryByText("Waiting for connection")).toBeNull();
  });
});

import { PropsWithChildren } from "react";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import { getNativeUpdater, NativeUpdateRelease, NativeUpdateSnapshot } from "@vunapos/updater";
import { AppUpdateProvider, useAppUpdate } from "@/features/appUpdates/AppUpdateProvider";
import { AvailableAppUpdate, checkForAppUpdate } from "@/features/appUpdates/appUpdateApi";

jest.mock("@vunapos/updater", () => ({ getNativeUpdater: jest.fn() }));
jest.mock("@/features/appUpdates/appUpdateApi", () => {
  const actual = jest.requireActual("@/features/appUpdates/appUpdateApi");
  return { ...actual, checkForAppUpdate: jest.fn() };
});
jest.mock("@/services/NetworkStatusProvider", () => ({
  useNetworkStatus: () => ({ isOnline: true }),
}));

const release: AvailableAppUpdate = {
  downloadUrl: "https://releases.example.test/files/vms-101.apk",
  fileSize: 1234,
  mandatory: true,
  release: "MOBILE-REL-101",
  releaseNotes: "Required update",
  sha256: "a".repeat(64),
  versionCode: 101,
  versionName: "1.0.1",
};

const nativeRelease = {
  downloadUrl: release.downloadUrl,
  fileSize: release.fileSize,
  mandatory: release.mandatory,
  release: release.release,
  sha256: release.sha256,
  versionCode: release.versionCode,
  versionName: release.versionName,
};

function snapshot(status: NativeUpdateSnapshot["status"], savedRelease: NativeUpdateSnapshot["release"] = nativeRelease): NativeUpdateSnapshot {
  return {
    bytesDownloaded: 0,
    downloadId: savedRelease ? 1 : null,
    error: null,
    fileUri: null,
    lastCheckAt: null,
    release: savedRelease,
    status,
  };
}

function Wrapper({ children }: PropsWithChildren) {
  return <AppUpdateProvider enabled>{children}</AppUpdateProvider>;
}

describe("AppUpdateProvider mandatory update lifecycle", () => {
  let savedSnapshot: NativeUpdateSnapshot;
  const native = {
    clearUpdate: jest.fn(async () => { savedSnapshot = snapshot("idle", null); }),
    enqueueDownload: jest.fn(async (published: NativeUpdateRelease) => {
      savedSnapshot = snapshot("pending", published);
      return savedSnapshot;
    }),
    getInstalledApplication: jest.fn(async () => ({ packageName: "ke.co.navari.vunapos", versionCode: 100, versionName: "1.0.0" })),
    getSnapshot: jest.fn(async () => savedSnapshot),
    offerUpdate: jest.fn(async (published: NativeUpdateRelease) => {
      savedSnapshot = snapshot("available", published);
      return savedSnapshot;
    }),
    installVerifiedUpdate: jest.fn(async () => undefined),
    isInstallPermissionGranted: jest.fn(async () => true),
    openInstallPermissionSettings: jest.fn(async () => undefined),
    setLastCheckAt: jest.fn(async () => undefined),
    verifyDownloadedUpdate: jest.fn(async () => ({ fileUri: "file:///update.apk", packageName: "ke.co.navari.vunapos", versionCode: 101 })),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    savedSnapshot = snapshot("idle", null);
    jest.mocked(getNativeUpdater).mockReturnValue(native);
    jest.mocked(checkForAppUpdate).mockResolvedValue(release);
  });

  it("saves the mandatory policy with the native download and restores it after remount", async () => {
    const first = await renderHook(() => useAppUpdate(), { wrapper: Wrapper });
    await act(async () => { await first.result.current.checkForUpdates({ force: true }); });

    expect(native.enqueueDownload).toHaveBeenCalledWith(expect.objectContaining({
      mandatory: true,
      release: release.release,
    }));
    expect(first.result.current.availableRelease?.mandatory).toBe(true);
    expect(first.result.current.status).toBe("downloading");
    await first.unmount();

    savedSnapshot = snapshot("ready");
    const restored = await renderHook(() => useAppUpdate(), { wrapper: Wrapper });
    await waitFor(() => expect(restored.result.current.status).toBe("ready"));
    expect(restored.result.current.availableRelease?.mandatory).toBe(true);
    restored.result.current.dismissReadyUpdate();
    expect(restored.result.current.isReadyUpdateDismissed).toBe(false);
    await restored.unmount();
  });

  it("keeps mandatory policy after verification fails so retry can replace the download", async () => {
    savedSnapshot = snapshot("successful");
    native.verifyDownloadedUpdate.mockImplementationOnce(async () => {
      savedSnapshot = { ...snapshot("failed"), error: "Checksum mismatch" };
      throw new Error("Call to function 'VunaPosUpdater.verifyDownloadedUpdate' has been rejected. Caused by: Checksum mismatch");
    });
    const screen = await renderHook(() => useAppUpdate(), { wrapper: Wrapper });
    await waitFor(() => expect(screen.result.current.status).toBe("error"));

    expect(screen.result.current.availableRelease?.mandatory).toBe(true);
    expect(screen.result.current.error).toBe("Checksum mismatch");
    expect(native.clearUpdate).not.toHaveBeenCalled();
    await screen.unmount();

    const restored = await renderHook(() => useAppUpdate(), { wrapper: Wrapper });
    await waitFor(() => expect(restored.result.current.status).toBe("error"));
    expect(restored.result.current.availableRelease?.mandatory).toBe(true);
    await act(async () => { await restored.result.current.checkForUpdates({ force: true }); });
    expect(native.enqueueDownload).toHaveBeenCalledTimes(1);
    expect(restored.result.current.status).toBe("downloading");
    await restored.unmount();
  });

  it("keeps a verified required APK installable when the release server is unavailable", async () => {
    savedSnapshot = snapshot("ready");
    jest.mocked(checkForAppUpdate).mockRejectedValueOnce(new Error("Release server unavailable"));
    const screen = await renderHook(() => useAppUpdate(), { wrapper: Wrapper });
    await waitFor(() => expect(screen.result.current.status).toBe("ready"));

    await act(async () => { await screen.result.current.checkForUpdates({ force: true }); });
    expect(screen.result.current.status).toBe("ready");
    expect(screen.result.current.availableRelease?.mandatory).toBe(true);
    expect(screen.result.current.error).toBeNull();
    await screen.unmount();
  });

  it("removes a saved required release only after a successful no-update response", async () => {
    savedSnapshot = snapshot("ready");
    jest.mocked(checkForAppUpdate).mockResolvedValueOnce(null);
    const screen = await renderHook(() => useAppUpdate(), { wrapper: Wrapper });
    await waitFor(() => expect(screen.result.current.status).toBe("ready"));
    await act(async () => { await screen.result.current.checkForUpdates({ force: true }); });
    expect(native.clearUpdate).toHaveBeenCalledTimes(1);
    expect(screen.result.current.availableRelease).toBeNull();
    expect(screen.result.current.status).toBe("idle");
    await screen.unmount();
  });

  it("does not let an older delayed snapshot replace a newly advertised required release", async () => {
    const oldSnapshot = snapshot("ready", { ...nativeRelease, mandatory: false, release: "MOBILE-REL-100" });
    let finishOldRead!: (value: NativeUpdateSnapshot) => void;
    native.getSnapshot.mockImplementationOnce(() => new Promise((resolve) => { finishOldRead = resolve; }));
    const screen = await renderHook(() => useAppUpdate(), { wrapper: Wrapper });
    await waitFor(() => expect(native.getSnapshot).toHaveBeenCalledTimes(1));

    await act(async () => { await screen.result.current.checkForUpdates({ force: true }); });
    expect(screen.result.current.availableRelease?.mandatory).toBe(true);
    await act(async () => { finishOldRead(oldSnapshot); });
    expect(screen.result.current.availableRelease?.mandatory).toBe(true);
    expect(screen.result.current.status).toBe("downloading");
    await screen.unmount();
  });

  it("keeps a required Android download progressing after a failed release check", async () => {
    savedSnapshot = snapshot("running");
    jest.mocked(checkForAppUpdate).mockRejectedValueOnce(new Error("Release server unavailable"));
    const screen = await renderHook(() => useAppUpdate(), { wrapper: Wrapper });
    await waitFor(() => expect(screen.result.current.status).toBe("downloading"));

    await act(async () => { await screen.result.current.checkForUpdates({ force: true }); });
    expect(screen.result.current.status).toBe("downloading");
    expect(screen.result.current.availableRelease?.mandatory).toBe(true);
    await screen.unmount();
  });

  it("does not fall back to an older optional APK when the new required download fails", async () => {
    savedSnapshot = snapshot("ready", { ...nativeRelease, mandatory: false });
    jest.mocked(checkForAppUpdate).mockResolvedValueOnce({ ...release, release: "MOBILE-REL-102", versionCode: 102 });
    native.enqueueDownload.mockRejectedValueOnce(new Error("Android storage unavailable"));
    const screen = await renderHook(() => useAppUpdate(), { wrapper: Wrapper });
    await waitFor(() => expect(screen.result.current.status).toBe("ready"));

    await act(async () => { await screen.result.current.checkForUpdates({ force: true }); });
    expect(screen.result.current.status).toBe("error");
    expect(screen.result.current.availableRelease?.mandatory).toBe(true);
    expect(screen.result.current.error).toBe("Android storage unavailable");
    await screen.unmount();
  });

  it("offers retry if the APK is invalidated before Android opens the installer", async () => {
    savedSnapshot = snapshot("ready");
    native.installVerifiedUpdate.mockImplementationOnce(async () => {
      savedSnapshot = { ...snapshot("failed"), error: "Checksum mismatch" };
      throw new Error("Call to function 'VunaPosUpdater.installVerifiedUpdate' has been rejected. Caused by: Checksum mismatch");
    });
    const screen = await renderHook(() => useAppUpdate(), { wrapper: Wrapper });
    await waitFor(() => expect(screen.result.current.status).toBe("ready"));

    await act(async () => { await screen.result.current.installUpdate(); });
    expect(screen.result.current.status).toBe("error");
    expect(screen.result.current.error).toBe("Checksum mismatch");
    expect(screen.result.current.availableRelease?.mandatory).toBe(true);
    await screen.unmount();
  });

  it("keeps the verified APK available after opening Android's installer", async () => {
    savedSnapshot = snapshot("ready");
    const screen = await renderHook(() => useAppUpdate(), { wrapper: Wrapper });
    await waitFor(() => expect(screen.result.current.status).toBe("ready"));
    await act(async () => { await screen.result.current.installUpdate(); });
    expect(native.installVerifiedUpdate).toHaveBeenCalledTimes(1);
    expect(screen.result.current.installAttempted).toBe(true);
    expect(screen.result.current.status).toBe("ready");
    await screen.unmount();
  });

  it("keeps a verified required APK when Android install permission is missing", async () => {
    savedSnapshot = snapshot("ready");
    native.isInstallPermissionGranted.mockResolvedValueOnce(false);
    const screen = await renderHook(() => useAppUpdate(), { wrapper: Wrapper });
    await waitFor(() => expect(screen.result.current.status).toBe("ready"));
    await act(async () => { await screen.result.current.installUpdate(); });
    expect(native.openInstallPermissionSettings).toHaveBeenCalledTimes(1);
    expect(native.installVerifiedUpdate).not.toHaveBeenCalled();
    expect(screen.result.current.status).toBe("ready");
    expect(screen.result.current.availableRelease?.mandatory).toBe(true);
    await screen.unmount();
  });

  it("offers optional updates before downloading and keeps their download running when dismissed", async () => {
    jest.mocked(checkForAppUpdate).mockResolvedValueOnce({ ...release, mandatory: false });
    const screen = await renderHook(() => useAppUpdate(), { wrapper: Wrapper });
    await act(async () => { await screen.result.current.checkForUpdates({ force: true }); });
    expect(native.offerUpdate).toHaveBeenCalledWith(expect.objectContaining({ mandatory: false }));
    expect(native.enqueueDownload).not.toHaveBeenCalled();
    expect(screen.result.current.status).toBe("available");

    await act(async () => { await screen.result.current.downloadUpdate(); });
    expect(native.enqueueDownload).toHaveBeenCalledTimes(1);
    expect(screen.result.current.status).toBe("downloading");
    await act(async () => { screen.result.current.dismissReadyUpdate(); });
    expect(screen.result.current.isReadyUpdateDismissed).toBe(true);
    await act(async () => { screen.result.current.reopenUpdateSheet(); });
    expect(screen.result.current.isReadyUpdateDismissed).toBe(false);
    await screen.unmount();
  });

  it("restores an optional offer and native download progress after a provider remount", async () => {
    savedSnapshot = { ...snapshot("running", { ...nativeRelease, mandatory: false }), bytesDownloaded: 616 };
    const screen = await renderHook(() => useAppUpdate(), { wrapper: Wrapper });
    await waitFor(() => expect(screen.result.current.status).toBe("downloading"));
    expect(screen.result.current.availableRelease?.mandatory).toBe(false);
    expect(screen.result.current.bytesDownloaded).toBe(616);
    await screen.unmount();

    savedSnapshot = snapshot("available", { ...nativeRelease, mandatory: false });
    const restored = await renderHook(() => useAppUpdate(), { wrapper: Wrapper });
    await waitFor(() => expect(restored.result.current.status).toBe("available"));
    expect(restored.result.current.availableRelease?.mandatory).toBe(false);
    await restored.unmount();
  });

  it("starts only one optional Android download when tapped twice before the first call returns", async () => {
    jest.mocked(checkForAppUpdate).mockResolvedValueOnce({ ...release, mandatory: false });
    let finishDownload!: (value: NativeUpdateSnapshot) => void;
    native.enqueueDownload.mockImplementationOnce(() => new Promise((resolve) => { finishDownload = resolve; }));
    const screen = await renderHook(() => useAppUpdate(), { wrapper: Wrapper });
    await act(async () => { await screen.result.current.checkForUpdates({ force: true }); });

    let first!: Promise<void>;
    let second!: Promise<void>;
    await act(async () => {
      first = screen.result.current.downloadUpdate();
      second = screen.result.current.downloadUpdate();
      expect(native.enqueueDownload).toHaveBeenCalledTimes(1);
      await screen.result.current.checkForUpdates({ force: true });
      expect(checkForAppUpdate).toHaveBeenCalledTimes(1);
      savedSnapshot = snapshot("pending", { ...nativeRelease, mandatory: false });
      finishDownload(savedSnapshot);
      await Promise.all([first, second]);
    });
    await screen.unmount();
  });

  it("opens Android's installer only once when Install is tapped twice", async () => {
    savedSnapshot = snapshot("ready");
    let finishInstall!: () => void;
    native.installVerifiedUpdate.mockImplementationOnce(() => new Promise<undefined>((resolve) => { finishInstall = () => resolve(undefined); }));
    const screen = await renderHook(() => useAppUpdate(), { wrapper: Wrapper });
    await waitFor(() => expect(screen.result.current.status).toBe("ready"));

    await act(async () => {
      const first = screen.result.current.installUpdate();
      const second = screen.result.current.installUpdate();
      await Promise.resolve();
      expect(native.installVerifiedUpdate).toHaveBeenCalledTimes(1);
      await screen.result.current.checkForUpdates({ force: true });
      expect(checkForAppUpdate).not.toHaveBeenCalled();
      finishInstall();
      await Promise.all([first, second]);
    });
    await screen.unmount();
  });
});

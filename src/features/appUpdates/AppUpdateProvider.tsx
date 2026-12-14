import { AppState, AppStateStatus } from "react-native";
import { PropsWithChildren, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { appUpdateConfig } from "@/config/updateConfig";
import { AppUpdateError, AvailableAppUpdate, checkForAppUpdate } from "@/features/appUpdates/appUpdateApi";
import { getNativeUpdater, NativeUpdateSnapshot } from "@vunapos/updater";
import { useNetworkStatus } from "@/services/NetworkStatusProvider";

export type AppUpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "verifying"
  | "ready"
  | "installing"
  | "error";

type AppUpdateContextValue = {
  availableRelease: AvailableAppUpdate | null;
  bytesDownloaded: number;
  checkForUpdates: (options?: { force?: boolean }) => Promise<void>;
  dismissReadyUpdate: () => void;
  downloadUpdate: () => Promise<void>;
  error: string | null;
  installUpdate: () => Promise<void>;
  installAttempted: boolean;
  isCheckoutActive: boolean;
  isReadyUpdateDismissed: boolean;
  reopenUpdateSheet: () => void;
  setCheckoutActive: (active: boolean) => void;
  status: AppUpdateStatus;
};

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const POLL_INTERVAL_MS = 4_000;

const defaultContext: AppUpdateContextValue = {
  availableRelease: null,
  bytesDownloaded: 0,
  checkForUpdates: async () => undefined,
  dismissReadyUpdate: () => undefined,
  downloadUpdate: async () => undefined,
  error: null,
  installUpdate: async () => undefined,
  installAttempted: false,
  isCheckoutActive: false,
  isReadyUpdateDismissed: false,
  reopenUpdateSheet: () => undefined,
  setCheckoutActive: () => undefined,
  status: "idle",
};

const AppUpdateContext = createContext<AppUpdateContextValue>(defaultContext);

function snapshotRelease(snapshot: NativeUpdateSnapshot): AvailableAppUpdate | null {
  const release = snapshot.release;
  if (!release) return null;
  return {
    downloadUrl: release.downloadUrl,
    fileSize: release.fileSize,
    mandatory: release.mandatory,
    release: release.release,
    releaseNotes: "",
    sha256: release.sha256,
    versionCode: release.versionCode,
    versionName: release.versionName,
  };
}

function statusFromSnapshot(snapshot: NativeUpdateSnapshot): AppUpdateStatus {
  switch (snapshot.status) {
    case "available":
      return "available";
    case "pending":
    case "running":
      return "downloading";
    case "successful":
      return "verifying";
    case "ready":
      return "ready";
    case "failed":
      return "error";
    default:
      return "idle";
  }
}

export function AppUpdateProvider({ children, enabled }: PropsWithChildren<{ enabled: boolean }>) {
  const { isOnline } = useNetworkStatus();
  const [availableRelease, setAvailableRelease] = useState<AvailableAppUpdate | null>(null);
  const [bytesDownloaded, setBytesDownloaded] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [isCheckoutActive, setCheckoutActive] = useState(false);
  const [installAttempted, setInstallAttempted] = useState(false);
  const [isReadyUpdateDismissed, setReadyUpdateDismissed] = useState(false);
  const [status, setStatus] = useState<AppUpdateStatus>("idle");
  const requestGeneration = useRef(0);
  const lifecycleGeneration = useRef(0);
  const checkInFlight = useRef(false);
  const downloadInFlight = useRef(false);
  const installInFlight = useRef(false);
  const verifyInFlight = useRef(false);
  const availableReleaseId = useRef<string | null>(null);

  const setTrackedAvailableRelease = useCallback((release: AvailableAppUpdate | null) => {
    const identity = release ? JSON.stringify([release.release, release.mandatory]) : null;
    if (availableReleaseId.current !== identity) {
      availableReleaseId.current = identity;
      setBytesDownloaded(0);
      setInstallAttempted(false);
      setReadyUpdateDismissed(false);
    }
    setAvailableRelease((current) => {
      if (!release || current?.release !== release.release || current.mandatory !== release.mandatory) return release;
      return current;
    });
  }, []);

  const reconcile = useCallback(async () => {
    const native = getNativeUpdater();
    if (!native) return;
    const generation = lifecycleGeneration.current;
    const snapshot = await native.getSnapshot();
    if (generation !== lifecycleGeneration.current) return;
    const restoredRelease = snapshotRelease(snapshot);
    setTrackedAvailableRelease(restoredRelease);
    setBytesDownloaded(snapshot.bytesDownloaded);
    setStatus(statusFromSnapshot(snapshot));
    if (snapshot.status === "failed") setError(snapshot.error ?? "The update download failed.");
    if (snapshot.status !== "successful" || verifyInFlight.current) return;

    verifyInFlight.current = true;
    setStatus("verifying");
    try {
      await native.verifyDownloadedUpdate();
      if (generation !== lifecycleGeneration.current) return;
      setStatus("ready");
      setError(null);
    } catch (verificationError) {
      if (generation !== lifecycleGeneration.current) return;
      // Keep the release policy across restarts. A forced check can replace
      // the bad download, while a verified server no-update can revoke it.
      const failedSnapshot = await native.getSnapshot().catch(() => null);
      if (generation !== lifecycleGeneration.current) return;
      setStatus("error");
      setError(failedSnapshot?.error ?? (verificationError instanceof Error ? verificationError.message : "The downloaded update could not be verified."));
    } finally {
      verifyInFlight.current = false;
    }
  }, [setTrackedAvailableRelease]);

  const checkForUpdates = useCallback(async ({ force = false }: { force?: boolean } = {}) => {
    const native = getNativeUpdater();
    if (!enabled || !appUpdateConfig.enabled || !isOnline || !native || checkInFlight.current || downloadInFlight.current || installInFlight.current || verifyInFlight.current) return;
    checkInFlight.current = true;
    lifecycleGeneration.current += 1;
    const generation = ++requestGeneration.current;
    let advertisedRelease: AvailableAppUpdate | null = null;
    try {
      const snapshot = await native.getSnapshot();
      if (!force && snapshot.lastCheckAt && Date.now() - snapshot.lastCheckAt < CHECK_INTERVAL_MS) {
        await reconcile();
        return;
      }
      setStatus("checking");
      setError(null);
      const installed = await native.getInstalledApplication();
      const release = await checkForAppUpdate({
        applicationId: installed.packageName,
        versionCode: installed.versionCode,
      });
      advertisedRelease = release;
      if (generation !== requestGeneration.current) return;
      await native.setLastCheckAt(Date.now());
      if (!release) {
        // A successful response that no longer advertises a locally saved
        // newer release can mean it was revoked. Do not keep offering it.
        await native.clearUpdate();
        await reconcile();
        return;
      }
      setTrackedAvailableRelease(release);
      const published = {
        downloadUrl: release.downloadUrl,
        fileSize: release.fileSize,
        mandatory: release.mandatory,
        release: release.release,
        sha256: release.sha256,
        versionCode: release.versionCode,
        versionName: release.versionName,
      };
      const current = await (release.mandatory
        ? native.enqueueDownload(published)
        : native.offerUpdate(published));
      setBytesDownloaded(current.bytesDownloaded);
      setStatus(statusFromSnapshot(current));
      await reconcile();
    } catch (updateError) {
      if (generation !== requestGeneration.current) return;
      // A saved download keeps progressing if the release server is briefly
      // unavailable. Only a successful no-update response revokes it.
      const saved = await native.getSnapshot().catch(() => null);
      if (saved && ["available", "pending", "running", "successful", "ready"].includes(saved.status) && (!advertisedRelease ||
        (saved.release?.release === advertisedRelease.release && saved.release.mandatory === advertisedRelease.mandatory))) {
        setTrackedAvailableRelease(advertisedRelease ?? snapshotRelease(saved));
        setBytesDownloaded(saved.bytesDownloaded);
        setStatus(statusFromSnapshot(saved));
        setError(null);
      } else {
        setStatus("error");
        setError(updateError instanceof AppUpdateError || updateError instanceof Error ? updateError.message : "Could not check for updates.");
      }
    } finally {
      checkInFlight.current = false;
    }
  }, [enabled, isOnline, reconcile, setTrackedAvailableRelease]);

  const downloadUpdate = useCallback(async () => {
    const native = getNativeUpdater();
    if (!native || !availableRelease || availableRelease.mandatory || downloadInFlight.current || checkInFlight.current || verifyInFlight.current) return;
    downloadInFlight.current = true;
    lifecycleGeneration.current += 1;
    setStatus("downloading");
    setError(null);
    try {
      const snapshot = await native.enqueueDownload({
        downloadUrl: availableRelease.downloadUrl,
        fileSize: availableRelease.fileSize,
        mandatory: false,
        release: availableRelease.release,
        sha256: availableRelease.sha256,
        versionCode: availableRelease.versionCode,
        versionName: availableRelease.versionName,
      });
      setBytesDownloaded(snapshot.bytesDownloaded);
      setStatus(statusFromSnapshot(snapshot));
      await reconcile();
    } catch (downloadError) {
      setStatus("error");
      setError(downloadError instanceof Error ? downloadError.message : "Could not download the update.");
    } finally {
      downloadInFlight.current = false;
    }
  }, [availableRelease, reconcile]);

  useEffect(() => {
    if (!enabled || !appUpdateConfig.enabled) return;
    const timer = setTimeout(() => void reconcile(), 0);
    return () => clearTimeout(timer);
  }, [enabled, reconcile]);

  useEffect(() => {
    if (!enabled || !appUpdateConfig.enabled || !isOnline) return;
    const timer = setTimeout(() => void checkForUpdates(), 700);
    return () => clearTimeout(timer);
  }, [checkForUpdates, enabled, isOnline]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState: AppStateStatus) => {
      if (nextState !== "active") return;
      void reconcile();
      void checkForUpdates();
    });
    return () => subscription.remove();
  }, [checkForUpdates, reconcile]);

  useEffect(() => {
    if (status !== "downloading" && status !== "verifying") return;
    const interval = setInterval(() => void reconcile(), POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [reconcile, status]);

  const installUpdate = useCallback(async () => {
    const native = getNativeUpdater();
    if (!native || !availableRelease || installInFlight.current || checkInFlight.current || downloadInFlight.current || verifyInFlight.current) return;
    if (isCheckoutActive) {
      setError("Finish the current checkout before installing an update.");
      return;
    }
    installInFlight.current = true;
    lifecycleGeneration.current += 1;
    try {
      setStatus("installing");
      setInstallAttempted(false);
      if (!(await native.isInstallPermissionGranted())) {
        setStatus("ready");
        setError("Allow VunaPOS to install updates in Android settings, then choose Install Update again.");
        await native.openInstallPermissionSettings();
        return;
      }
      await native.installVerifiedUpdate();
      // Android owns the confirmation UI. Returning here does not mean the
      // user installed the update, so retain the verified artifact.
      setStatus("ready");
      setInstallAttempted(true);
    } catch (installError) {
      // A file that changed after the first verification is marked failed by
      // Android; show Retry instead of offering the same broken APK again.
      try {
        await reconcile();
      } catch {
        setStatus("ready");
      }
      const failedSnapshot = await native.getSnapshot().catch(() => null);
      setError(failedSnapshot?.error ?? (installError instanceof Error ? installError.message : "Android could not open the update installer."));
    } finally {
      installInFlight.current = false;
    }
  }, [availableRelease, isCheckoutActive, reconcile]);

  const dismissReadyUpdate = useCallback(() => {
    if (availableRelease && !availableRelease.mandatory) setReadyUpdateDismissed(true);
  }, [availableRelease]);
  const reopenUpdateSheet = useCallback(() => setReadyUpdateDismissed(false), []);

  const value = useMemo(() => ({
    availableRelease,
    bytesDownloaded,
    checkForUpdates,
    dismissReadyUpdate,
    downloadUpdate,
    error,
    installUpdate,
    installAttempted,
    isCheckoutActive,
    isReadyUpdateDismissed,
    reopenUpdateSheet,
    setCheckoutActive,
    status,
  }), [availableRelease, bytesDownloaded, checkForUpdates, dismissReadyUpdate, downloadUpdate, error, installUpdate, installAttempted, isCheckoutActive, isReadyUpdateDismissed, reopenUpdateSheet, status]);

  return <AppUpdateContext.Provider value={value}>{children}</AppUpdateContext.Provider>;
}

export function useAppUpdate() {
  return useContext(AppUpdateContext);
}

/** Marks checkout screens as an installation-unsafe boundary. */
export function useAppUpdateInstallSafety(active: boolean) {
  const { setCheckoutActive } = useAppUpdate();
  useEffect(() => {
    setCheckoutActive(active);
    return () => setCheckoutActive(false);
  }, [active, setCheckoutActive]);
}

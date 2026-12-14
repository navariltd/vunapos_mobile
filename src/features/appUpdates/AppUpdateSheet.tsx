import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { cancelAnimation, Easing, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppUpdateStatus, useAppUpdate } from "@/features/appUpdates/AppUpdateProvider";
import { AvailableAppUpdate } from "@/features/appUpdates/appUpdateApi";
import { useNetworkStatus } from "@/services/NetworkStatusProvider";
import { useAppearance } from "@/theme/AppearanceProvider";
import { AppPalette, spacing } from "@/theme/tokens";

type Stage = { title: string; detail: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; tone: "primary" | "success" | "error" | "warning" };

function stageFor(status: AppUpdateStatus, mandatory: boolean, offline: boolean, error: string | null, installAttempted: boolean): Stage {
  if (offline && (status === "downloading" || (status === "error" && /network|connection|Android download failed/i.test(error ?? "")))) return {
    title: "Waiting for connection", detail: "Reconnect to the internet to continue updating your app.", icon: "wifi-off", tone: "warning",
  };
  switch (status) {
    case "available": return { title: "A new update is available", detail: "Get the latest improvements and fixes.", icon: "download-outline", tone: "primary" };
    case "downloading": return { title: "Downloading update", detail: mandatory ? "Your app is downloading the latest version." : "You can continue working while the update downloads.", icon: "download-outline", tone: "primary" };
    case "verifying": return { title: "Verifying update", detail: "Checking the integrity and authenticity of the downloaded update.", icon: "shield-check-outline", tone: "primary" };
    case "ready": return { title: installAttempted ? "Installation incomplete" : mandatory ? "Update downloaded" : "Update ready to install", detail: installAttempted ? "Your downloaded update is still available. Choose Install update to try again." : "Downloaded and verified successfully.", icon: "check", tone: "success" };
    case "installing": return { title: "Installing update", detail: "Follow the instructions in the Android installer.", icon: "cellphone", tone: "primary" };
    case "error":
      return /verif|checksum|signature|APK|package/i.test(error ?? "")
        ? { title: "Verification unsuccessful", detail: "The downloaded file could not be verified. Please try again.", icon: "alert-outline", tone: "error" }
        : { title: "Download unsuccessful", detail: "We couldn't download the update. Please try again.", icon: "alert-outline", tone: "error" };
    default: return { title: "Checking for updates", detail: "Looking for the latest version.", icon: "refresh", tone: "primary" };
  }
}

function size(bytes: number) { return `${(bytes / 1048576).toFixed(1)} MB`; }

function UpdateStage({ bytes, fileSize, mandatory, offline, palette, error, status, installAttempted }: {
  bytes: number; fileSize: number; mandatory: boolean; offline: boolean; palette: AppPalette; error: string | null; status: AppUpdateStatus; installAttempted: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const stage = stageFor(status, mandatory, offline, error, installAttempted);
  const spinning = !reducedMotion && !offline && (status === "downloading" || status === "verifying" || status === "checking");
  const rotation = useSharedValue(0);
  const percent = fileSize > 0 ? Math.min(100, Math.max(0, Math.round(bytes / fileSize * 100))) : 0;
  const progress = useSharedValue(percent);
  useEffect(() => {
    if (spinning) rotation.set(withRepeat(withTiming(360, { duration: 1800, easing: Easing.linear }), -1, false));
    else { cancelAnimation(rotation); rotation.set(0); }
    return () => cancelAnimation(rotation);
  }, [rotation, spinning]);
  useEffect(() => { progress.set(reducedMotion ? percent : withTiming(percent, { duration: 400 })); }, [percent, progress, reducedMotion]);
  const ringStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${rotation.value}deg` }] }));
  const progressStyle = useAnimatedStyle(() => ({ width: `${progress.value}%` as `${number}%` }));
  const color = stage.tone === "success" ? palette.success : stage.tone === "error" ? palette.error : stage.tone === "warning" ? palette.warning : palette.primary;
  const background = stage.tone === "error" ? palette.errorSurface : stage.tone === "warning" ? palette.warningSurface : palette.surfaceContainer;
  const failedStep = status === "error" ? stage.title === "Verification unsuccessful" ? 1 : 0 : null;
  const activeStep = status === "verifying" ? 1 : status === "ready" || status === "installing" ? 2 : failedStep ?? 0;
  const steps = ["Download", "Verify", "Install"] as const;
  const icons = ["download", "shield-check-outline", "cellphone"] as const;
  return (
    <Animated.View entering={reducedMotion ? undefined : FadeInDown.duration(260)} key={status} style={styles.stage}>
      <View style={[styles.hero, { backgroundColor: background }]}>
        {spinning ? <Animated.View style={[styles.ring, { borderColor: palette.borderSubtle, borderTopColor: color }, ringStyle]} /> : null}
        <MaterialCommunityIcons color={color} name={stage.icon} size={48} />
      </View>
      <Text style={[styles.stageTitle, { color: palette.onSurface }]}>{stage.title}</Text>
      <Text style={[styles.stageDetail, { color: palette.onSurfaceMuted }]}>{stage.detail}</Text>
      {status === "downloading" ? <View style={styles.progressBlock}>
        <View style={styles.progressNumbers}>
          <Text style={[styles.small, { color: palette.onSurfaceMuted }]}>{size(bytes)} of {size(fileSize)}</Text>
          <Text style={[styles.percent, { color: palette.primary }]}>{percent}%</Text>
        </View>
        <View accessibilityLabel={`Download ${percent}% complete`} style={[styles.track, { backgroundColor: palette.surfaceContainerHigh }]}>
          <Animated.View style={[styles.fill, { backgroundColor: palette.primary }, progressStyle]} />
        </View>
        <Text style={[styles.small, styles.center, { color: palette.onSurfaceMuted, marginTop: 8 }]}>Please keep your device connected.</Text>
      </View> : null}
      {status === "verifying" ? <Text style={[styles.note, { color: palette.primary }]}>◌  Security checks in progress…</Text> : null}
      {status === "ready" ? <Text style={[styles.note, { color: palette.success }]}>✓  Verified and ready to install</Text> : null}
      {status === "installing" ? <Text style={[styles.installNote, { backgroundColor: palette.surfaceContainer, color: palette.onSurface }]}>Confirm installation when prompted by Android.</Text> : null}
      {status !== "available" ? <View style={styles.steps}>{steps.map((label, index) => <View key={label} style={styles.step}>
        {index > 0 ? <View style={[styles.connector, { backgroundColor: index <= activeStep ? palette.success : palette.borderSubtle }]} /> : null}
        <View accessibilityLabel={`${label} ${index < activeStep ? "complete" : failedStep === index ? "failed" : index === activeStep ? "in progress" : "pending"}`} style={[styles.stepCircle, { backgroundColor: index < activeStep ? palette.success : failedStep === index ? palette.errorSurface : index === activeStep ? palette.primary : palette.surfaceContainerHigh }]}>
          <MaterialCommunityIcons color={failedStep === index ? palette.error : index <= activeStep ? palette.onPrimary : palette.onSurfaceMuted} name={failedStep === index ? "alert-circle-outline" : index < activeStep ? "check" : icons[index]} size={15} />
        </View>
        <Text style={[styles.stepLabel, { color: index < activeStep ? palette.success : failedStep === index ? palette.error : index === activeStep ? palette.primary : palette.onSurfaceMuted }]}>{label}</Text>
      </View>)}</View> : null}
    </Animated.View>
  );
}

function Action({ label, onPress, palette, disabled }: { label: string; onPress?: () => void; palette: AppPalette; disabled?: boolean }) {
  return <Pressable accessibilityLabel={label} accessibilityRole="button" disabled={disabled || !onPress} onPress={onPress} style={[styles.action, { backgroundColor: onPress && !disabled ? palette.onSurface : palette.surfaceContainerHigh }]}>
    <Text style={[styles.actionText, { color: onPress && !disabled ? palette.surface : palette.onSurfaceMuted }]}>{label}</Text>
  </Pressable>;
}

export function AppUpdateSheet() {
  const { availableRelease, bytesDownloaded, checkForUpdates, dismissReadyUpdate, downloadUpdate, error, installUpdate, installAttempted, isCheckoutActive, isReadyUpdateDismissed, reopenUpdateSheet, status } = useAppUpdate();
  const { connectionStatus, isOnline } = useNetworkStatus();
  const offline = connectionStatus === "offline";
  const { palette } = useAppearance();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  if (!availableRelease) return null;
  const mandatory = availableRelease.mandatory;
  const waitingForConnection = offline && stageFor(status, mandatory, offline, error, installAttempted).title === "Waiting for connection";
  const visible = !isCheckoutActive && status !== "idle" && (mandatory || !isReadyUpdateDismissed);
  const banner = !mandatory && isReadyUpdateDismissed && !isCheckoutActive && status !== "idle";
  const action = status === "available" ? { label: "Download update", onPress: () => void downloadUpdate() }
    : status === "ready" ? { label: "Install update", onPress: () => void installUpdate() }
      : status === "error" && isOnline ? { label: "Retry update", onPress: () => void (mandatory ? checkForUpdates({ force: true }) : downloadUpdate()) }
        : null;
  const busyLabel = waitingForConnection ? "Waiting for connection"
    : status === "checking" ? "Checking for updates…" : status === "downloading" ? "Downloading…"
    : status === "verifying" ? "Verifying…" : status === "installing" ? "Opening Android installer…"
      : status === "error" && !isOnline ? "Retry when connected" : "Preparing update…";
  return <>
    {banner ? <Animated.View entering={reducedMotion ? undefined : FadeInDown.duration(220)} style={[styles.banner, { backgroundColor: palette.surfaceContainer, borderColor: palette.borderSubtle, top: insets.top + 8 }]}>
      <Pressable accessibilityLabel="Open app update" accessibilityRole="button" onPress={reopenUpdateSheet} style={styles.bannerButton}>
        <MaterialCommunityIcons color={palette.primary} name={status === "ready" ? "check-circle-outline" : "download-outline"} size={20} />
        <View style={{ flex: 1 }}><Text style={[styles.bannerTitle, { color: palette.onSurface }]}>{status === "ready" ? "Update ready to install" : status === "downloading" ? "Update downloading" : status === "error" ? "Update needs attention" : "Update available"}</Text>
          <Text style={[styles.small, { color: palette.onSurfaceMuted }]}>Version {availableRelease.versionName}{status === "downloading" ? ` · ${Math.round(bytesDownloaded / availableRelease.fileSize * 100)}%` : ""}</Text></View>
        <MaterialCommunityIcons color={palette.onSurfaceMuted} name="chevron-right" size={20} />
      </Pressable>
    </Animated.View> : null}
    <Modal animationType={mandatory ? "fade" : "slide"} onRequestClose={mandatory ? () => undefined : dismissReadyUpdate} statusBarTranslucent={mandatory} transparent={!mandatory} visible={visible}>
      {mandatory ? <View style={[styles.full, { backgroundColor: palette.surface, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
        <View style={[styles.requiredHeader, { borderBottomColor: palette.borderSubtle }]}>
          <Text style={[styles.eyebrow, { color: palette.onSurfaceMuted }]}>Software update</Text>
          <View style={[styles.badge, { backgroundColor: palette.warningSurface }]}><Text style={[styles.badgeText, { color: palette.warning }]}>Required</Text></View>
          <Text style={[styles.heading, { color: palette.onSurface }]}>A better app awaits.</Text>
          <Text style={[styles.version, { color: palette.onSurfaceMuted }]}>Version {availableRelease.versionName} · {size(availableRelease.fileSize)}</Text>
        </View>
        <ScrollView contentContainerStyle={styles.requiredBody}>
          <UpdateStage bytes={bytesDownloaded} error={error} fileSize={availableRelease.fileSize} installAttempted={installAttempted} mandatory offline={offline} palette={palette} status={status} />
          {error && !waitingForConnection ? <Text style={[styles.errorText, { color: palette.error }]}>{error}</Text> : null}
        </ScrollView>
        <View style={styles.footer}>
          <Action label={action?.label ?? busyLabel} onPress={action?.onPress} palette={palette} />
          <Text style={[styles.footerHint, { color: palette.onSurfaceMuted }]}>This update is required to continue.</Text>
        </View>
      </View> : <View style={[styles.scrim, { backgroundColor: palette.scrim }]}>
        <Pressable accessibilityLabel="Continue working" onPress={dismissReadyUpdate} style={StyleSheet.absoluteFill} />
        <View style={[styles.sheet, { backgroundColor: palette.surface, paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
          <View style={[styles.handle, { backgroundColor: palette.border }]} />
          <View style={styles.sheetHeader}><View><Text style={[styles.eyebrow, { color: palette.onSurfaceMuted }]}>Software update</Text>
            <Text style={[styles.small, { color: palette.onSurfaceMuted }]}>Version {availableRelease.versionName} · {size(availableRelease.fileSize)}</Text></View>
            <Pressable accessibilityLabel="Close update sheet" onPress={dismissReadyUpdate} style={styles.close}><MaterialCommunityIcons color={palette.onSurfaceMuted} name="close" size={22} /></Pressable></View>
          <ScrollView contentContainerStyle={styles.sheetBody}>
            <UpdateStage bytes={bytesDownloaded} error={error} fileSize={availableRelease.fileSize} installAttempted={installAttempted} mandatory={false} offline={offline} palette={palette} status={status} />
            {status === "available" ? <ReleaseNotes palette={palette} release={availableRelease} /> : null}
            {error && !waitingForConnection ? <Text style={[styles.errorText, { color: palette.error }]}>{error}</Text> : null}
            <View style={styles.sheetActions}>
              <Action label={action?.label ?? (status === "downloading" || status === "verifying" ? "Continue working" : busyLabel)} onPress={action?.onPress ?? (status === "downloading" || status === "verifying" ? dismissReadyUpdate : undefined)} palette={palette} />
              {status === "available" || status === "ready" || status === "error" ? <Pressable accessibilityLabel="Install update later" onPress={dismissReadyUpdate} style={styles.secondary}><Text style={[styles.secondaryText, { color: palette.onSurface }]}>Maybe later</Text></Pressable> : null}
            </View>
          </ScrollView>
        </View>
      </View>}
    </Modal>
  </>;
}

function ReleaseNotes({ palette, release }: { palette: AppPalette; release: AvailableAppUpdate }) {
  const notes = release.releaseNotes.split("\n").map(note => note.replace(/^[\s•*-]+/, "").trim()).filter(Boolean).slice(0, 4);
  return <View style={[styles.releaseNotes, { backgroundColor: palette.surfaceContainer }]}>
    <View style={styles.releaseRow}><Text style={[styles.releaseTitle, { color: palette.onSurface }]}>Version {release.versionName}</Text><Text style={[styles.small, { color: palette.onSurfaceMuted }]}>{size(release.fileSize)}</Text></View>
    {notes.length ? <><View style={[styles.divider, { backgroundColor: palette.borderSubtle }]} /><Text style={[styles.releaseTitle, { color: palette.onSurface }]}>What’s new</Text>
      {notes.map((note, index) => <View key={`${note}-${index}`} style={styles.noteRow}><MaterialCommunityIcons color={palette.success} name="check" size={15} /><Text style={[styles.small, { color: palette.onSurfaceMuted, flex: 1 }]}>{note}</Text></View>)}
    </> : null}
  </View>;
}

const styles = StyleSheet.create({
  action: { alignItems: "center", borderRadius: 16, justifyContent: "center", minHeight: 52, width: "100%" },
  actionText: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
  badge: { borderRadius: 99, paddingHorizontal: 10, paddingVertical: 4, position: "absolute", right: spacing.lg, top: spacing.xxl },
  badgeText: { fontFamily: "Inter_600SemiBold", fontSize: 11 },
  banner: { borderRadius: 14, borderWidth: 1, elevation: 8, left: spacing.md, position: "absolute", right: spacing.md, zIndex: 100 },
  bannerButton: { alignItems: "center", flexDirection: "row", gap: spacing.sm, minHeight: 64, paddingHorizontal: spacing.md },
  bannerTitle: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
  center: { textAlign: "center" },
  close: { alignItems: "center", height: 40, justifyContent: "center", width: 40 },
  connector: { height: 2, left: -33, position: "absolute", top: 15, width: 66 },
  divider: { height: 1, marginVertical: spacing.md },
  errorText: { fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 18, marginTop: spacing.md, textAlign: "center" },
  eyebrow: { fontFamily: "Inter_500Medium", fontSize: 13 },
  fill: { borderRadius: 4, height: 6 },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  footerHint: { fontFamily: "Inter_400Regular", fontSize: 11, marginTop: spacing.md, textAlign: "center" },
  full: { flex: 1 },
  handle: { alignSelf: "center", borderRadius: 4, height: 4, marginBottom: spacing.sm, width: 40 },
  heading: { fontFamily: "Inter_600SemiBold", fontSize: 21, marginTop: 9 },
  hero: { alignItems: "center", borderRadius: 60, height: 112, justifyContent: "center", marginTop: spacing.md, width: 112 },
  installNote: { borderRadius: 12, fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 19, marginTop: spacing.lg, padding: spacing.md, width: "100%" },
  note: { fontFamily: "Inter_500Medium", fontSize: 13, marginTop: spacing.lg },
  noteRow: { alignItems: "flex-start", flexDirection: "row", gap: 8, marginTop: 8 },
  percent: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
  progressBlock: { marginTop: spacing.lg, width: "100%" },
  progressNumbers: { flexDirection: "row", justifyContent: "space-between", marginBottom: 9 },
  releaseNotes: { borderRadius: 14, marginTop: spacing.lg, padding: spacing.md, width: "100%" },
  releaseRow: { flexDirection: "row", justifyContent: "space-between" },
  releaseTitle: { fontFamily: "Inter_600SemiBold", fontSize: 12 },
  requiredBody: { alignItems: "center", flexGrow: 1, justifyContent: "center", paddingHorizontal: spacing.lg, paddingVertical: spacing.xl },
  requiredHeader: { borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: spacing.lg, paddingVertical: spacing.xxl },
  ring: { borderRadius: 60, borderWidth: 4, height: 106, position: "absolute", width: 106 },
  scrim: { flex: 1, justifyContent: "flex-end" },
  secondary: { alignItems: "center", justifyContent: "center", minHeight: 46 },
  secondaryText: { fontFamily: "Inter_500Medium", fontSize: 13 },
  sheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, maxHeight: "88%", paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  sheetActions: { marginTop: spacing.xl, width: "100%" },
  sheetBody: { alignItems: "center", paddingBottom: spacing.sm },
  sheetHeader: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  small: { fontFamily: "Inter_400Regular", fontSize: 12, lineHeight: 18 },
  stage: { alignItems: "center", width: "100%" },
  stageDetail: { fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 19, marginTop: 6, maxWidth: 300, textAlign: "center" },
  stageTitle: { fontFamily: "Inter_600SemiBold", fontSize: 20, marginTop: spacing.lg, textAlign: "center" },
  step: { alignItems: "center", flex: 1 },
  stepCircle: { alignItems: "center", borderRadius: 16, height: 32, justifyContent: "center", width: 32, zIndex: 1 },
  stepLabel: { fontFamily: "Inter_500Medium", fontSize: 11, marginTop: 6 },
  steps: { flexDirection: "row", marginTop: spacing.xl, width: "100%" },
  track: { borderRadius: 4, height: 6, overflow: "hidden" },
  version: { fontFamily: "Inter_400Regular", fontSize: 13, marginTop: 4 },
});

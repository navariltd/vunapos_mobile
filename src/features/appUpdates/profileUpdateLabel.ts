import type { AppUpdateStatus } from "./AppUpdateProvider";

export function profileUpdateLabel(status: AppUpdateStatus, version?: string) {
  if (!version) return status === "checking" ? "Checking for updates…" : "Check for updates";
  const labels: Record<AppUpdateStatus, string> = {
    idle: "App update", checking: "Checking for updates", available: "Update available",
    downloading: "Downloading update", verifying: "Verifying update", ready: "Update ready to install",
    installing: "Installing update", error: "Update needs attention",
  };
  return `${labels[status]} · ${version}`;
}

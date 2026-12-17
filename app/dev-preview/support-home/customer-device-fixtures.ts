import { customerDeviceValues, parseCustomerDeviceCounts } from "@/lib/admin/m-support-client";
import { capabilityStatus, parseCapabilities } from "@/lib/admin/support-home-capabilities";

export function previewDeviceCapability(pre: boolean) {
  return capabilityStatus("B311", parseCapabilities({ B311: pre ? "unsupported" : "supported" }, "support"));
}

export function previewDevices(heldCount: number, onlineCount: number | null) {
  return customerDeviceValues(parseCustomerDeviceCounts({
    observedHeldCount: heldCount, observedOnlineCount: onlineCount ?? 0,
    unknownHoldingCount: 0, telemetryUnknownCount: onlineCount === null ? 1 : 0,
    heldCount, onlineCount, fieldStatuses: { heldCount: "READY", onlineCount: onlineCount === null ? "UNKNOWN" : "READY" },
  }));
}

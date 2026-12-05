import type { FleetJob } from "@/lib/management-types";

export function generateTrackingId(jobs: readonly Pick<FleetJob, "id" | "trackingId">[]) {
  const existingIds = new Set<string>();
  for (const job of jobs) {
    existingIds.add(job.id.trim().toUpperCase());
    if (job.trackingId) existingIds.add(job.trackingId.trim().toUpperCase());
  }

  const codeRange = 900_000;
  const acceptedRandomLimit = Math.floor(0x1_0000_0000 / codeRange) * codeRange;
  const randomValue = new Uint32Array(1);

  for (let attempt = 0; attempt < 100; attempt += 1) {
    crypto.getRandomValues(randomValue);
    if (randomValue[0]! >= acceptedRandomLimit) continue;

    const trackingId = `CHX-${100_000 + (randomValue[0]! % codeRange)}`;
    if (!existingIds.has(trackingId)) return trackingId;
  }

  for (let number = 100_000; number < 1_000_000; number += 1) {
    const trackingId = `CHX-${number}`;
    if (!existingIds.has(trackingId)) return trackingId;
  }

  throw new Error("All six-digit tracking numbers are in use.");
}

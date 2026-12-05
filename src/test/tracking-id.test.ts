import { afterEach, describe, expect, it, vi } from "vitest";
import { generateTrackingId } from "@/lib/tracking-id";

afterEach(() => vi.restoreAllMocks());

describe("tracking ID generation", () => {
  it("uses a unique six-digit number and retries collisions", () => {
    let attempts = 0;
    const getRandomValues = vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => {
      if (!(array instanceof Uint32Array)) throw new Error("Expected a 32-bit random value.");
      array[0] = attempts++ === 0 ? 23_456 : 23_457;
      return array;
    });

    const trackingId = generateTrackingId([
      { id: "CHX-123456", trackingId: "CHX-123456" },
    ]);

    expect(trackingId).toBe("CHX-123457");
    expect(trackingId).toMatch(/^CHX-\d{6}$/);
    expect(getRandomValues).toHaveBeenCalledTimes(2);
  });
});

import { describe, expect, it, vi } from "vitest";
import { activateNotificationSound, playNotificationSound } from "@/lib/notification-sound";

describe("notification sound", () => {
  it("plays a short tone after audio is activated by a user gesture", async () => {
    const oscillator = {
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      frequency: { setValueAtTime: vi.fn() },
      type: "sine",
    };
    const gain = {
      connect: vi.fn(),
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
    };
    const context = {
      currentTime: 0,
      destination: {},
      state: "suspended",
      resume: vi.fn(async () => {
        context.state = "running";
      }),
      createOscillator: vi.fn(() => oscillator),
      createGain: vi.fn(() => gain),
    };
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      value: vi.fn(function MockAudioContext() {
        return context;
      }),
    });

    expect(playNotificationSound()).toBe(false);
    expect(await activateNotificationSound()).toBe(true);
    expect(playNotificationSound()).toBe(true);
    expect(oscillator.start).toHaveBeenCalledOnce();
    expect(oscillator.stop).toHaveBeenCalledOnce();
  });
});

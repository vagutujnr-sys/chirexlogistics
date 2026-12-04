import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PublicTrackingPanel } from "@/components/site/PublicTrackingPanel";
import { lookupPublicTracking } from "@/lib/management-accounts";

vi.mock("@/lib/management-accounts", () => ({
  lookupPublicTracking: vi.fn(),
}));

describe("public shipment tracking", () => {
  beforeEach(() => {
    vi.mocked(lookupPublicTracking).mockReset();
  });

  it("shows delivery progress from a tracking number without requiring account login", async () => {
    vi.mocked(lookupPublicTracking).mockResolvedValue({
      trackingId: "CHX-0123456789ABCDEF0123456789ABCDEF",
      cargo: "Building materials",
      origin: "Harare",
      destination: "Bulawayo",
      status: "In transit",
      deliveryDate: "2026-12-10",
    });

    render(<PublicTrackingPanel />);
    fireEvent.change(screen.getByRole("textbox", { name: "Tracking number" }), {
      target: { value: "chx-0123456789abcdef0123456789abcdef" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Track" }));

    expect(await screen.findByText("Building materials")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Delivery progress" })).toBeInTheDocument();
    expect(screen.getAllByText("In transit").length).toBeGreaterThan(0);
    expect(lookupPublicTracking).toHaveBeenCalledWith("CHX-0123456789ABCDEF0123456789ABCDEF");
  });

  it("shows a not-found result for an unrecognized tracking number", async () => {
    vi.mocked(lookupPublicTracking).mockResolvedValue(null);

    render(<PublicTrackingPanel initialTrackingId="CHX-0123456789ABCDEF0123456789ABCDEF" />);

    await waitFor(() => {
      expect(lookupPublicTracking).toHaveBeenCalledWith("CHX-0123456789ABCDEF0123456789ABCDEF");
    });
    expect(await screen.findByText(/No shipment was found/)).toBeInTheDocument();
  });
});

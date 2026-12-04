import { describe, expect, it } from "vitest";
import { getPortalErrorMessage } from "@/lib/management-accounts";
import { emptyManagementData, toManagementUser, type ManagementAccount } from "@/lib/management-types";

describe("management account helpers", () => {
  it("creates a session user without exposing the PIN", () => {
    const account: ManagementAccount = {
      id: "account-1",
      role: "driver",
      name: "Driver",
      email: "driver@example.test",
      pin: "12345",
      driverId: "driver-1",
    };

    const user = toManagementUser(account);

    expect(user).toMatchObject({ accountId: "account-1", role: "driver", driverId: "driver-1" });
    expect(user).not.toHaveProperty("pin");
  });

  it("starts with no seeded fleet records", () => {
    expect(emptyManagementData).toEqual({ trucks: [], drivers: [], jobs: [], invoices: [] });
  });

  it("shows the Edge Function's error and HTTP status", async () => {
    const error = {
      message: "Edge Function returned a non-2xx status code",
      context: new Response(JSON.stringify({ error: "Database schema is missing." }), { status: 500 }),
    };

    await expect(getPortalErrorMessage(error)).resolves.toBe("Database schema is missing. (HTTP 500)");
  });
});

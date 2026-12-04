import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { PublicTrackingResult } from "@/lib/management-types";

export const managementSessionStorageKey = "chirex-management-session-v2";

let supabaseClient: SupabaseClient | null = null;

export function isSupabaseConfigured() {
  return Boolean(import.meta.env["VITE_SUPABASE_URL"]?.trim() && import.meta.env["VITE_SUPABASE_ANON_KEY"]?.trim());
}

export function getSupabaseClient() {
  const url = import.meta.env["VITE_SUPABASE_URL"]?.trim();
  const key = import.meta.env["VITE_SUPABASE_ANON_KEY"]?.trim();
  if (!url || !key) {
    throw new Error("Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to the .env file.");
  }
  if (!supabaseClient) {
    supabaseClient = createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return supabaseClient;
}

export async function getPortalErrorMessage(error: { message: string; context?: unknown }) {
  const response = error.context;
  if (!(response instanceof Response)) {
    return error.message || "The portal request failed.";
  }

  try {
    const body: unknown = await response.clone().json();
    if (body && typeof body === "object" && "error" in body && typeof body["error"] === "string") {
      return `${body["error"]} (HTTP ${response.status})`;
    }
  } catch {
    return `${error.message || "The portal request failed."} (HTTP ${response.status})`;
  }
  return `${error.message || "The portal request failed."} (HTTP ${response.status})`;
}

export async function callPortal<T>(action: string, payload: Record<string, unknown> = {}) {
  const sessionToken = readManagementSession();
  const { data, error } = await getSupabaseClient().functions.invoke("portal", {
    body: { action, payload, sessionToken },
  });
  if (error) {
    throw new Error(await getPortalErrorMessage(error));
  }
  if (!data || typeof data !== "object" || !("result" in data)) {
    throw new Error("The portal returned an invalid response.");
  }
  return data.result as T;
}

export async function lookupPublicTracking(trackingId: string) {
  const { data, error } = await getSupabaseClient().functions.invoke("portal", {
    body: { action: "track", payload: { trackingId } },
  });
  if (error) {
    throw new Error(await getPortalErrorMessage(error));
  }
  if (!data || typeof data !== "object" || !("result" in data)) {
    throw new Error("The tracking service returned an invalid response.");
  }

  const result = data.result;
  if (!result || typeof result !== "object" || !("shipment" in result)) {
    throw new Error("The tracking service returned an invalid response.");
  }
  const shipment: unknown = result.shipment;
  if (shipment === null) return null;
  if (
    !shipment
    || typeof shipment !== "object"
    || !("trackingId" in shipment)
    || !("cargo" in shipment)
    || !("origin" in shipment)
    || !("destination" in shipment)
    || !("status" in shipment)
    || !("deliveryDate" in shipment)
    || typeof shipment.trackingId !== "string"
    || typeof shipment.cargo !== "string"
    || typeof shipment.origin !== "string"
    || typeof shipment.destination !== "string"
    || typeof shipment.status !== "string"
    || !["Booked", "At pickup", "In transit", "Delivered"].includes(shipment.status)
    || typeof shipment.deliveryDate !== "string"
  ) {
    throw new Error("The tracking service returned an invalid shipment.");
  }
  return shipment as PublicTrackingResult;
}

export function saveManagementSession(sessionToken: string) {
  window.sessionStorage.setItem(managementSessionStorageKey, sessionToken);
}

export function readManagementSession() {
  return window.sessionStorage.getItem(managementSessionStorageKey);
}

export function clearManagementSession() {
  window.sessionStorage.removeItem(managementSessionStorageKey);
}

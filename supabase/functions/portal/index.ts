import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

type Role = "owner" | "driver" | "client";
type JobStatus = "Booked" | "At pickup" | "In transit" | "Delivered";
type Account = {
  id: string;
  role: Role;
  name: string;
  email: string;
  phone: string | null;
  driverId: string | null;
  clientEmail: string | null;
};
type ManagementData = {
  trucks: Array<Record<string, unknown>>;
  drivers: Array<Record<string, unknown>>;
  jobs: Array<Record<string, unknown>>;
  invoices: Array<Record<string, unknown>>;
};
type PublicTrackingResult = {
  trackingId: string;
  status: JobStatus;
};
type RequestBody = {
  action?: string;
  payload?: Record<string, unknown>;
  sessionToken?: string | null;
};
type SessionClaims = { sub: string; exp: number };

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const emptyData: ManagementData = { trucks: [], drivers: [], jobs: [], invoices: [] };
const encoder = new TextEncoder();
const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const authSecret = Deno.env.get("APP_AUTH_SECRET");
const pinEncryptionSecret = Deno.env.get("APP_PIN_ENCRYPTION_KEY");

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function getClientIp(request: Request) {
  const forwardedFor = request.headers.get("cf-connecting-ip")
    ?? request.headers.get("x-real-ip")
    ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    ?? "0.0.0.0";
  return /^[0-9a-fA-F:.]+$/.test(forwardedFor) ? forwardedFor : "0.0.0.0";
}

function asJobStatus(value: string): JobStatus | null {
  switch (value) {
    case "Booked":
    case "At pickup":
    case "In transit":
    case "Delivered":
      return value;
    default:
      return null;
  }
}

function asAccount(value: Record<string, unknown>): Account {
  return {
    id: String(value["id"]),
    role: value["role"] as Role,
    name: String(value["name"]),
    email: String(value["email"] ?? ""),
    phone: typeof value["phone"] === "string" ? value["phone"] : null,
    driverId: typeof value["driverId"] === "string" ? value["driverId"] : null,
    clientEmail: typeof value["clientEmail"] === "string" ? value["clientEmail"] : null,
  };
}

function publicAccount(account: Account, pin?: string) {
  return { ...account, ...(pin ? { pin } : {}) };
}

function getAdminClient(): SupabaseClient {
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Supabase Edge Function secrets are missing. Configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function encodeBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function decodeBase64Url(value: string) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function getSigningKey() {
  if (!authSecret || authSecret.length < 32) {
    throw new Error("Configure APP_AUTH_SECRET with a random value of at least 32 characters.");
  }
  return crypto.subtle.importKey("raw", encoder.encode(authSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function getPinEncryptionKey() {
  if (!pinEncryptionSecret) {
    throw new Error("Configure APP_PIN_ENCRYPTION_KEY as a Supabase Edge Function secret.");
  }
  let keyBytes: Uint8Array;
  try {
    const binary = atob(pinEncryptionSecret);
    keyBytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    throw new Error("APP_PIN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  }
  if (keyBytes.length !== 32) {
    throw new Error("APP_PIN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  }
  return crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function encryptPin(pin: string, accountId: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(accountId) },
    await getPinEncryptionKey(),
    encoder.encode(pin),
  );
  return `${encodeBase64Url(iv)}.${encodeBase64Url(new Uint8Array(encrypted))}`;
}

async function decryptPin(encryptedPin: string | null, accountId: string) {
  if (!encryptedPin) return undefined;
  const [encodedIv, encodedCiphertext, extra] = encryptedPin.split(".");
  if (!encodedIv || !encodedCiphertext || extra) {
    throw new Error("An account PIN has an invalid encrypted format.");
  }
  try {
    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: decodeBase64Url(encodedIv), additionalData: encoder.encode(accountId) },
      await getPinEncryptionKey(),
      decodeBase64Url(encodedCiphertext),
    );
    const pin = new TextDecoder().decode(decrypted);
    if (!/^\d{5}$/.test(pin)) throw new Error("Invalid PIN value.");
    return pin;
  } catch {
    throw new Error("An account PIN could not be decrypted. Verify APP_PIN_ENCRYPTION_KEY.");
  }
}

async function createSession(account: Account) {
  const claims: SessionClaims = { sub: account.id, exp: Math.floor(Date.now() / 1000) + 60 * 60 * 8 };
  const content = encodeBase64Url(encoder.encode(JSON.stringify(claims)));
  const signature = await crypto.subtle.sign("HMAC", await getSigningKey(), encoder.encode(content));
  return `${content}.${encodeBase64Url(new Uint8Array(signature))}`;
}

async function getSessionAccount(client: SupabaseClient, token: string | null | undefined) {
  if (!token || !authSecret) return null;
  const [content, signature, extra] = token.split(".");
  if (!content || !signature || extra) return null;
  let validSignature: boolean;
  try {
    validSignature = await crypto.subtle.verify("HMAC", await getSigningKey(), decodeBase64Url(signature), encoder.encode(content));
  } catch {
    return null;
  }
  if (!validSignature) return null;

  let claims: SessionClaims;
  try {
    claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(content))) as SessionClaims;
  } catch {
    return null;
  }
  if (!claims.sub || claims.exp <= Math.floor(Date.now() / 1000)) return null;

  const { data, error } = await client
    .from("portal_accounts")
    .select("id, role, name, email, phone, driver_id, client_email")
    .eq("id", claims.sub)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return asAccount({
    id: data.id,
    role: data.role,
    name: data.name,
    email: data.email,
    phone: data.phone,
    driverId: data.driver_id,
    clientEmail: data.client_email,
  });
}

function newPin() {
  const bytes = new Uint32Array(1);
  const range = Math.floor(0x100000000 / 100000) * 100000;
  do {
    crypto.getRandomValues(bytes);
  } while (bytes[0]! >= range);
  return String(bytes[0]! % 100000).padStart(5, "0");
}

async function createAccountWithPin(client: SupabaseClient, account: Record<string, unknown>) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const pin = newPin();
    const pinEncrypted = await encryptPin(pin, String(account["id"]));
    const { data, error } = await client.rpc("create_management_account", {
      p_account: { ...account, pinEncrypted },
      p_pin: pin,
    });
    if (!error) return { account: publicAccount(asAccount(data as Record<string, unknown>), pin) };
    if (!error.message.includes("PIN already assigned")) throw error;
  }
  throw new Error("Could not allocate a unique PIN. Please try again.");
}

async function readManagementData(client: SupabaseClient) {
  const { data, error } = await client.from("management_state").select("data").eq("id", 1).single();
  if (error) throw error;
  return data.data as ManagementData;
}

function filterDataForAccount(data: ManagementData, account: Account): ManagementData {
  if (account.role === "owner") return data;
  if (account.role === "driver") {
    const jobs = data.jobs.filter((job) => job["driverId"] === account.driverId && job["status"] !== "Delivered");
    const truckIds = new Set(jobs.map((job) => job["truckId"]));
    return {
      trucks: data.trucks.filter((truck) => truck["driverId"] === account.driverId || truckIds.has(truck["id"])),
      drivers: data.drivers.filter((driver) => driver["id"] === account.driverId),
      jobs,
      invoices: [],
    };
  }

  const clientEmail = account.clientEmail ?? account.email;
  return {
    trucks: [],
    drivers: [],
    jobs: data.jobs.filter((job) => String(job["clientEmail"]).toLowerCase() === clientEmail.toLowerCase()),
    invoices: data.invoices.filter((invoice) => String(invoice["clientEmail"]).toLowerCase() === clientEmail.toLowerCase()),
  };
}

function validManagementData(value: unknown): value is ManagementData {
  if (!value || typeof value !== "object") return false;
  const data = value as Record<string, unknown>;
  return Array.isArray(data["trucks"])
    && Array.isArray(data["drivers"])
    && Array.isArray(data["jobs"])
    && Array.isArray(data["invoices"]);
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  try {
    const client = getAdminClient();
    const body = await request.json() as RequestBody;
    const action = body.action;
    const payload = body.payload && typeof body.payload === "object" && !Array.isArray(body.payload)
      ? body.payload
      : {};

    if (action === "setup_status") {
      const { count, error } = await client.from("portal_accounts").select("id", { count: "exact", head: true }).eq("role", "owner");
      if (error) throw error;
      return jsonResponse({ result: { hasAdmin: (count ?? 0) > 0 } });
    }

    if (action === "track") {
      const { data: allowed, error: rateLimitError } = await client.rpc("allow_public_tracking_attempt", {
        p_client_ip: getClientIp(request),
      });
      if (rateLimitError) throw rateLimitError;
      if (!allowed) return jsonResponse({ error: "Too many tracking searches. Please try again in 15 minutes." }, 429);

      const trackingId = typeof payload["trackingId"] === "string" ? payload["trackingId"].trim().toUpperCase() : "";
      if (!/^CHX-(?:\d{6}|[0-9A-F]{32})$/.test(trackingId)) {
        return jsonResponse({ result: { shipment: null } });
      }

      const data = await readManagementData(client);
      const job = data.jobs.find((item) => item["trackingId"] === trackingId);
      if (!job) return jsonResponse({ result: { shipment: null } });
      const status = asJobStatus(String(job["status"] ?? ""));
      if (!status) throw new Error("Shipment tracking data has an invalid status.");

      const shipment: PublicTrackingResult = {
        trackingId,
        status,
      };
      return jsonResponse({ result: { shipment } });
    }

    if (action === "login") {
      await getSigningKey();
      const pin = typeof payload["pin"] === "string" ? payload["pin"] : "";
      if (!/^\d{5}$/.test(pin)) return jsonResponse({ error: "Enter your five-digit PIN." }, 400);
      const clientIp = getClientIp(request);
      const { data, error } = await client.rpc("verify_management_pin", { p_pin: pin, p_client_ip: clientIp });
      if (error) throw error;
      if (!data) return jsonResponse({ error: "PIN not recognized or too many attempts. Try again later." }, 401);
      const account = asAccount(data as Record<string, unknown>);
      return jsonResponse({ result: { account: publicAccount(account), sessionToken: await createSession(account) } });
    }

    const account = await getSessionAccount(client, body.sessionToken);
    if (!account) return jsonResponse({ error: "Your session is invalid or has expired. Sign in again." }, 401);

    if (action === "session") return jsonResponse({ result: publicAccount(account) });
    if (action === "load_data") {
      return jsonResponse({ result: filterDataForAccount(await readManagementData(client), account) });
    }
    if (action === "list_notifications") {
      const { data, error } = await client
        .from("portal_notifications")
        .select("id, event_type, title, body, entity_id, created_at, read_at")
        .eq("account_id", account.id)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      const notifications = (data ?? []).map((item) => ({
        id: item.id,
        eventType: item.event_type,
        title: item.title,
        body: item.body,
        entityId: item.entity_id,
        createdAt: item.created_at,
        readAt: item.read_at,
      }));
      return jsonResponse({ result: notifications });
    }
    if (action === "mark_notification_read") {
      const notificationId = typeof payload["id"] === "string" ? payload["id"].trim() : "";
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(notificationId)) {
        return jsonResponse({ error: "Select a valid notification." }, 400);
      }
      const { data, error } = await client
        .from("portal_notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("id", notificationId)
        .eq("account_id", account.id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) return jsonResponse({ error: "The notification could not be found." }, 404);
      return jsonResponse({ result: true });
    }
    if (action === "mark_all_notifications_read") {
      const { error } = await client
        .from("portal_notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("account_id", account.id)
        .is("read_at", null);
      if (error) throw error;
      return jsonResponse({ result: true });
    }
    if (action === "list_accounts") {
      if (account.role !== "owner") return jsonResponse({ error: "Administrator access is required." }, 403);
      const { data, error } = await client
        .from("portal_accounts")
        .select("id, role, name, email, phone, driver_id, client_email, pin_encrypted")
        .order("created_at", { ascending: true });
      if (error) throw error;
      const accounts = await Promise.all((data ?? []).map(async (item) => {
        const account = asAccount({
          id: item.id,
          role: item.role,
          name: item.name,
          email: item.email,
          phone: item.phone,
          driverId: item.driver_id,
          clientEmail: item.client_email,
        });
        return publicAccount(account, await decryptPin(item.pin_encrypted, account.id));
      }));
      return jsonResponse({ result: accounts });
    }
    if (action === "create_account") {
      if (account.role !== "owner") return jsonResponse({ error: "Administrator access is required." }, 403);
      await getSigningKey();
      const name = typeof payload["name"] === "string" ? payload["name"].trim() : "";
      const email = typeof payload["email"] === "string" ? payload["email"].trim().toLowerCase() : "";
      const phone = typeof payload["phone"] === "string" ? payload["phone"].trim() : "";
      const role = payload["role"];
      if (!name || (role !== "owner" && role !== "driver" && role !== "client") || (role !== "owner" && !email)) {
        return jsonResponse({ error: "Enter a name, valid role, and contact email." }, 400);
      }
      const id = crypto.randomUUID();
      const driverId = role === "driver" ? `driver-${crypto.randomUUID()}` : null;
      const newAccount = await createAccountWithPin(client, {
        id,
        role,
        name,
        email,
        phone,
        driverId,
        clientEmail: role === "client" ? email : null,
      });
      return jsonResponse({ result: newAccount });
    }
    if (action === "reset_pin") {
      if (account.role !== "owner") return jsonResponse({ error: "Administrator access is required." }, 403);
      const accountId = typeof payload["id"] === "string" ? payload["id"].trim() : "";
      if (!accountId) return jsonResponse({ error: "Select an account to reset." }, 400);
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const pin = newPin();
        const pinEncrypted = await encryptPin(pin, accountId);
        const { data, error } = await client.rpc("reset_management_pin", {
          p_account_id: accountId,
          p_pin: pin,
          p_pin_encrypted: pinEncrypted,
        });
        if (!error) {
          if (!data) return jsonResponse({ error: "The account could not be found." }, 404);
          return jsonResponse({ result: { account: publicAccount(asAccount(data as Record<string, unknown>), pin) } });
        }
        if (!error.message.includes("PIN already assigned")) throw error;
      }
      throw new Error("Could not allocate a unique PIN. Please try again.");
    }
    if (action === "delete_account") {
      if (account.role !== "owner") return jsonResponse({ error: "Administrator access is required." }, 403);
      const accountId = typeof payload["id"] === "string" ? payload["id"].trim() : "";
      if (!accountId) return jsonResponse({ error: "Select an account to delete." }, 400);
      if (accountId === account.id) return jsonResponse({ error: "You cannot delete the account you are currently using." }, 409);
      const { data: deleted, error } = await client.rpc("delete_management_account", {
        p_account_id: accountId,
        p_current_account_id: account.id,
      });
      if (error) {
        if (error.message.includes("Cannot delete")) return jsonResponse({ error: error.message }, 409);
        throw error;
      }
      if (!deleted) return jsonResponse({ error: "The account could not be found." }, 404);
      return jsonResponse({ result: true });
    }
    if (action === "save_data") {
      if (account.role !== "owner") return jsonResponse({ error: "Administrator access is required." }, 403);
      if (!validManagementData(payload["data"])) return jsonResponse({ error: "The submitted fleet data is invalid." }, 400);
      const { error } = await client.rpc("save_management_data", { p_data: payload["data"] });
      if (error) throw error;
      return jsonResponse({ result: true });
    }
    if (action === "check_in") {
      if (account.role !== "driver" || !account.driverId) return jsonResponse({ error: "Driver access is required." }, 403);
      const latitude = payload["latitude"];
      const longitude = payload["longitude"];
      if (typeof latitude !== "number" || typeof longitude !== "number" || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
        return jsonResponse({ error: "The location coordinates are invalid." }, 400);
      }
      const { data: updated, error: checkInError } = await client.rpc("record_driver_checkin", {
        p_driver_id: account.driverId,
        p_latitude: latitude,
        p_longitude: longitude,
        p_checkin_time: new Date().toLocaleString(),
      });
      if (checkInError) throw checkInError;
      if (!updated) return jsonResponse({ error: "No truck is currently assigned to this driver." }, 409);
      const nextData = await readManagementData(client);
      return jsonResponse({ result: filterDataForAccount(nextData, account) });
    }

    return jsonResponse({ error: "Unknown portal action." }, 400);
  } catch (error) {
    console.error("Portal request failed", error);
    const message = error instanceof Error ? error.message : "The portal request could not be completed.";
    return jsonResponse({ error: message }, 500);
  }
});

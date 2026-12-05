import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

type Role = "owner" | "driver" | "client";
type Permission = "fleet" | "projects" | "invoices" | "accounts" | "support";
type JobStatus = "Booked" | "At pickup" | "In transit" | "Delivered";
type Account = {
  id: string;
  role: Role;
  name: string;
  email: string;
  phone: string | null;
  driverId: string | null;
  clientEmail: string | null;
  isSuperAdmin: boolean;
  permissions: Permission[];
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
const managementPermissions: Permission[] = ["fleet", "projects", "invoices", "accounts", "support"];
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

function parsePermissions(value: unknown): Permission[] {
  if (!Array.isArray(value)) return [];
  return value.filter((permission): permission is Permission => (
    typeof permission === "string" && managementPermissions.includes(permission as Permission)
  ));
}

function isPermissionArray(value: unknown): value is Permission[] {
  return Array.isArray(value)
    && value.length === new Set(value).size
    && value.every((permission) => (
      typeof permission === "string" && managementPermissions.includes(permission as Permission)
    ));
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
    isSuperAdmin: value["isSuperAdmin"] === true,
    permissions: parsePermissions(value["permissions"]),
  };
}

function hasPermission(account: Account, permission: Permission) {
  return account.isSuperAdmin || account.permissions.includes(permission);
}

function canManageTargetAccount(actor: Account, target: Account) {
  return actor.isSuperAdmin
    || (!target.isSuperAdmin && target.permissions.every((permission) => actor.permissions.includes(permission)));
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
    .select("id, role, name, email, phone, driver_id, client_email, is_super_admin, permissions")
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
    isSuperAdmin: data.is_super_admin,
    permissions: data.permissions,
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

async function createAccountWithPin(client: SupabaseClient, account: Record<string, unknown>, actorAccountId: string) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const pin = newPin();
    const pinEncrypted = await encryptPin(pin, String(account["id"]));
    const { data, error } = await client.rpc("create_management_account", {
      p_account: { ...account, pinEncrypted },
      p_pin: pin,
      p_actor_account_id: actorAccountId,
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
  if (account.role === "owner") {
    const canManageFleet = hasPermission(account, "fleet");
    const canManageProjects = hasPermission(account, "projects");
    const canManageInvoices = hasPermission(account, "invoices");
    const canManageAccounts = hasPermission(account, "accounts");
    return {
      trucks: canManageFleet || canManageProjects ? data.trucks : [],
      drivers: canManageFleet || canManageProjects || canManageAccounts ? data.drivers : [],
      jobs: canManageProjects || canManageInvoices ? data.jobs : [],
      invoices: canManageInvoices ? data.invoices : [],
    };
  }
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

  function mergeProjectTruckAssignments(
    currentTrucks: ManagementData["trucks"],
    submittedTrucks: ManagementData["trucks"],
  ) {
    const submittedById = new Map(
      submittedTrucks
        .filter((truck) => typeof truck["id"] === "string")
        .map((truck) => [truck["id"] as string, truck]),
    );
    return currentTrucks.map((truck) => {
      const submitted = submittedById.get(String(truck["id"]));
      if (!submitted) return truck;
      return {
        ...truck,
        status: submitted["status"],
        driverId: submitted["driverId"],
      };
    });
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
      if (account.role !== "owner" || !hasPermission(account, "accounts")) {
        return jsonResponse({ error: "Account management permission is required." }, 403);
      }
      const { data, error } = await client
        .from("portal_accounts")
        .select("id, role, name, email, phone, driver_id, client_email, is_super_admin, permissions, pin_encrypted")
        .order("created_at", { ascending: true });
      if (error) throw error;
      const accounts = await Promise.all((data ?? []).map(async (item) => {
        const targetAccount = asAccount({
          id: item.id,
          role: item.role,
          name: item.name,
          email: item.email,
          phone: item.phone,
          driverId: item.driver_id,
          clientEmail: item.client_email,
          isSuperAdmin: item.is_super_admin,
          permissions: item.permissions,
        });
        const pin = canManageTargetAccount(account, targetAccount)
          ? await decryptPin(item.pin_encrypted, targetAccount.id)
          : undefined;
        return publicAccount(targetAccount, pin);
      }));
      return jsonResponse({ result: accounts });
    }
    if (action === "list_audit_log") {
      if (account.role !== "owner" || !hasPermission(account, "accounts")) {
        return jsonResponse({ error: "Account management permission is required." }, 403);
      }
      const { data, error } = await client
        .from("management_audit_log")
        .select("id, actor_name, action, entity_type, entity_id, details, created_at")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return jsonResponse({
        result: (data ?? []).map((item) => ({
          id: item.id,
          actorName: item.actor_name,
          action: item.action,
          entityType: item.entity_type,
          entityId: item.entity_id,
          details: item.details,
          createdAt: item.created_at,
        })),
      });
    }
    if (action === "create_account") {
      if (account.role !== "owner" || !hasPermission(account, "accounts")) {
        return jsonResponse({ error: "Account management permission is required." }, 403);
      }
      await getSigningKey();
      const name = typeof payload["name"] === "string" ? payload["name"].trim() : "";
      const email = typeof payload["email"] === "string" ? payload["email"].trim().toLowerCase() : "";
      const phone = typeof payload["phone"] === "string" ? payload["phone"].trim() : "";
      const role = payload["role"];
      const permissions = payload["permissions"];
      if (!name || (role !== "owner" && role !== "driver" && role !== "client") || (role !== "owner" && !email)) {
        return jsonResponse({ error: "Enter a name, valid role, and contact email." }, 400);
      }
      if (role === "owner" && (!isPermissionArray(permissions) || permissions.length === 0)) {
        return jsonResponse({ error: "Choose at least one valid administrator permission." }, 400);
      }
      if (role === "owner" && !account.isSuperAdmin
        && (permissions as Permission[]).some((permission) => !account.permissions.includes(permission))) {
        return jsonResponse({ error: "You cannot grant administrator permissions you do not have." }, 403);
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
        isSuperAdmin: false,
        permissions: role === "owner" ? permissions : [],
      }, account.id);
      return jsonResponse({ result: newAccount });
    }
    if (action === "update_admin_permissions") {
      if (account.role !== "owner" || !hasPermission(account, "accounts")) {
        return jsonResponse({ error: "Account management permission is required." }, 403);
      }
      const accountId = typeof payload["id"] === "string" ? payload["id"].trim() : "";
      const permissions = payload["permissions"];
      if (!accountId || accountId === account.id) {
        return jsonResponse({ error: "Select a different administrator account to update." }, 400);
      }
      if (!isPermissionArray(permissions) || permissions.length === 0) {
        return jsonResponse({ error: "Choose at least one valid administrator permission." }, 400);
      }
      const { data: target, error: targetError } = await client
        .from("portal_accounts")
        .select("id, role, is_super_admin, permissions")
        .eq("id", accountId)
        .maybeSingle();
      if (targetError) throw targetError;
      if (!target || target.role !== "owner") {
        return jsonResponse({ error: "The administrator account could not be found." }, 404);
      }
      if (target.is_super_admin) {
        return jsonResponse({ error: "The super administrator's access cannot be changed." }, 409);
      }
      const currentPermissions = parsePermissions(target.permissions);
      if (!account.isSuperAdmin) {
        if (currentPermissions.some((permission) => !account.permissions.includes(permission))) {
          return jsonResponse({ error: "You cannot manage an administrator with permissions outside your access." }, 403);
        }
        const changedPermissions = managementPermissions.filter((permission) => (
          currentPermissions.includes(permission) !== permissions.includes(permission)
        ));
        if (changedPermissions.some((permission) => !account.permissions.includes(permission))
          || permissions.some((permission) => !account.permissions.includes(permission))) {
          return jsonResponse({ error: "You can only change permissions within your own access." }, 403);
        }
      }
      const { data: updated, error } = await client.rpc("update_management_account_permissions", {
        p_account_id: accountId,
        p_permissions: permissions,
        p_actor_account_id: account.id,
      });
      if (error) throw error;
      if (!updated) return jsonResponse({ error: "The administrator account could not be found." }, 404);
      return jsonResponse({ result: { account: publicAccount(asAccount(updated as Record<string, unknown>)) } });
    }
    if (action === "reset_pin") {
      if (account.role !== "owner" || !hasPermission(account, "accounts")) {
        return jsonResponse({ error: "Account management permission is required." }, 403);
      }
      const accountId = typeof payload["id"] === "string" ? payload["id"].trim() : "";
      if (!accountId) return jsonResponse({ error: "Select an account to reset." }, 400);
      const { data: target, error: targetError } = await client
        .from("portal_accounts")
        .select("id, role, is_super_admin, permissions")
        .eq("id", accountId)
        .maybeSingle();
      if (targetError) throw targetError;
      if (!target) return jsonResponse({ error: "The account could not be found." }, 404);
      if (target.is_super_admin && !account.isSuperAdmin) {
        return jsonResponse({ error: "Only the super administrator can reset this PIN." }, 403);
      }
      if (target.role === "owner" && !account.isSuperAdmin
        && parsePermissions(target.permissions).some((permission) => !account.permissions.includes(permission))) {
        return jsonResponse({ error: "You cannot manage an administrator with permissions outside your access." }, 403);
      }
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const pin = newPin();
        const pinEncrypted = await encryptPin(pin, accountId);
        const { data, error } = await client.rpc("reset_management_pin", {
          p_account_id: accountId,
          p_pin: pin,
          p_pin_encrypted: pinEncrypted,
          p_actor_account_id: account.id,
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
      if (account.role !== "owner" || !hasPermission(account, "accounts")) {
        return jsonResponse({ error: "Account management permission is required." }, 403);
      }
      const accountId = typeof payload["id"] === "string" ? payload["id"].trim() : "";
      if (!accountId) return jsonResponse({ error: "Select an account to delete." }, 400);
      if (accountId === account.id) return jsonResponse({ error: "You cannot delete the account you are currently using." }, 409);
      const { data: target, error: targetError } = await client
        .from("portal_accounts")
        .select("id, role, is_super_admin, permissions")
        .eq("id", accountId)
        .maybeSingle();
      if (targetError) throw targetError;
      if (!target) return jsonResponse({ error: "The account could not be found." }, 404);
      if (target.is_super_admin) {
        return jsonResponse({ error: "The super administrator account cannot be deleted." }, 403);
      }
      if (target.role === "owner" && !account.isSuperAdmin
        && parsePermissions(target.permissions).some((permission) => !account.permissions.includes(permission))) {
        return jsonResponse({ error: "You cannot manage an administrator with permissions outside your access." }, 403);
      }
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
      const canManageFleet = hasPermission(account, "fleet");
      const canManageProjects = hasPermission(account, "projects");
      const canManageInvoices = hasPermission(account, "invoices");
      if (!canManageFleet && !canManageProjects && !canManageInvoices) {
        return jsonResponse({ error: "You do not have permission to change fleet, project, or invoice data." }, 403);
      }
      if (!validManagementData(payload["data"])) return jsonResponse({ error: "The submitted fleet data is invalid." }, 400);
      const submittedData = payload["data"];
      const currentData = await readManagementData(client);
      const nextData = account.isSuperAdmin
        ? submittedData
        : {
            trucks: canManageFleet
              ? submittedData.trucks
              : canManageProjects
                ? mergeProjectTruckAssignments(currentData.trucks, submittedData.trucks)
                : currentData.trucks,
            drivers: currentData.drivers,
            jobs: canManageProjects ? submittedData.jobs : currentData.jobs,
            invoices: canManageInvoices ? submittedData.invoices : currentData.invoices,
          };
      const { error } = await client.rpc("save_management_data", {
        p_data: nextData,
        p_actor_account_id: account.id,
      });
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

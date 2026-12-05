export type ManagementRole = "owner" | "driver" | "client";
export type ManagementPermission = "fleet" | "projects" | "invoices" | "accounts" | "support";
export type TruckStatus = "Available" | "On job" | "Maintenance";
export type JobStatus = "Booked" | "At pickup" | "In transit" | "Delivered";
export type InvoiceStatus = "Draft" | "Sent" | "Paid";

export const managementPermissionOptions: Array<{ id: ManagementPermission; label: string; description: string }> = [
  { id: "fleet", label: "Fleet & map", description: "Manage trucks and view driver locations" },
  { id: "projects", label: "Projects", description: "Create, assign, update, and remove projects" },
  { id: "invoices", label: "Invoices", description: "Create, update, and remove invoices" },
  { id: "accounts", label: "Accounts & audit log", description: "Manage portal accounts and review activity" },
  { id: "support", label: "Support inbox", description: "Open the Tawk.to support workspace" },
];

export type ManagementUser = {
  role: ManagementRole;
  email: string;
  name: string;
  isSuperAdmin: boolean;
  permissions: ManagementPermission[];
  accountId?: string;
  driverId?: string | null;
  clientEmail?: string | null;
};

export function hasManagementPermission(user: ManagementUser, permission: ManagementPermission) {
  return user.isSuperAdmin || user.permissions.includes(permission);
}

export function canManageAdminAccount(
  actor: Pick<ManagementUser, "isSuperAdmin" | "permissions">,
  target: Pick<ManagementAccount, "isSuperAdmin" | "permissions">,
) {
  return actor.isSuperAdmin
    || (!target.isSuperAdmin && target.permissions.every((permission) => actor.permissions.includes(permission)));
}

export type PortalNotification = {
  id: string;
  eventType: "driver_checkin" | "job_assigned" | "job_reassigned" | "job_status" | "invoice_created" | "invoice_sent" | "invoice_paid";
  title: string;
  body: string;
  entityId: string | null;
  createdAt: string;
  readAt: string | null;
};

export type ManagementAuditEvent = {
  id: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, unknown>;
  createdAt: string;
};

export type ManagementAccount = ManagementUser & {
  id: string;
  pin?: string;
  phone?: string | null;
};

export function toManagementUser(account: ManagementAccount): ManagementUser {
  return {
    role: account.role,
    email: account.email,
    name: account.name,
    isSuperAdmin: account.isSuperAdmin,
    permissions: account.permissions,
    accountId: account.id,
    ...(account.driverId ? { driverId: account.driverId } : {}),
    ...(account.clientEmail ? { clientEmail: account.clientEmail } : {}),
  };
}

export type FleetTruck = {
  id: string;
  registration: string;
  model: string;
  status: TruckStatus;
  driverId: string | null;
  latitude: number | null;
  longitude: number | null;
  locationName: string;
  lastCheckIn: string;
};

export type FleetDriver = {
  id: string;
  name: string;
  email: string;
  phone: string;
};

export type FleetJob = {
  id: string;
  trackingId?: string;
  clientName: string;
  clientEmail: string;
  cargo: string;
  origin: string;
  destination: string;
  status: JobStatus;
  truckId: string | null;
  truckRegistration?: string;
  driverId: string | null;
  deliveryDate: string;
};

export type PublicTrackingResult = {
  trackingId: string;
  status: JobStatus;
};

export type FleetInvoice = {
  id: string;
  clientName: string;
  clientEmail: string;
  jobId: string;
  description: string;
  amount: number;
  currency: "USD" | "ZAR" | "ZWG";
  issueDate: string;
  dueDate: string;
  status: InvoiceStatus;
};

export type ManagementData = {
  trucks: FleetTruck[];
  drivers: FleetDriver[];
  jobs: FleetJob[];
  invoices: FleetInvoice[];
};

export const emptyManagementData: ManagementData = {
  trucks: [],
  drivers: [],
  jobs: [],
  invoices: [],
};

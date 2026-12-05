export type ManagementRole = "owner" | "driver" | "client";
export type TruckStatus = "Available" | "On job" | "Maintenance";
export type JobStatus = "Booked" | "At pickup" | "In transit" | "Delivered";
export type InvoiceStatus = "Draft" | "Sent" | "Paid";

export type ManagementUser = {
  role: ManagementRole;
  email: string;
  name: string;
  accountId?: string;
  driverId?: string | null;
  clientEmail?: string | null;
};

export type PortalNotification = {
  id: string;
  eventType: "driver_checkin" | "job_assigned" | "job_reassigned" | "job_status" | "invoice_created" | "invoice_sent" | "invoice_paid";
  title: string;
  body: string;
  entityId: string | null;
  createdAt: string;
  readAt: string | null;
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

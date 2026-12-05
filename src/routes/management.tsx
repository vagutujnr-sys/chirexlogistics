import { createFileRoute, Link } from "@tanstack/react-router";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowRight,
  Banknote,
  Bell,
  Building2,
  CalendarDays,
  CheckCircle2,
  Check,
  CheckCheck,
  Clock,
  Contact,
  Download,
  FileText,
  House,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Map,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Navigation,
  PackageSearch,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  Truck,
  Users,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { activateNotificationSound, playNotificationSound } from "@/lib/notification-sound";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { PinAccessPanel } from "@/components/management/PinAccessPanel";
import { TawkWidget } from "@/components/site/TawkWidget";
import logo from "@/assets/chirex_logistics_logo.png";
import { generateTrackingId } from "@/lib/tracking-id";
import {
  callPortal,
  clearManagementSession,
  readManagementSession,
} from "@/lib/management-accounts";
import {
  emptyManagementData,
  type ManagementAccount,
  type FleetDriver,
  type FleetInvoice,
  type FleetJob,
  type FleetTruck,
  type InvoiceStatus,
  type JobStatus,
  type ManagementRole,
  type ManagementPermission,
  type ManagementData,
  type ManagementAuditEvent,
  type ManagementUser,
  type PortalNotification,
  type TruckStatus,
  canManageAdminAccount,
  hasManagementPermission,
  managementPermissionOptions,
  toManagementUser,
} from "@/lib/management-types";

export const Route = createFileRoute("/management")({
  head: () => ({
    meta: [
      { title: "Operations Portal | Chirex Logistics" },
      { name: "description", content: "Fleet operations, project assignments, driver check-ins and invoices." },
    ],
  }),
  component: Management,
});

type OwnerTab = "overview" | "trucks" | "map" | "jobs" | "invoices" | "accounts" | "support";

type UpdateManagementData = (updater: (current: ManagementData) => ManagementData) => void;

function useManagementWorkspace(user: ManagementUser | null) {
  const [data, setData] = useState<ManagementData>(emptyManagementData);
  const dataRef = useRef<ManagementData>(emptyManagementData);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const saveRevisionRef = useRef(0);
  const [accounts, setAccounts] = useState<ManagementAccount[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");

  const replaceData = useCallback((next: ManagementData) => {
    dataRef.current = next;
    setData(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!user) {
      replaceData(emptyManagementData);
      setAccounts([]);
      setLoadError("");
      setLoaded(true);
      return () => { cancelled = true; };
    }

    setLoaded(false);
    setLoadError("");
    const dataRequest = callPortal<ManagementData>("load_data");
    const accountRequest = user.role === "owner" && hasManagementPermission(user, "accounts")
      ? callPortal<ManagementAccount[]>("list_accounts")
      : Promise.resolve([]);
    void Promise.all([dataRequest, accountRequest])
      .then(([nextData, nextAccounts]) => {
        if (cancelled) return;
        replaceData(nextData);
        setAccounts(nextAccounts);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : "Portal data could not be loaded.";
        setLoadError(message);
        toast.error(message);
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => { cancelled = true; };
  }, [replaceData, user]);

  useEffect(() => {
    if (!user || !loaded) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      const revision = saveRevisionRef.current;
      void saveQueueRef.current.then(async () => {
        if (cancelled || revision !== saveRevisionRef.current) return;
        try {
          const [latestData, latestAccounts] = await Promise.all([
            callPortal<ManagementData>("load_data"),
            user.role === "owner" && hasManagementPermission(user, "accounts")
              ? callPortal<ManagementAccount[]>("list_accounts")
              : Promise.resolve([]),
          ]);
          if (cancelled || revision !== saveRevisionRef.current) return;
          replaceData(latestData);
          if (user.role === "owner" && hasManagementPermission(user, "accounts")) setAccounts(latestAccounts);
        } catch (error) {
          if (!cancelled) toast.error(error instanceof Error ? error.message : "The latest portal updates could not be loaded.");
        }
      });
    }, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [loaded, replaceData, user]);

  const updateData: UpdateManagementData = useCallback((updater) => {
    const next = updater(dataRef.current);
    replaceData(next);
    saveRevisionRef.current += 1;
    const revision = saveRevisionRef.current;
    saveQueueRef.current = saveQueueRef.current.then(async () => {
      try {
        await callPortal<boolean>("save_data", { data: next });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Changes could not be saved to Supabase.");
        if (revision !== saveRevisionRef.current) return;
        try {
          replaceData(await callPortal<ManagementData>("load_data"));
        } catch (reloadError) {
          toast.error(reloadError instanceof Error ? reloadError.message : "The latest fleet data could not be restored.");
        }
      }
    });
  }, [replaceData]);

  return { data, accounts, loaded, loadError, updateData, replaceData, setAccounts };
}

function Management() {
  const [user, setUser] = useState<ManagementUser | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);
  const { data, accounts, loaded: workspaceLoaded, loadError, updateData, replaceData, setAccounts } = useManagementWorkspace(user);
  const [printingInvoice, setPrintingInvoice] = useState<FleetInvoice | null>(null);

  useEffect(() => {
    const unlockSound = () => {
      document.removeEventListener("pointerdown", unlockSound);
      document.removeEventListener("keydown", unlockSound);
      void activateNotificationSound().catch(() => {
        toast.error("Notification sound could not be enabled. Check your browser audio settings.");
      });
    };
    document.addEventListener("pointerdown", unlockSound);
    document.addEventListener("keydown", unlockSound);
    return () => {
      document.removeEventListener("pointerdown", unlockSound);
      document.removeEventListener("keydown", unlockSound);
    };
  }, []);

  useEffect(() => {
    if (!readManagementSession()) {
      setSessionLoaded(true);
      return;
    }
    let cancelled = false;
    void callPortal<ManagementUser>("session")
      .then((savedUser) => {
        if (!cancelled) setUser(savedUser);
      })
      .catch((error: unknown) => {
        clearManagementSession();
        if (!cancelled) toast.error(error instanceof Error ? error.message : "Your session could not be restored.");
      })
      .finally(() => {
        if (!cancelled) setSessionLoaded(true);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!printingInvoice) return;
    const afterPrint = () => setPrintingInvoice(null);
    window.addEventListener("afterprint", afterPrint);
    return () => window.removeEventListener("afterprint", afterPrint);
  }, [printingInvoice]);

  const printInvoice = useCallback((invoice: FleetInvoice) => {
    setPrintingInvoice(invoice);
    window.setTimeout(() => window.print(), 150);
  }, []);

  const handleCheckIn = useCallback(async (latitude: number, longitude: number) => {
    const updatedData = await callPortal<ManagementData>("check_in", { latitude, longitude });
    replaceData(updatedData);
  }, [replaceData]);

  function login(account: ManagementAccount) {
    setUser(toManagementUser(account));
  }

  function logout() {
    clearManagementSession();
    setUser(null);
  }

  async function createAccount(values: { name: string; email: string; phone: string; role: ManagementRole; permissions?: ManagementPermission[] }) {
    if (user?.role !== "owner" || !hasManagementPermission(user, "accounts")) {
      toast.error("You do not have permission to create accounts.");
      return null;
    }
    const name = values.name.trim();
    const email = values.email.trim().toLowerCase();
    if (!name || (values.role !== "owner" && !email)) {
      toast.error("Enter a name and a contact email for client and driver accounts.");
      return null;
    }
    if (email && accounts.some((account) => account.email.toLowerCase() === email)) {
      toast.error("An account with this contact email already exists.");
      return null;
    }

    try {
      const { account } = await callPortal<{ account: ManagementAccount & { pin: string } }>("create_account", {
        name,
        email,
        phone: values.phone.trim(),
        role: values.role,
        permissions: values.permissions ?? [],
      });
      setAccounts((current) => [...current, account]);
      const driverId = account.driverId;
      if (account.role === "driver" && driverId) {
        updateData((current) => current.drivers.some((driver) => driver.id === account.driverId)
          ? current
          : { ...current, drivers: [...current.drivers, { id: driverId, name, email, phone: values.phone.trim() }] });
      }
      toast.success(`${name} account created.`);
      return account;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The account could not be created.");
      return null;
    }
  }

  async function resetAccountPin(accountId: string) {
    if (user?.role !== "owner" || !hasManagementPermission(user, "accounts")) {
      toast.error("You do not have permission to reset account PINs.");
      return null;
    }
    try {
      const { account } = await callPortal<{ account: ManagementAccount & { pin: string } }>("reset_pin", { id: accountId });
      setAccounts((current) => current.map((item) => item.id === account.id ? account : item));
      toast.success(`${account.name}'s PIN has been regenerated.`);
      return account;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The account PIN could not be reset.");
      return null;
    }
  }

  async function updateAdminPermissions(accountId: string, permissions: ManagementPermission[]) {
    if (user?.role !== "owner" || !hasManagementPermission(user, "accounts")) {
      toast.error("You do not have permission to change administrator access.");
      return null;
    }
    try {
      const { account } = await callPortal<{ account: ManagementAccount }>("update_admin_permissions", {
        id: accountId,
        permissions,
      });
      setAccounts((current) => current.map((item) => item.id === account.id ? { ...item, ...account } : item));
      toast.success(`${account.name}'s administrator access was updated.`);
      return account;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Administrator access could not be updated.");
      return null;
    }
  }

  async function deleteAccount(account: ManagementAccount) {
    if (user?.role !== "owner" || !hasManagementPermission(user, "accounts")) {
      toast.error("You do not have permission to delete accounts.");
      return false;
    }
    try {
      await callPortal<boolean>("delete_account", { id: account.id });
      setAccounts((current) => current.filter((item) => item.id !== account.id));
      toast.success(`${account.name}'s portal access has been removed. Fleet and project history are retained.`);
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The account could not be deleted.");
      return false;
    }
  }

  return (
    <>
      {user && sessionLoaded && workspaceLoaded && !loadError ? (
        user.role === "owner" ? (
          <OwnerPortal
            user={user}
            data={data}
            accounts={accounts}
            setData={updateData}
            onLogout={logout}
            onPrintInvoice={printInvoice}
            onCreateAccount={createAccount}
            onUpdateAdminPermissions={updateAdminPermissions}
            onResetPin={resetAccountPin}
            onDeleteAccount={deleteAccount}
          />
        ) : user.role === "driver" ? (
          <DriverPortal user={user} data={data} onLogout={logout} onCheckIn={handleCheckIn} />
        ) : (
          <ClientPortal user={user} data={data} onLogout={logout} onPrintInvoice={printInvoice} />
        )
      ) : !user || !sessionLoaded ? (
        <Login onLogin={login} />
      ) : loadError ? (
        <div className="flex min-h-screen items-center justify-center bg-secondary/50 px-4">
          <div className="max-w-lg rounded-2xl border border-destructive/30 bg-card p-6 text-center shadow-sm">
            <p className="font-bold text-destructive">Portal data could not be loaded</p>
            <p className="mt-2 text-sm text-muted-foreground">{loadError}</p>
            <button onClick={logout} className="mt-5 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-primary-foreground">Sign in again</button>
          </div>
        </div>
      ) : (
        <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">Loading your workspace…</div>
      )}
      <InvoicePrintLayer invoice={printingInvoice} />
      <TawkWidget enabled={Boolean(user && user.role !== "owner")} />
    </>
  );
}

function Login({ onLogin }: { onLogin: (account: ManagementAccount) => void }) {
  return (
    <div className="flex min-h-[100svh] flex-col bg-secondary/50">
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-border bg-background/95 px-4 py-3 shadow-sm backdrop-blur md:px-8">
        <Link to="/" aria-label="Chirex Logistics home" className="flex items-center gap-3">
          <img src={logo} alt="Chirex Logistics" className="h-10 w-auto" />
          <span className="hidden text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground sm:inline">Account access</span>
        </Link>
        <span className="text-xs font-semibold text-muted-foreground">Secure PIN sign-in</span>
      </header>
      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-4 py-7 pb-24 md:px-8 md:py-12">
        <div className="w-full max-w-md">
          <section className="w-full rounded-3xl border border-border bg-card p-5 shadow-xl sm:p-8">
            <PinAccessPanel onSuccess={onLogin} />
          </section>
        </div>
      </main>
      <nav aria-label="Mobile navigation" className="sticky bottom-0 z-30 mt-auto grid grid-cols-3 border-t border-border bg-background/95 px-2 py-2 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur md:hidden">
        <Link to="/" className="flex flex-col items-center gap-1 py-1 text-xs font-semibold text-muted-foreground"><House className="h-5 w-5" />Home</Link>
        <Link to="/track" search={{ id: "" }} className="flex flex-col items-center gap-1 py-1 text-xs font-semibold text-muted-foreground"><PackageSearch className="h-5 w-5" />Track</Link>
        <span aria-current="page" className="flex flex-col items-center gap-1 py-1 text-xs font-bold text-primary"><Contact className="h-5 w-5" />Account</span>
      </nav>
    </div>
  );
}

const ownerTabs: { id: OwnerTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "trucks", label: "My trucks", icon: Truck },
  { id: "map", label: "Fleet map", icon: Map },
  { id: "jobs", label: "Projects", icon: ListChecks },
  { id: "invoices", label: "Invoices", icon: Receipt },
  { id: "accounts", label: "Accounts", icon: Users },
  { id: "support", label: "Tawk inbox", icon: MessageCircle },
];

function getOwnerTabsForUser(user: ManagementUser) {
  const requiredPermission: Partial<Record<OwnerTab, ManagementPermission>> = {
    trucks: "fleet",
    map: "fleet",
    jobs: "projects",
    invoices: "invoices",
    accounts: "accounts",
    support: "support",
  };
  return ownerTabs.filter((tab) => (
    tab.id === "overview"
    || !requiredPermission[tab.id]
    || hasManagementPermission(user, requiredPermission[tab.id]!)
  ));
}

function NotificationCenter({ accountId }: { accountId: string }) {
  const [notifications, setNotifications] = useState<PortalNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const unreadCount = notifications.filter((notification) => !notification.readAt).length;

  useEffect(() => {
    let cancelled = false;
    let initialized = false;
    const knownIds = new Set<string>();

    async function refresh() {
      try {
        const latest = await callPortal<PortalNotification[]>("list_notifications");
        if (cancelled) return;
        if (initialized) {
          const newNotifications = latest.filter((notification) => !notification.readAt && !knownIds.has(notification.id));
          newNotifications.forEach((notification) => toast.info(notification.title, { description: notification.body }));
          if (newNotifications.length > 0) playNotificationSound();
        }
        latest.forEach((notification) => knownIds.add(notification.id));
        initialized = true;
        setNotifications(latest);
        setLoadError("");
      } catch (error) {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : "Notifications could not be loaded.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [accountId]);

  async function markRead(notification: PortalNotification) {
    if (notification.readAt) return;
    try {
      await callPortal<boolean>("mark_notification_read", { id: notification.id });
      setNotifications((current) => current.map((item) => item.id === notification.id
        ? { ...item, readAt: new Date().toISOString() }
        : item));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The notification could not be marked as read.");
    }
  }

  async function markAllRead() {
    if (unreadCount === 0) return;
    try {
      await callPortal<boolean>("mark_all_notifications_read");
      const readAt = new Date().toISOString();
      setNotifications((current) => current.map((item) => item.readAt ? item : { ...item, readAt }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Notifications could not be marked as read.");
    }
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`} className="relative grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-secondary hover:text-primary">
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && <span className="absolute -right-1 -top-1 grid min-h-5 min-w-5 place-items-center rounded-full bg-brand-red px-1 text-[10px] font-bold text-white">{unreadCount > 99 ? "99+" : unreadCount}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" side="bottom" className="w-80 max-w-[calc(100vw-2rem)] overflow-hidden p-0">
        <div className="flex items-center justify-between gap-3 border-b border-border p-4">
          <div>
            <h2 className="text-sm font-bold text-primary">Notifications</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">{unreadCount ? `${unreadCount} unread` : "You're all caught up"}</p>
          </div>
          <button type="button" onClick={() => { void markAllRead(); }} disabled={unreadCount === 0} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-40">
            <CheckCheck className="h-3.5 w-3.5" /> Mark all read
          </button>
        </div>
        <div className="max-h-[min(60vh,28rem)] overflow-y-auto p-2">
          {loadError ? (
            <p role="alert" className="p-4 text-sm text-destructive">{loadError}</p>
          ) : loading ? (
            <p className="p-4 text-sm text-muted-foreground">Loading notifications…</p>
          ) : notifications.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No notifications yet.</p>
          ) : (
            notifications.map((notification) => (
              <button
                type="button"
                key={notification.id}
                onClick={() => { void markRead(notification); }}
                className={`mb-1 flex w-full items-start gap-3 rounded-lg p-3 text-left transition-colors last:mb-0 ${notification.readAt ? "hover:bg-secondary/60" : "bg-secondary/60 hover:bg-secondary"}`}
              >
                <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${notification.readAt ? "bg-transparent" : "bg-brand-red"}`} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-primary">{notification.title}</span>
                    {!notification.readAt && <Check className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                  </span>
                  <span className="mt-1 block text-xs leading-5 text-muted-foreground">{notification.body}</span>
                  <span className="mt-1.5 block text-[10px] text-muted-foreground">{new Date(notification.createdAt).toLocaleString()}</span>
                </span>
              </button>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function OwnerPortal({
  user,
  data,
  accounts,
  setData,
  onLogout,
  onPrintInvoice,
  onCreateAccount,
  onUpdateAdminPermissions,
  onResetPin,
  onDeleteAccount,
}: {
  user: ManagementUser;
  data: ManagementData;
  accounts: ManagementAccount[];
  setData: UpdateManagementData;
  onLogout: () => void;
  onPrintInvoice: (invoice: FleetInvoice) => void;
  onCreateAccount: (values: { name: string; email: string; phone: string; role: ManagementRole; permissions?: ManagementPermission[] }) => Promise<ManagementAccount | null>;
  onUpdateAdminPermissions: (accountId: string, permissions: ManagementPermission[]) => Promise<ManagementAccount | null>;
  onResetPin: (accountId: string) => Promise<ManagementAccount | null>;
  onDeleteAccount: (account: ManagementAccount) => Promise<boolean>;
}) {
  const [tab, setTab] = useState<OwnerTab>("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountDialogOpen, setAccountDialogOpen] = useState(false);
  const [createdAccount, setCreatedAccount] = useState<ManagementAccount | null>(null);
  const [truckDialogOpen, setTruckDialogOpen] = useState(false);
  const [editingTruck, setEditingTruck] = useState<FleetTruck | null>(null);
  const [truckToRemove, setTruckToRemove] = useState<FleetTruck | null>(null);
  const [jobDialogOpen, setJobDialogOpen] = useState(false);
  const [jobToDelete, setJobToDelete] = useState<FleetJob | null>(null);
  const [invoiceDialogOpen, setInvoiceDialogOpen] = useState(false);
  const [assignmentJob, setAssignmentJob] = useState<FleetJob | null>(null);
  const [projectDetailsJob, setProjectDetailsJob] = useState<FleetJob | null>(null);
  const [selectedTruckId, setSelectedTruckId] = useState<string | null>(null);
  const selectTruck = useCallback((truckId: string) => setSelectedTruckId(truckId), []);
  const visibleTabs = getOwnerTabsForUser(user);
  const quickTabs = visibleTabs.filter((item) => item.id === "overview" || item.id === "jobs" || item.id === "trucks");

  async function addAccount(values: { name: string; email: string; phone: string; role: ManagementRole; permissions?: ManagementPermission[] }) {
    const account = await onCreateAccount(values);
    if (account) {
      setCreatedAccount(account);
      setAccountDialogOpen(false);
    }
    return account;
  }

  function saveTruck(values: { registration: string; model: string; status: TruckStatus }) {
    const registration = values.registration.trim().toUpperCase();
    const model = values.model.trim();
    if (!registration || !model) {
      toast.error("Enter a truck registration and model.");
      return;
    }
    if (data.trucks.some((truck) => truck.id !== editingTruck?.id && truck.registration.toLowerCase() === registration.toLowerCase())) {
      toast.error("A truck with this registration already exists.");
      return;
    }

    if (editingTruck) {
      if (!data.trucks.some((truck) => truck.id === editingTruck.id)) {
        toast.error("This truck is no longer in the fleet.");
        return;
      }
      const hasActiveJob = data.jobs.some((job) => job.truckId === editingTruck.id && job.status !== "Delivered");
      const currentStatus = getTruckStatus(editingTruck, data.jobs);
      if (hasActiveJob && values.status !== currentStatus) {
        toast.error("Finish or reassign this truck's active project before changing its status.");
        return;
      }
      setData((current) => ({
        ...current,
        trucks: current.trucks.map((truck) => truck.id === editingTruck.id
          ? {
              ...truck,
              registration,
              model,
              status: hasActiveJob ? currentStatus : values.status,
              driverId: !hasActiveJob && values.status === "Maintenance" ? null : truck.driverId,
            }
          : truck),
      }));
      toast.success(`${registration} updated.`);
    } else {
      const truck: FleetTruck = {
        id: `truck-${Date.now()}`,
        registration,
        model,
        status: values.status,
        driverId: null,
        latitude: null,
        longitude: null,
        locationName: "Location not reported",
        lastCheckIn: "Not checked in",
      };
      setData((current) => ({ ...current, trucks: [truck, ...current.trucks] }));
      toast.success(`${registration} added to your fleet.`);
    }
    setTruckDialogOpen(false);
    setEditingTruck(null);
  }

  function openTruckDialog(truck: FleetTruck | null = null) {
    setEditingTruck(truck);
    setTruckDialogOpen(true);
  }

  function removeTruck() {
    if (!truckToRemove) return;
    if (data.jobs.some((job) => job.truckId === truckToRemove.id && job.status !== "Delivered")) {
      toast.error("Reassign or complete the active project before removing this truck.");
      setTruckToRemove(null);
      return;
    }
    setData((current) => ({
      ...current,
      trucks: current.trucks.filter((truck) => truck.id !== truckToRemove.id),
      jobs: current.jobs.map((job) => job.truckId === truckToRemove.id
        ? { ...job, truckRegistration: job.truckRegistration ?? truckToRemove.registration }
        : job),
    }));
    if (selectedTruckId === truckToRemove.id) setSelectedTruckId(null);
    toast.success(`${truckToRemove.registration} removed from your fleet.`);
    setTruckToRemove(null);
  }

  function removeJob() {
    if (!jobToDelete) return;
    if (data.invoices.some((invoice) => invoice.jobId === jobToDelete.id)) {
      toast.error("Delete the project's linked invoices before deleting the project.");
      return;
    }
    setData((current) => ({
      ...current,
      jobs: current.jobs.filter((job) => job.id !== jobToDelete.id),
      trucks: jobToDelete.truckId
        ? current.trucks.map((truck) => truck.id === jobToDelete.truckId
          ? { ...truck, status: "Available", driverId: null }
          : truck)
        : current.trucks,
    }));
    if (projectDetailsJob?.id === jobToDelete.id) setProjectDetailsJob(null);
    toast.success(`Project ${jobToDelete.id} deleted.`);
    setJobToDelete(null);
  }

  function updateJobStatus(jobId: string, status: JobStatus) {
    const job = data.jobs.find((item) => item.id === jobId);
    if (!job) {
      toast.error("This project could not be found.");
      return;
    }
    if (job.status === status) return;
    setData((current) => ({
      ...current,
      jobs: current.jobs.map((item) => item.id === jobId ? { ...item, status } : item),
      trucks: job.truckId
        ? current.trucks.map((truck) => truck.id === job.truckId
          ? { ...truck, status: status === "Delivered" ? "Available" : "On job" }
          : truck)
        : current.trucks,
    }));
    toast.success(`${job.id} updated to ${status}.`);
  }

  function createJob(values: Omit<FleetJob, "id" | "status" | "truckId" | "driverId">) {
    let trackingId: string;
    try {
      trackingId = generateTrackingId(data.jobs);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "A tracking number could not be generated.");
      return;
    }

    const job: FleetJob = {
      ...values,
      id: trackingId,
      trackingId,
      status: "Booked",
      truckId: null,
      driverId: null,
    };
    setData((current) => ({ ...current, jobs: [job, ...current.jobs] }));
    setJobDialogOpen(false);
    toast.success(`Project ${job.id} created.`);
  }

  function assignJob(jobId: string, truckId: string, driverId: string) {
    const job = data.jobs.find((item) => item.id === jobId);
    const truck = data.trucks.find((item) => item.id === truckId);
    if (!job || !truck) {
      toast.error("This project could not be found.");
      return;
    }
    if (data.jobs.some((item) => item.id !== jobId && item.truckId === truckId && item.status !== "Delivered")) {
      toast.error("This truck is already assigned to an active project.");
      return;
    }
    setData((current) => ({
      ...current,
      jobs: current.jobs.map((item) => item.id === jobId ? { ...item, truckId, truckRegistration: truck.registration, driverId } : item),
      trucks: current.trucks.map((truck) => {
        if (truck.id === truckId) return { ...truck, status: "On job", driverId };
        if (truck.id === job.truckId) return { ...truck, status: "Available", driverId: null };
        return truck;
      }),
    }));
    setAssignmentJob(null);
    toast.success(`Truck and driver assigned to ${job.id}.`);
  }

  function createInvoice(values: Omit<FleetInvoice, "id" | "clientName" | "clientEmail" | "issueDate" | "status">) {
    const job = data.jobs.find((item) => item.id === values.jobId);
    if (!job) {
      toast.error("Select a valid project for this invoice.");
      return;
    }
    const invoiceYear = String(new Date().getFullYear());
    const invoicePrefix = `INV-${invoiceYear}-`;
    const nextInvoiceNumber = data.invoices.reduce((highest, invoice) => {
      if (!invoice.id.startsWith(invoicePrefix)) return highest;
      const number = Number(invoice.id.slice(invoicePrefix.length));
      return Number.isSafeInteger(number) ? Math.max(highest, number) : highest;
    }, 0) + 1;
    const invoice: FleetInvoice = {
      ...values,
      id: `${invoicePrefix}${String(nextInvoiceNumber).padStart(3, "0")}`,
      clientName: job.clientName,
      clientEmail: job.clientEmail,
      issueDate: new Date().toISOString().slice(0, 10),
      status: "Draft",
    };
    setData((current) => ({ ...current, invoices: [invoice, ...current.invoices] }));
    setInvoiceDialogOpen(false);
    toast.success(`${invoice.id} created. Save it as a PDF to share.`);
  }

  function removeInvoice(invoice: FleetInvoice) {
    if (!data.invoices.some((item) => item.id === invoice.id)) {
      toast.error("This invoice could not be found.");
      return;
    }
    setData((current) => ({ ...current, invoices: current.invoices.filter((item) => item.id !== invoice.id) }));
    toast.success(`Invoice ${invoice.id} deleted.`);
  }

  function updateInvoiceStatus(invoiceId: string, status: InvoiceStatus) {
    const invoice = data.invoices.find((item) => item.id === invoiceId);
    if (!invoice) {
      toast.error("This invoice could not be found.");
      return;
    }
    if (invoice.status === status) return;
    setData((current) => ({
      ...current,
      invoices: current.invoices.map((item) => item.id === invoiceId ? { ...item, status } : item),
    }));
    toast.success(`${invoice.id} marked ${status.toLowerCase()}.`);
  }

  const headings: Record<OwnerTab, string> = {
    overview: "Operations overview",
    trucks: "My trucks",
    map: "Live fleet map",
    jobs: "Projects",
    invoices: "Invoices",
    accounts: "Account access",
    support: "Tawk support",
  };
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const projectDeleteBlocked = Boolean(jobToDelete && data.invoices.some((invoice) => invoice.jobId === jobToDelete.id));

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="min-h-screen overflow-x-clip bg-secondary/50 pb-32 md:h-screen md:overflow-hidden md:pb-0">
      <div className="flex min-h-[calc(100vh-5rem)] flex-col md:h-screen md:flex-row">
        <aside className="hidden z-30 w-full shrink-0 border-b border-border bg-card p-3 shadow-sm md:fixed md:inset-y-0 md:left-0 md:block md:h-screen md:w-60 md:overflow-y-auto md:border-b-0 md:border-r md:p-5">
          <div className="flex items-center gap-3 px-2 py-2">
            <img src={logo} alt="Chirex Logistics" className="h-9 w-auto" />
            <span className="min-w-0 flex-1 truncate text-sm font-bold text-primary md:hidden">{user.name}</span>
            <button onClick={onLogout} aria-label="Sign out" className="rounded-lg border border-border p-2 text-muted-foreground hover:bg-secondary md:hidden"><LogOut className="h-4 w-4" /></button>
          </div>
          <nav className="mt-5 hidden gap-2 md:grid md:grid-cols-1">
            {visibleTabs.map((item) => (
              <button key={item.id} onClick={() => setTab(item.id)} className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-semibold transition-colors ${tab === item.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary hover:text-primary"}`}>
                <item.icon className="h-4 w-4" />{item.label}
              </button>
            ))}
          </nav>
          <div className="mt-5 hidden border-t border-border pt-4 md:mt-8 md:block">
            <p className="truncate px-2 text-xs text-muted-foreground">{user.email}</p>
            <button onClick={onLogout} className="mt-3 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-secondary hover:text-primary"><LogOut className="h-4 w-4" /> Sign out</button>
          </div>
        </aside>

        <main className="flex min-w-0 flex-1 flex-col md:ml-60 md:h-screen md:overflow-hidden">
          <header className="sticky top-0 z-30 flex min-h-20 shrink-0 items-center justify-between gap-4 border-b border-border bg-background/95 px-4 py-3 backdrop-blur md:px-8">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-red">Operations</p>
              <h1 className="truncate text-xl font-extrabold uppercase text-primary md:text-2xl">{headings[tab]}</h1>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <NotificationCenter accountId={user.accountId ?? ""} />
              <div className="hidden text-right sm:block">
                <p className="flex items-center justify-end gap-1.5 text-sm font-bold text-primary"><UserRound className="h-4 w-4" />{user.name}</p>
                <p className="mt-0.5 flex items-center justify-end gap-1.5 text-xs text-muted-foreground"><Clock className="h-3.5 w-3.5" />{currentTime.toLocaleString()}</p>
              </div>
              <button onClick={onLogout} aria-label="Sign out" className="rounded-lg border border-border p-2 text-muted-foreground hover:bg-secondary"><LogOut className="h-4 w-4" /></button>
            </div>
          </header>

          <div className={tab === "map" || tab === "support" ? "relative flex min-h-[calc(100svh-10rem)] min-w-0 flex-1 overflow-hidden md:min-h-0" : "min-h-0 min-w-0 flex-1 overflow-x-clip p-4 md:overflow-y-auto md:p-8"}>
          {tab === "overview" && (
            <OwnerOverview
              data={data}
              canManageFleet={hasManagementPermission(user, "fleet")}
              canManageProjects={hasManagementPermission(user, "projects")}
              canManageInvoices={hasManagementPermission(user, "invoices")}
              onOpenMap={() => setTab("map")}
              onAssign={setAssignmentJob}
              onViewProject={setProjectDetailsJob}
              onDeleteProject={setJobToDelete}
              onStatusChange={updateJobStatus}
            />
          )}
          {tab === "trucks" && (
            <section id="client-deliveries" className="scroll-mt-24 rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div><h2 className="text-lg font-bold text-primary">Truck management</h2><p className="mt-1 text-sm text-muted-foreground">Add vehicles, update details, and remove trucks from your fleet.</p></div>
                <button onClick={() => openTruckDialog()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground hover:bg-brand-red"><Plus className="h-4 w-4" /> Add truck</button>
              </div>
              <TruckManagementTable
                trucks={data.trucks}
                drivers={data.drivers}
                jobs={data.jobs}
                onEdit={openTruckDialog}
                onRemove={setTruckToRemove}
              />
            </section>
          )}
          {tab === "map" && (
            <>
              <FleetMap trucks={data.trucks} drivers={data.drivers} selectedTruckId={selectedTruckId} onSelect={selectTruck} />
              <TruckList trucks={data.trucks} drivers={data.drivers} jobs={data.jobs} selectedTruckId={selectedTruckId} onSelect={selectTruck} />
            </>
          )}
          {tab === "jobs" && (
            <section id="client-invoices" className="scroll-mt-24 rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div><h2 className="text-lg font-bold text-primary">Project assignments</h2><p className="mt-1 text-sm text-muted-foreground">Create a job, then assign a truck and driver.</p></div>
                <button onClick={() => setJobDialogOpen(true)} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground hover:bg-brand-red"><Plus className="h-4 w-4" /> New project</button>
              </div>
              <JobTable jobs={data.jobs} trucks={data.trucks} drivers={data.drivers} invoices={data.invoices} onAssign={setAssignmentJob} onView={setProjectDetailsJob} onDelete={setJobToDelete} onStatusChange={updateJobStatus} />
            </section>
          )}
          {tab === "invoices" && (
            <section className="rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div><h2 className="text-lg font-bold text-primary">Customer invoices</h2><p className="mt-1 text-sm text-muted-foreground">Create an invoice and print it or save it as a PDF.</p></div>
                <button onClick={() => setInvoiceDialogOpen(true)} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground hover:bg-brand-red"><Plus className="h-4 w-4" /> New invoice</button>
              </div>
              <InvoiceTable invoices={data.invoices} onPrint={onPrintInvoice} onDelete={removeInvoice} onStatusChange={updateInvoiceStatus} />
            </section>
          )}
          {tab === "accounts" && (
            <section className="rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div><h2 className="text-lg font-bold text-primary">People and access PINs</h2><p className="mt-1 text-sm text-muted-foreground">PINs are hashed for sign-in and encrypted for administrator recovery. Reset a PIN if it was created before PIN recovery was enabled.</p></div>
                <div className="flex items-center gap-2">
                  <Link to="/app" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-2 text-xs font-semibold text-primary hover:border-primary">
                    <UserRound className="h-3.5 w-3.5" /> Open app
                  </Link>
                  <button onClick={() => setAccountDialogOpen(true)} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground hover:bg-brand-red"><Plus className="h-4 w-4" /> Create account</button>
                </div>
              </div>
              {createdAccount && (
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-950">
                  <p><span className="font-bold">{createdAccount.name}</span> access PIN: <strong className="ml-1 font-mono text-lg tracking-widest">{createdAccount.pin}</strong><span className="ml-2 text-xs">This PIN is also available in the account list for administrators.</span></p>
                  <button onClick={() => setCreatedAccount(null)} className="text-sm font-semibold underline">Dismiss</button>
                </div>
              )}
              <ManagementAccountsTable
                accounts={accounts}
                currentUser={user}
                currentAccountId={user.accountId ?? ""}
                onResetPin={onResetPin}
                onUpdateAdminPermissions={onUpdateAdminPermissions}
                onDeleteAccount={onDeleteAccount}
              />
              <ManagementAuditLog />
            </section>
          )}
          {tab === "support" && (
            <section className="flex min-h-0 flex-1 flex-col overflow-hidden border border-border bg-card shadow-sm md:rounded-2xl">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border p-4">
                <div><h2 className="text-lg font-bold text-primary">Tawk.to workspace</h2><p className="mt-1 text-sm text-muted-foreground">Sign in to manage live chat, conversations, and settings.</p></div>
                <a href="https://dashboard.tawk.to/login" target="_blank" rel="noreferrer" className="rounded-full border border-border px-4 py-2 text-sm font-semibold text-primary hover:border-primary">Open in a new tab</a>
              </div>
              <iframe title="Tawk.to account workspace" src="https://dashboard.tawk.to/login" className="min-h-0 w-full flex-1 bg-white" referrerPolicy="strict-origin-when-cross-origin" allow="clipboard-read; clipboard-write" />
            </section>
          )}
          </div>
        </main>
      </div>

      <nav aria-label="Administrator navigation" className="fixed inset-x-0 bottom-0 z-40 flex justify-around border-t border-border bg-background/95 px-1 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur md:hidden">
        {quickTabs.map((item) => (
          <button key={item.id} onClick={() => setTab(item.id)} aria-current={tab === item.id ? "page" : undefined} className={`flex min-w-0 flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-semibold ${tab === item.id || (item.id === "trucks" && tab === "map") ? "text-primary" : "text-muted-foreground"}`}>
            <item.icon className="h-4 w-4 shrink-0" />{item.label}
          </button>
        ))}
        <button type="button" onClick={() => setMobileMenuOpen(true)} aria-haspopup="dialog" aria-expanded={mobileMenuOpen} className={`flex min-w-0 flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-semibold ${mobileMenuOpen ? "text-primary" : "text-muted-foreground"}`}>
          <MoreHorizontal className="h-4 w-4 shrink-0" />More
        </button>
      </nav>

      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent side="left" className="w-[min(20rem,85vw)] overflow-y-auto px-4 pb-[env(safe-area-inset-bottom)] pt-8 md:hidden">
          <SheetHeader className="mb-6 pr-8 text-left">
            <img src={logo} alt="Chirex Logistics" className="mb-4 h-10 w-auto self-start" />
            <SheetTitle>Admin areas</SheetTitle>
            <SheetDescription>Choose an area to manage.</SheetDescription>
          </SheetHeader>
          <nav aria-label="All administrator areas" className="grid gap-2">
            {visibleTabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setMobileMenuOpen(false);
                }}
                aria-current={tab === item.id ? "page" : undefined}
                className={`flex items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-semibold ${tab === item.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary hover:text-primary"}`}
              >
                <item.icon className="h-4 w-4" />{item.label}
              </button>
            ))}
          </nav>
        </SheetContent>
      </Sheet>

      <CreateJobDialog open={jobDialogOpen} onOpenChange={setJobDialogOpen} onCreate={createJob} />
      <CreateInvoiceDialog open={invoiceDialogOpen} onOpenChange={setInvoiceDialogOpen} jobs={data.jobs} onCreate={createInvoice} />
      <AssignmentDialog open={Boolean(assignmentJob)} onOpenChange={(open) => { if (!open) setAssignmentJob(null); }} job={assignmentJob} trucks={data.trucks} drivers={data.drivers} jobs={data.jobs} onAssign={assignJob} />
      <ProjectDetailsDialog
        job={projectDetailsJob}
        trucks={data.trucks}
        drivers={data.drivers}
        invoices={data.invoices}
        onOpenChange={(open) => { if (!open) setProjectDetailsJob(null); }}
      />
      <TruckFormDialog
        open={truckDialogOpen}
        onOpenChange={(open) => {
          setTruckDialogOpen(open);
          if (!open) setEditingTruck(null);
        }}
        truck={editingTruck}
        status={editingTruck ? getTruckStatus(editingTruck, data.jobs) : "Available"}
        statusLocked={Boolean(editingTruck && data.jobs.some((job) => job.truckId === editingTruck.id && job.status !== "Delivered"))}
        onSave={saveTruck}
      />
      <AlertDialog open={Boolean(truckToRemove)} onOpenChange={(open) => { if (!open) setTruckToRemove(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this truck?</AlertDialogTitle>
            <AlertDialogDescription>
              {truckToRemove?.registration} will be removed from your fleet. Completed project records will retain its registration.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={(event) => { event.preventDefault(); removeTruck(); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Remove truck
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={Boolean(jobToDelete)} onOpenChange={(open) => { if (!open) setJobToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this project?</AlertDialogTitle>
            <AlertDialogDescription>
              {projectDeleteBlocked
                ? `Delete the ${data.invoices.filter((invoice) => invoice.jobId === jobToDelete?.id).length} linked invoice(s) before deleting project ${jobToDelete?.id}.`
                : `Project ${jobToDelete?.id} and its delivery record will be permanently removed.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={projectDeleteBlocked}
              onClick={(event) => { event.preventDefault(); removeJob(); }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete project
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <CreateManagementAccountDialog open={accountDialogOpen} onOpenChange={setAccountDialogOpen} actor={user} onCreate={addAccount} />
    </div>
  );
}

const tablePageSize = 6;

type TableFilterOption = { value: string; label: string };

function useTablePagination<T>(
  items: T[],
  getSearchText: (item: T) => string,
  getFilterValue: (item: T) => string,
) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);
  const normalizedSearch = search.trim().toLowerCase();
  const filteredItems = items.filter((item) => (
    (!normalizedSearch || getSearchText(item).toLowerCase().includes(normalizedSearch))
    && (filter === "all" || getFilterValue(item) === filter)
  ));
  const pageCount = Math.max(1, Math.ceil(filteredItems.length / tablePageSize));
  const currentPage = Math.min(page, pageCount);
  const visibleItems = filteredItems.slice((currentPage - 1) * tablePageSize, currentPage * tablePageSize);

  useEffect(() => setPage(1), [normalizedSearch, filter]);

  return {
    search,
    setSearch,
    filter,
    setFilter,
    page: currentPage,
    setPage,
    pageCount,
    totalCount: filteredItems.length,
    visibleItems,
  };
}

function TableControls({
  id,
  search,
  onSearchChange,
  searchPlaceholder,
  filterLabel,
  filterValue,
  onFilterChange,
  filterOptions,
  page,
  pageCount,
  totalCount,
  onPageChange,
}: {
  id: string;
  search: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  filterLabel: string;
  filterValue: string;
  onFilterChange: (value: string) => void;
  filterOptions: TableFilterOption[];
  page: number;
  pageCount: number;
  totalCount: number;
  onPageChange: (page: number) => void;
}) {
  const firstItem = totalCount === 0 ? 0 : (page - 1) * tablePageSize + 1;
  const lastItem = Math.min(page * tablePageSize, totalCount);

  return (
    <div className="mb-4 space-y-3">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_13rem]">
        <div>
          <Label htmlFor={`${id}-search`} className="sr-only">Search {filterLabel.toLowerCase()}</Label>
          <Input id={`${id}-search`} type="search" value={search} onChange={(event) => onSearchChange(event.target.value)} placeholder={searchPlaceholder} />
        </div>
        <div>
          <Label htmlFor={`${id}-filter`} className="sr-only">{filterLabel}</Label>
          <select id={`${id}-filter`} value={filterValue} onChange={(event) => onFilterChange(event.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
            {filterOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">Showing {firstItem}-{lastItem} of {totalCount}</p>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => onPageChange(page - 1)} disabled={page <= 1} className="rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-primary disabled:cursor-not-allowed disabled:opacity-40">Previous</button>
          <span className="whitespace-nowrap text-xs text-muted-foreground">Page {page} of {pageCount}</span>
          <button type="button" onClick={() => onPageChange(page + 1)} disabled={page >= pageCount} className="rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-primary disabled:cursor-not-allowed disabled:opacity-40">Next</button>
        </div>
      </div>
    </div>
  );
}

function ManagementAccountsTable({
  accounts,
  currentUser,
  currentAccountId,
  onResetPin,
  onUpdateAdminPermissions,
  onDeleteAccount,
}: {
  accounts: ManagementAccount[];
  currentUser: ManagementUser;
  currentAccountId: string;
  onResetPin: (accountId: string) => Promise<ManagementAccount | null>;
  onUpdateAdminPermissions: (accountId: string, permissions: ManagementPermission[]) => Promise<ManagementAccount | null>;
  onDeleteAccount: (account: ManagementAccount) => Promise<boolean>;
}) {
  const table = useTablePagination(
    accounts,
    (account) => `${account.name} ${account.email} ${account.phone ?? ""} ${account.role} ${account.permissions.join(" ")}`,
    (account) => account.role,
  );
  const [workingAccountId, setWorkingAccountId] = useState<string | null>(null);
  const [accountToDelete, setAccountToDelete] = useState<ManagementAccount | null>(null);
  const [accountToEdit, setAccountToEdit] = useState<ManagementAccount | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function resetPin(account: ManagementAccount) {
    setWorkingAccountId(account.id);
    try {
      await onResetPin(account.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The account PIN could not be reset.");
    } finally {
      setWorkingAccountId(null);
    }
  }

  function accountActions(account: ManagementAccount) {
    const canManageAccount = canManageAdminAccount(currentUser, account);
    const canDeleteAccount = canManageAccount && !account.isSuperAdmin && account.id !== currentAccountId;
    return (
      <div className="flex flex-wrap gap-2">
        {account.role === "owner" && !account.isSuperAdmin && account.id !== currentAccountId && canManageAccount && (
          <button
            type="button"
            onClick={() => setAccountToEdit(account)}
            aria-label={`Edit permissions for ${account.name}`}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border px-2.5 py-2 text-xs font-semibold text-primary hover:border-primary"
          >
            <KeyRound className="h-3.5 w-3.5" />Permissions
          </button>
        )}
        <button
          type="button"
          onClick={() => { void resetPin(account); }}
          disabled={workingAccountId === account.id || !canManageAccount}
          aria-label={`${account.pin ? "Regenerate" : "Generate"} PIN for ${account.name}`}
          title={!canManageAccount
            ? account.isSuperAdmin
              ? "Only the super administrator can reset this PIN."
              : "This administrator has permissions outside your access."
            : undefined}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border px-2.5 py-2 text-xs font-semibold text-primary hover:border-primary disabled:cursor-not-allowed disabled:opacity-50"
        >
          <KeyRound className="h-3.5 w-3.5" />{workingAccountId === account.id ? "Generating…" : account.pin ? "Regenerate PIN" : "Generate PIN"}
        </button>
        <button
          type="button"
          onClick={() => setAccountToDelete(account)}
          disabled={!canDeleteAccount}
          title={account.id === currentAccountId
            ? "You cannot delete the account you are currently using."
            : account.isSuperAdmin
              ? "The super administrator cannot be deleted."
              : !canManageAccount
                ? "This administrator has permissions outside your access."
                : `Delete ${account.name}'s portal account`}
          aria-label={`Delete ${account.name}'s portal account`}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border px-2.5 py-2 text-xs font-semibold text-destructive hover:border-destructive disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Trash2 className="h-3.5 w-3.5" />Delete
        </button>
      </div>
    );
  }

  if (!accounts.length) {
    return <p className="rounded-xl bg-secondary/60 p-6 text-center text-sm text-muted-foreground">No accounts have been created yet.</p>;
  }

  return (
    <div className="min-w-0">
      <TableControls
        id="accounts"
        search={table.search}
        onSearchChange={table.setSearch}
        searchPlaceholder="Search name, email, or phone"
        filterLabel="Account type"
        filterValue={table.filter}
        onFilterChange={table.setFilter}
        filterOptions={[
          { value: "all", label: "All account types" },
          { value: "client", label: "Clients" },
          { value: "driver", label: "Drivers" },
          { value: "owner", label: "Administrators" },
        ]}
        page={table.page}
        pageCount={table.pageCount}
        totalCount={table.totalCount}
        onPageChange={table.setPage}
      />
      {table.totalCount === 0 ? (
        <p className="rounded-xl bg-secondary/60 p-6 text-center text-sm text-muted-foreground">No accounts match your search and filter.</p>
      ) : (
      <>
      <div className="space-y-3 xl:hidden">
        {table.visibleItems.map((account) => (
          <article key={account.id} className="space-y-3 rounded-xl border border-border p-4">
            <div className="flex min-w-0 items-start justify-between gap-3">
              <h3 className="break-words font-bold text-primary">{account.name}</h3>
              <span className="shrink-0 rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold capitalize text-primary">
                {account.isSuperAdmin ? "Super administrator" : account.role === "owner" ? "Administrator" : account.role}
              </span>
            </div>
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Email</p>
                <p className="mt-1 break-all">{account.email || "Not provided"}</p>
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Phone</p>
                <p className="mt-1 break-words">{account.phone || "Not provided"}</p>
              </div>
            </div>
            {account.role === "owner" && (
              <p className="text-xs text-muted-foreground">
                Access: {account.isSuperAdmin ? "All permissions" : account.permissions.map((permission) => (
                  managementPermissionOptions.find((item) => item.id === permission)?.label ?? permission
                )).join(", ")}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-secondary/60 px-3 py-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Access PIN</span>
              <span className={`break-all font-mono text-sm font-bold ${account.pin ? "text-primary" : "text-muted-foreground"}`}>
                {account.pin ?? (canManageAdminAccount(currentUser, account) ? "Not recoverable yet" : "Restricted")}
              </span>
            </div>
            {accountActions(account)}
          </article>
        ))}
      </div>
      <div className="hidden xl:block">
      <table className="w-full table-fixed text-left text-sm">
        <thead><tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground"><th className="w-[18%] pb-3 pr-4">Name</th><th className="w-[14%] pb-3 pr-4">Role</th><th className="w-[25%] pb-3 pr-4">Contact</th><th className="w-[16%] pb-3 pr-4">Access PIN</th><th className="w-[27%] pb-3">Actions</th></tr></thead>
        <tbody>
          {table.visibleItems.map((account) => (
            <tr key={account.id} className="border-b border-border/70 last:border-0">
              <td className="break-words py-4 pr-4 font-semibold text-primary">{account.name}</td>
              <td className="py-4 pr-4">
                <span className="capitalize">{account.isSuperAdmin ? "Super administrator" : account.role === "owner" ? "Administrator" : account.role}</span>
                {account.role === "owner" && !account.isSuperAdmin && (
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {account.permissions.map((permission) => managementPermissionOptions.find((item) => item.id === permission)?.label ?? permission).join(", ")}
                  </span>
                )}
              </td>
              <td className="space-y-1 py-4 pr-4">
                {account.email && <div className="break-all">{account.email}</div>}
                {account.phone && <div className="text-muted-foreground">{account.phone}</div>}
                {!account.email && !account.phone && "Not provided"}
              </td>
              <td className={`break-all py-4 pr-4 font-mono text-xs ${account.pin ? "font-bold text-primary" : "text-muted-foreground"}`}>
                {account.pin ?? (canManageAdminAccount(currentUser, account) ? "Not recoverable yet" : "Restricted")}
              </td>
              <td className="py-4">{accountActions(account)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      </>
      )}
      <AlertDialog
        open={Boolean(accountToDelete)}
        onOpenChange={(open) => {
          if (!open && !deleting) setAccountToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this portal account?</AlertDialogTitle>
            <AlertDialogDescription>
              {accountToDelete?.name}'s sign-in access will be removed. Driver profiles and existing project and invoice history will be kept. The last administrator account cannot be deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(event) => {
                event.preventDefault();
                if (!accountToDelete) return;
                setDeleting(true);
                void onDeleteAccount(accountToDelete)
                  .then((deleted) => {
                    if (deleted) setAccountToDelete(null);
                  })
                  .catch((error: unknown) => {
                    toast.error(error instanceof Error ? error.message : "The account could not be deleted.");
                  })
                  .finally(() => setDeleting(false));
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? "Deleting…" : "Delete account"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <EditAdminPermissionsDialog
        account={accountToEdit}
        actor={currentUser}
        onOpenChange={(open) => { if (!open) setAccountToEdit(null); }}
        onSave={onUpdateAdminPermissions}
      />
    </div>
  );
}

function EditAdminPermissionsDialog({
  account,
  actor,
  onOpenChange,
  onSave,
}: {
  account: ManagementAccount | null;
  actor: ManagementUser;
  onOpenChange: (open: boolean) => void;
  onSave: (accountId: string, permissions: ManagementPermission[]) => Promise<ManagementAccount | null>;
}) {
  const [permissions, setPermissions] = useState<ManagementPermission[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPermissions(account?.permissions ?? []);
  }, [account]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!account || permissions.length === 0) return;
    setSaving(true);
    try {
      const updated = await onSave(account.id, permissions);
      if (updated) onOpenChange(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={Boolean(account)} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Administrator permissions</DialogTitle>
          <DialogDescription>Choose what {account?.name} can access. Permissions outside your own access cannot be changed.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(event) => { void submit(event); }}>
          <div className="space-y-2">
            {managementPermissionOptions.map((option) => {
              const canChange = actor.isSuperAdmin || actor.permissions.includes(option.id);
              const checked = permissions.includes(option.id);
              return (
                <label key={option.id} className={`flex items-start gap-3 rounded-lg border border-border p-3 ${canChange ? "cursor-pointer" : "cursor-not-allowed opacity-60"}`}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!canChange}
                    onChange={() => setPermissions((current) => checked
                      ? current.filter((permission) => permission !== option.id)
                      : [...current, option.id])}
                    className="mt-0.5 h-4 w-4 accent-primary"
                  />
                  <span><span className="block text-sm font-semibold text-primary">{option.label}</span><span className="text-xs text-muted-foreground">{option.description}</span></span>
                </label>
              );
            })}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => onOpenChange(false)} className="rounded-lg border border-border px-3 py-2 text-sm font-semibold text-muted-foreground">Cancel</button>
            <button disabled={saving || permissions.length === 0} className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50">{saving ? "Saving…" : "Save access"}</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ManagementAuditLog() {
  const [events, setEvents] = useState<ManagementAuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function refresh() {
      try {
        const latest = await callPortal<ManagementAuditEvent[]>("list_audit_log");
        if (cancelled) return;
        setEvents(latest);
        setLoadError("");
      } catch (error) {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : "The audit log could not be loaded.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <section className="mt-6 border-t border-border pt-5">
      <div className="mb-3"><h3 className="font-bold text-primary">Recent activity</h3><p className="mt-0.5 text-xs text-muted-foreground">Latest account, fleet, project, invoice, and driver check-in actions.</p></div>
      {loadError ? (
        <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{loadError}</p>
      ) : loading ? (
        <p className="text-sm text-muted-foreground">Loading activity…</p>
      ) : events.length === 0 ? (
        <p className="rounded-lg bg-secondary/60 p-4 text-sm text-muted-foreground">No activity has been recorded yet.</p>
      ) : (
        <ol className="max-h-96 space-y-2 overflow-y-auto">
          {events.map((event) => (
            <li key={event.id} className="rounded-lg border border-border px-3 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm"><span className="font-semibold text-primary">{event.actorName}</span> {event.action} {event.entityType} <span className="font-semibold">{event.entityId}</span></p>
                <time className="text-[11px] text-muted-foreground">{new Date(event.createdAt).toLocaleString()}</time>
              </div>
              <p className="mt-1 break-words text-xs text-muted-foreground">{Object.entries(event.details).map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(", ") : String(value)}`).join(" · ")}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function CreateManagementAccountDialog({
  open,
  onOpenChange,
  actor,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actor: ManagementUser;
  onCreate: (values: { name: string; email: string; phone: string; role: ManagementRole; permissions?: ManagementPermission[] }) => Promise<ManagementAccount | null>;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<ManagementRole>("client");
  const [permissions, setPermissions] = useState<ManagementPermission[]>([]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const account = await onCreate({ name, email, phone, role, permissions });
    if (!account) return;
    setName("");
    setEmail("");
    setPhone("");
    setRole("client");
    setPermissions([]);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Create account</DialogTitle>
          <DialogDescription>A unique five-digit PIN will be generated after the account is saved. Administrators are not super administrators.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <div className="space-y-1.5">
            <Label htmlFor="account-name">Full name</Label>
            <Input id="account-name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="account-role">Account type</Label>
            <select id="account-role" value={role} onChange={(event) => setRole(event.target.value as ManagementRole)} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground">
              <option value="client">Client</option>
              <option value="driver">Driver</option>
              <option value="owner">Administrator</option>
            </select>
          </div>
          {role === "owner" && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold text-primary">Administrator access</legend>
              {managementPermissionOptions.map((option) => {
                const canGrant = actor.isSuperAdmin || actor.permissions.includes(option.id);
                const checked = permissions.includes(option.id);
                return (
                  <label key={option.id} className={`flex items-start gap-3 rounded-lg border border-border p-3 ${canGrant ? "cursor-pointer" : "cursor-not-allowed opacity-60"}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!canGrant}
                      onChange={() => setPermissions((current) => checked
                        ? current.filter((permission) => permission !== option.id)
                        : [...current, option.id])}
                      className="mt-0.5 h-4 w-4 accent-primary"
                    />
                    <span><span className="block text-sm font-semibold text-primary">{option.label}</span><span className="text-xs text-muted-foreground">{option.description}</span></span>
                  </label>
                );
              })}
              {permissions.length === 0 && <p className="text-xs text-destructive">Select at least one permission for this administrator.</p>}
            </fieldset>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="account-email">Contact email{role === "owner" ? " (optional)" : ""}</Label>
            <Input id="account-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required={role !== "owner"} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="account-phone">Phone (optional)</Label>
            <Input id="account-phone" type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} />
          </div>
          <button disabled={role === "owner" && permissions.length === 0} className="w-full rounded-lg bg-primary px-5 py-3 text-sm font-bold text-primary-foreground hover:bg-brand-red disabled:cursor-not-allowed disabled:opacity-50">Create account</button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function OwnerOverview({ data, canManageFleet, canManageProjects, canManageInvoices, onOpenMap, onAssign, onViewProject, onDeleteProject, onStatusChange }: {
  data: ManagementData;
  canManageFleet: boolean;
  canManageProjects: boolean;
  canManageInvoices: boolean;
  onOpenMap: () => void;
  onAssign: (job: FleetJob) => void;
  onViewProject: (job: FleetJob) => void;
  onDeleteProject: (job: FleetJob) => void;
  onStatusChange: (jobId: string, status: JobStatus) => void;
}) {
  const activeJobs = data.jobs.filter((job) => job.status !== "Delivered").length;
  const availableTrucks = data.trucks.filter((truck) => (
    truck.status === "Available" && !data.jobs.some((job) => job.truckId === truck.id && job.status !== "Delivered")
  )).length;
  const unpaid = data.invoices.filter((invoice) => invoice.status !== "Paid").length;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {canManageProjects && <StatCard label="Active projects" value={String(activeJobs)} icon={ListChecks} detail="Currently in progress or booked" />}
        {canManageFleet && <StatCard label="Available trucks" value={String(availableTrucks)} icon={Truck} detail={`Across ${data.trucks.length} vehicles`} />}
        {canManageFleet && <StatCard label="Drivers" value={String(data.drivers.length)} icon={Users} detail="In the operations roster" />}
        {canManageInvoices && <StatCard label="Open invoices" value={String(unpaid)} icon={Banknote} detail="Draft or awaiting payment" />}
      </div>
      <div className={`grid gap-5 ${canManageProjects && canManageFleet ? "xl:grid-cols-[1.4fr_0.8fr]" : ""}`}>
        {canManageProjects && (
          <section className="rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div><h2 className="font-bold text-primary">Recent projects</h2><p className="mt-1 text-sm text-muted-foreground">Assignments and delivery status.</p></div>
              {canManageFleet && <button onClick={onOpenMap} className="inline-flex items-center gap-1 text-sm font-bold text-primary hover:text-brand-red">View fleet map <ArrowRight className="h-4 w-4" /></button>}
            </div>
            <JobTable jobs={data.jobs} trucks={data.trucks} drivers={data.drivers} invoices={data.invoices} onAssign={onAssign} onView={onViewProject} onDelete={onDeleteProject} onStatusChange={onStatusChange} />
          </section>
        )}
        {canManageFleet && <section className="rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
          <div className="mb-4"><h2 className="font-bold text-primary">Fleet availability</h2><p className="mt-1 text-sm text-muted-foreground">Latest reported truck locations.</p></div>
          <div className="space-y-3">
            {data.trucks.slice(0, 4).map((truck) => (
              <div key={truck.id} className="flex items-center justify-between gap-3 rounded-xl bg-secondary/60 p-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-card text-primary"><Truck className="h-4 w-4" /></span>
                  <div className="min-w-0"><p className="truncate text-sm font-bold text-primary">{truck.registration}</p><p className="truncate text-xs text-muted-foreground">{truck.locationName}</p></div>
                </div>
                <StatusPill status={getTruckStatus(truck, data.jobs)} />
              </div>
            ))}
          </div>
        </section>}
      </div>
    </div>
  );
}

function getTruckStatus(truck: FleetTruck, jobs: FleetJob[]): TruckStatus {
  return jobs.some((job) => job.truckId === truck.id && job.status !== "Delivered") ? "On job" : truck.status;
}

function StatCard({ label, value, icon: Icon, detail }: { label: string; value: string; icon: typeof Truck; detail: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3"><p className="text-sm font-semibold text-muted-foreground">{label}</p><span className="grid h-9 w-9 place-items-center rounded-lg bg-secondary text-primary"><Icon className="h-4 w-4" /></span></div>
      <p className="mt-3 text-3xl font-extrabold text-primary">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

function JobTable({ jobs, trucks, drivers, invoices, onAssign, onView, onDelete, onStatusChange }: {
  jobs: FleetJob[];
  trucks: FleetTruck[];
  drivers: FleetDriver[];
  invoices: FleetInvoice[];
  onAssign: (job: FleetJob) => void;
  onView: (job: FleetJob) => void;
  onDelete: (job: FleetJob) => void;
  onStatusChange: (jobId: string, status: JobStatus) => void;
}) {
  const table = useTablePagination(
    jobs,
    (job) => {
      const truck = trucks.find((item) => item.id === job.truckId);
      const driver = drivers.find((item) => item.id === job.driverId);
      return `${job.id} ${job.trackingId ?? ""} ${job.clientName} ${job.origin} ${job.destination} ${job.cargo} ${truck?.registration ?? job.truckRegistration ?? ""} ${driver?.name ?? ""}`;
    },
    (job) => job.status,
  );

  if (jobs.length === 0) return <p className="rounded-xl bg-secondary/60 p-6 text-center text-sm text-muted-foreground">No projects yet. Create one to start assigning work.</p>;
  return (
    <div className="min-w-0">
      <TableControls
        id="projects"
        search={table.search}
        onSearchChange={table.setSearch}
        searchPlaceholder="Search ID, client, route, truck, or driver"
        filterLabel="Project status"
        filterValue={table.filter}
        onFilterChange={table.setFilter}
        filterOptions={[
          { value: "all", label: "All project statuses" },
          { value: "Booked", label: "Booked" },
          { value: "At pickup", label: "At pickup" },
          { value: "In transit", label: "In transit" },
          { value: "Delivered", label: "Delivered" },
        ]}
        page={table.page}
        pageCount={table.pageCount}
        totalCount={table.totalCount}
        onPageChange={table.setPage}
      />
      {table.totalCount === 0 ? (
        <p className="rounded-xl bg-secondary/60 p-6 text-center text-sm text-muted-foreground">No projects match your search and filter.</p>
      ) : (
      <>
      <div className="space-y-3 xl:hidden">
        {table.visibleItems.map((job) => {
          const truck = trucks.find((item) => item.id === job.truckId);
          const driver = drivers.find((item) => item.id === job.driverId);
          const hasInvoices = invoices.some((invoice) => invoice.jobId === job.id);
          return (
            <article key={job.id} className="space-y-4 rounded-xl border border-border p-4">
              <div className="flex min-w-0 items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3>
                    <button type="button" onClick={() => onView(job)} aria-label={`View project ${job.id} details`} className="break-words text-left font-bold text-primary underline-offset-4 hover:underline">
                      {job.id}
                    </button>
                  </h3>
                  <p className="mt-1 break-all text-xs text-muted-foreground">Tracking: {job.trackingId ?? job.id}</p>
                  <p className="mt-1 break-words text-sm">{job.clientName}</p>
                </div>
                <select aria-label={`Update status for project ${job.id}`} value={job.status} onChange={(event) => onStatusChange(job.id, event.target.value as JobStatus)} className="max-w-32 rounded-full border border-input bg-background px-2 py-1.5 text-xs font-semibold">
                  <option value="Booked">Booked</option>
                  <option value="At pickup">At pickup</option>
                  <option value="In transit">In transit</option>
                  <option value="Delivered">Delivered</option>
                </select>
              </div>
              <div className="space-y-3 text-sm">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Route and cargo</p>
                  <p className="mt-1 break-words">{job.origin} to {job.destination}</p>
                  <p className="mt-0.5 break-words text-xs text-muted-foreground">{job.cargo}</p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Truck</p>
                    <p className="mt-1 break-words">{truck?.registration ?? job.truckRegistration ?? "Not assigned"}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Driver</p>
                    <p className="mt-1 break-words">{driver?.name ?? "Choose a driver"}</p>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => onAssign(job)} className="rounded-full border border-border px-2 py-2 text-xs font-bold text-primary hover:border-primary">
                  {truck && driver ? "Reassign" : "Assign"}
                </button>
                <button onClick={() => onDelete(job)} disabled={hasInvoices} title={hasInvoices ? "Delete linked invoices before deleting this project." : `Delete project ${job.id}`} aria-label={`Delete project ${job.id}`} className="inline-flex items-center justify-center gap-1 rounded-full border border-border px-2 py-2 text-xs font-bold text-destructive hover:border-destructive disabled:cursor-not-allowed disabled:opacity-40">
                  <Trash2 className="h-3.5 w-3.5" />Delete
                </button>
              </div>
              {hasInvoices && <p className="text-xs text-muted-foreground">Delete linked invoices before deleting this project.</p>}
            </article>
          );
        })}
      </div>
      <div className="hidden xl:block">
      <table className="w-full table-fixed text-left text-sm">
        <thead><tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground"><th className="pb-3 pr-4">Project</th><th className="pb-3 pr-4">Route</th><th className="pb-3 pr-4">Truck and driver</th><th className="pb-3 pr-4">Status</th><th className="pb-3">Action</th></tr></thead>
        <tbody>
          {table.visibleItems.map((job) => {
            const truck = trucks.find((item) => item.id === job.truckId);
            const driver = drivers.find((item) => item.id === job.driverId);
            const hasInvoices = invoices.some((invoice) => invoice.jobId === job.id);
            return (
              <tr key={job.id} className="border-b border-border/70 last:border-0">
                <td className="break-words py-4 pr-4"><button type="button" onClick={() => onView(job)} aria-label={`View project ${job.id} details`} className="break-all text-left font-bold text-primary underline-offset-4 hover:underline">{job.id}</button><p className="mt-0.5 break-all text-xs text-muted-foreground">Tracking: {job.trackingId ?? job.id}</p><p className="mt-0.5 break-words text-xs text-muted-foreground">{job.clientName}</p></td>
                <td className="break-words py-4 pr-4"><p>{job.origin} to {job.destination}</p><p className="mt-0.5 break-words text-xs text-muted-foreground">{job.cargo}</p></td>
                <td className="py-4 pr-4"><p>{truck?.registration ?? job.truckRegistration ?? "Not assigned"}</p><p className="mt-0.5 text-xs text-muted-foreground">{driver?.name ?? "Choose a driver"}</p></td>
                <td className="py-4 pr-4">
                  <select aria-label={`Update status for project ${job.id}`} value={job.status} onChange={(event) => onStatusChange(job.id, event.target.value as JobStatus)} className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-xs font-semibold">
                    <option value="Booked">Booked</option>
                    <option value="At pickup">At pickup</option>
                    <option value="In transit">In transit</option>
                    <option value="Delivered">Delivered</option>
                  </select>
                </td>
                <td className="py-4">
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => onAssign(job)} className="rounded-lg border border-border px-3 py-1.5 text-xs font-bold text-primary hover:border-primary">{truck && driver ? "Reassign" : "Assign"}</button>
                    <button onClick={() => onDelete(job)} disabled={hasInvoices} title={hasInvoices ? "Delete linked invoices before deleting this project." : `Delete project ${job.id}`} aria-label={`Delete project ${job.id}`} className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-bold text-destructive hover:border-destructive disabled:cursor-not-allowed disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" />Delete</button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      </>
      )}
    </div>
  );
}

function ProjectDetailsDialog({ job, trucks, drivers, invoices, onOpenChange }: {
  job: FleetJob | null;
  trucks: FleetTruck[];
  drivers: FleetDriver[];
  invoices: FleetInvoice[];
  onOpenChange: (open: boolean) => void;
}) {
  if (!job) return null;

  const truck = trucks.find((item) => item.id === job.truckId);
  const driver = drivers.find((item) => item.id === job.driverId);
  const projectInvoices = invoices.filter((invoice) => invoice.jobId === job.id);

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <DialogTitle>Project details</DialogTitle>
              <DialogDescription className="break-all">{job.id}</DialogDescription>
            </div>
            <StatusPill status={job.status} />
          </div>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <ProjectDetailItem label="Tracking number"><p className="break-all font-semibold">{job.trackingId ?? job.id}</p></ProjectDetailItem>
          <ProjectDetailItem label="Customer">
            <p className="font-semibold">{job.clientName}</p>
            <p className="mt-1 break-all text-xs text-muted-foreground">{job.clientEmail}</p>
          </ProjectDetailItem>
          <ProjectDetailItem label="Cargo"><p>{job.cargo}</p></ProjectDetailItem>
          <ProjectDetailItem label="Route"><p>{job.origin} to {job.destination}</p></ProjectDetailItem>
          <ProjectDetailItem label="Planned delivery"><p>{formatDate(job.deliveryDate)}</p></ProjectDetailItem>
          <ProjectDetailItem label="Truck">
            {truck ? (
              <>
                <p className="font-semibold">{truck.registration} · {truck.model}</p>
                <p className="mt-1 text-xs text-muted-foreground">{truck.locationName}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">Last check-in: {truck.lastCheckIn}</p>
              </>
            ) : <p>{job.truckRegistration ?? "Not assigned"}</p>}
          </ProjectDetailItem>
          <ProjectDetailItem label="Driver">
            {driver ? (
              <>
                <p className="font-semibold">{driver.name}</p>
                <p className="mt-1 break-all text-xs text-muted-foreground">{driver.email}</p>
                {driver.phone && <p className="mt-0.5 text-xs text-muted-foreground">{driver.phone}</p>}
              </>
            ) : <p>{job.driverId ? "Assigned driver details unavailable" : "Not assigned"}</p>}
          </ProjectDetailItem>
        </div>
        <section className="space-y-3">
          <h3 className="text-sm font-bold text-primary">Related invoices</h3>
          {projectInvoices.length ? projectInvoices.map((invoice) => (
            <article key={invoice.id} className="space-y-3 rounded-xl border border-border p-3">
              <div className="flex min-w-0 items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="break-words font-semibold text-primary">{invoice.id}</p>
                  <p className="mt-1 break-words text-sm">{invoice.description}</p>
                </div>
                <StatusPill status={invoice.status} />
              </div>
              <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <p>{formatMoney(invoice.amount, invoice.currency)}</p>
                <p>Due {formatDate(invoice.dueDate)}</p>
              </div>
            </article>
          )) : <p className="rounded-xl bg-secondary/60 p-4 text-sm text-muted-foreground">No invoices are linked to this project.</p>}
        </section>
      </DialogContent>
    </Dialog>
  );
}

function ProjectDetailItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl bg-secondary/60 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="mt-1 break-words text-sm text-primary">{children}</div>
    </div>
  );
}

function TruckManagementTable({ trucks, drivers, jobs, onEdit, onRemove }: {
  trucks: FleetTruck[];
  drivers: FleetDriver[];
  jobs: FleetJob[];
  onEdit: (truck: FleetTruck) => void;
  onRemove: (truck: FleetTruck) => void;
}) {
  const table = useTablePagination(
    trucks,
    (truck) => {
      const driver = drivers.find((item) => item.id === truck.driverId);
      const activeJob = jobs.find((job) => job.truckId === truck.id && job.status !== "Delivered");
      return `${truck.registration} ${truck.model} ${truck.locationName} ${truck.lastCheckIn} ${driver?.name ?? ""} ${activeJob?.id ?? ""}`;
    },
    (truck) => getTruckStatus(truck, jobs),
  );

  if (trucks.length === 0) {
    return <p className="rounded-xl bg-secondary/60 p-6 text-center text-sm text-muted-foreground">No trucks in your fleet yet. Add one to get started.</p>;
  }

  return (
    <div className="min-w-0">
      <TableControls
        id="trucks"
        search={table.search}
        onSearchChange={table.setSearch}
        searchPlaceholder="Search registration, vehicle, driver, or location"
        filterLabel="Truck status"
        filterValue={table.filter}
        onFilterChange={table.setFilter}
        filterOptions={[
          { value: "all", label: "All truck statuses" },
          { value: "Available", label: "Available" },
          { value: "On job", label: "On job" },
          { value: "Maintenance", label: "Maintenance" },
        ]}
        page={table.page}
        pageCount={table.pageCount}
        totalCount={table.totalCount}
        onPageChange={table.setPage}
      />
      {table.totalCount === 0 ? (
        <p className="rounded-xl bg-secondary/60 p-6 text-center text-sm text-muted-foreground">No trucks match your search and filter.</p>
      ) : (
      <>
      <div className="space-y-3 xl:hidden">
        {table.visibleItems.map((truck) => {
          const driver = drivers.find((item) => item.id === truck.driverId);
          const activeJob = jobs.find((job) => job.truckId === truck.id && job.status !== "Delivered");
          return (
            <article key={truck.id} className="space-y-4 rounded-xl border border-border p-4">
              <div className="flex min-w-0 items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="break-words font-bold text-primary">{truck.registration}</h3>
                  <p className="mt-1 break-words text-sm">{truck.model}</p>
                </div>
                <StatusPill status={getTruckStatus(truck, jobs)} />
              </div>
              <div className="grid gap-3 text-sm sm:grid-cols-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Driver</p>
                  <p className="mt-1 break-words">{driver?.name ?? "No driver assigned"}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Active project</p>
                  <p className="mt-1 break-words">{activeJob ? activeJob.id : "No active project"}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Last location</p>
                  <p className="mt-1 break-words">{truck.locationName}</p>
                  <p className="mt-0.5 break-words text-xs text-muted-foreground">{truck.lastCheckIn}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => onEdit(truck)} className="inline-flex items-center justify-center gap-1 rounded-full border border-border px-2.5 py-2 text-xs font-bold text-primary hover:border-primary" aria-label={`Edit ${truck.registration}`}>
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </button>
                <button onClick={() => onRemove(truck)} disabled={Boolean(activeJob)} title={activeJob ? "Reassign or complete the active project before removing this truck." : `Remove ${truck.registration}`} className="inline-flex items-center justify-center gap-1 rounded-full border border-border px-2.5 py-2 text-xs font-bold text-destructive hover:border-destructive disabled:cursor-not-allowed disabled:opacity-40" aria-label={`Remove ${truck.registration}`}>
                  <Trash2 className="h-3.5 w-3.5" /> Remove
                </button>
              </div>
            </article>
          );
        })}
      </div>
      <div className="hidden xl:block">
      <table className="w-full table-fixed text-left text-sm">
        <thead><tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground"><th className="pb-3 pr-4">Registration</th><th className="pb-3 pr-4">Vehicle</th><th className="pb-3 pr-4">Status</th><th className="pb-3 pr-4">Driver / project</th><th className="pb-3">Actions</th></tr></thead>
        <tbody>
          {table.visibleItems.map((truck) => {
            const driver = drivers.find((item) => item.id === truck.driverId);
            const activeJob = jobs.find((job) => job.truckId === truck.id && job.status !== "Delivered");
            return (
              <tr key={truck.id} className="border-b border-border/70 last:border-0">
                <td className="break-words py-4 pr-4"><p className="font-bold text-primary">{truck.registration}</p><p className="mt-0.5 break-words text-xs text-muted-foreground">{truck.locationName} · {truck.lastCheckIn}</p></td>
                <td className="break-words py-4 pr-4">{truck.model}</td>
                <td className="py-4 pr-4"><StatusPill status={getTruckStatus(truck, jobs)} /></td>
                <td className="py-4 pr-4"><p>{driver?.name ?? "No driver assigned"}</p><p className="mt-0.5 text-xs text-muted-foreground">{activeJob ? `Project ${activeJob.id}` : "No active project"}</p></td>
                <td className="py-4">
                  <div className="flex items-center gap-2">
                    <button onClick={() => onEdit(truck)} className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-bold text-primary hover:border-primary" aria-label={`Edit ${truck.registration}`}><Pencil className="h-3.5 w-3.5" /> Edit</button>
                    <button onClick={() => onRemove(truck)} disabled={Boolean(activeJob)} title={activeJob ? "Reassign or complete the active project before removing this truck." : `Remove ${truck.registration}`} className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-bold text-destructive hover:border-destructive disabled:cursor-not-allowed disabled:opacity-40" aria-label={`Remove ${truck.registration}`}><Trash2 className="h-3.5 w-3.5" /> Remove</button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      </>
      )}
    </div>
  );
}

function TruckFormDialog({ open, onOpenChange, truck, status, statusLocked, onSave }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  truck: FleetTruck | null;
  status: TruckStatus;
  statusLocked: boolean;
  onSave: (values: { registration: string; model: string; status: TruckStatus }) => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const requestedStatus = String(form.get("status"));
    const selectedStatus = statusLocked && truck
      ? status
      : requestedStatus === "Maintenance" ? "Maintenance" : "Available";
    onSave({
      registration: String(form.get("registration")),
      model: String(form.get("model")),
      status: selectedStatus,
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{truck ? "Edit truck" : "Add a truck"}</DialogTitle>
          <DialogDescription>{truck ? "Update this vehicle's fleet details." : "Add a vehicle to your fleet. Its map location will appear after the first driver check-in."}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <FormField id="truck-registration" label="Registration">
            <Input id="truck-registration" name="registration" required defaultValue={truck?.registration ?? ""} placeholder="ABC 1234" />
          </FormField>
          <FormField id="truck-model" label="Make and model">
            <Input id="truck-model" name="model" required defaultValue={truck?.model ?? ""} placeholder="Mercedes Actros" />
          </FormField>
          <FormField id="truck-status" label="Status">
            <select id="truck-status" name="status" disabled={statusLocked} defaultValue={status} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-70">
              {statusLocked && truck ? (
                <option value={status}>{status}</option>
              ) : (
                <>
                  <option value="Available">Available</option>
                  <option value="Maintenance">Maintenance</option>
                </>
              )}
            </select>
          </FormField>
          {statusLocked && <p className="text-xs leading-5 text-muted-foreground">Status is locked while this truck is assigned to an active project.</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => onOpenChange(false)} className="rounded-lg border border-border px-4 py-2 text-sm font-semibold">Cancel</button>
            <button className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-primary-foreground">{truck ? "Save changes" : "Add truck"}</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FleetMap({ trucks, drivers, selectedTruckId, onSelect }: { trucks: FleetTruck[]; drivers: FleetDriver[]; selectedTruckId: string | null; onSelect: (id: string) => void }) {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const markersRef = useRef<mapboxgl.Marker[]>([]);
  const hasFittedLocationsRef = useRef(false);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [mapError, setMapError] = useState("");
  const token = import.meta.env["VITE_MAPBOX_ACCESS_TOKEN"]?.trim();

  useEffect(() => {
    if (!token || !mapContainer.current) return;
    setMapLoaded(false);
    setMapError("");
    mapboxgl.accessToken = token;
    let map: mapboxgl.Map;
    try {
      map = new mapboxgl.Map({
        container: mapContainer.current,
        style: "mapbox://styles/mapbox/light-v11",
        center: [31.0522, -17.8292],
        zoom: 5.2,
      });
    } catch (error) {
      const message = getSafeMapErrorMessage(error, token);
      setMapError(message);
      toast.error(`Mapbox could not load: ${message}`);
      return;
    }
    map.addControl(new mapboxgl.NavigationControl(), "top-right");
    mapRef.current = map;
    const resizeObserver = typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(() => map.resize());
    if (mapContainer.current) resizeObserver?.observe(mapContainer.current);
    let reportedMapError = false;
    map.once("load", () => {
      map.resize();
      setMapLoaded(true);
      setMapError("");
    });
    map.on("error", (event) => {
      if (reportedMapError) return;
      reportedMapError = true;
      const safeMessage = getSafeMapErrorMessage(event.error, token);
      setMapError(safeMessage);
      toast.error(`Mapbox could not load: ${safeMessage}`);
    });
    return () => {
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current = [];
      resizeObserver?.disconnect();
      mapRef.current = null;
      map.remove();
    };
  }, [token]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markersRef.current.forEach((marker) => marker.remove());
    const locatedTrucks = trucks.filter((truck): truck is FleetTruck & { latitude: number; longitude: number } => (
      truck.latitude !== null && truck.longitude !== null
      && Number.isFinite(truck.latitude) && Number.isFinite(truck.longitude)
    ));
    markersRef.current = locatedTrucks.map((truck) => {
        const driver = drivers.find((item) => item.id === truck.driverId);
        const element = document.createElement("button");
        element.type = "button";
        element.className = "fleet-map-marker";
        element.textContent = driver
          ? driver.name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase()
          : "T";
        element.setAttribute("aria-label", `${driver?.name ?? "Unassigned driver"}, ${truck.registration}, ${truck.locationName}`);
        element.addEventListener("click", () => onSelect(truck.id));
        const popup = new mapboxgl.Popup({ offset: 18 }).setText(
          [driver?.name, truck.registration, truck.locationName].filter(Boolean).join(" · "),
        );
        return new mapboxgl.Marker(element).setLngLat([truck.longitude, truck.latitude]).setPopup(popup).addTo(map);
      });
    if (mapLoaded && locatedTrucks.length > 0 && !hasFittedLocationsRef.current) {
      const bounds = new mapboxgl.LngLatBounds();
      locatedTrucks.forEach((truck) => bounds.extend([truck.longitude, truck.latitude]));
      map.fitBounds(bounds, { padding: 64, maxZoom: 8, duration: 0 });
      hasFittedLocationsRef.current = true;
    }
  }, [drivers, mapLoaded, onSelect, trucks]);

  useEffect(() => {
    if (!selectedTruckId) return;
    const selectedTruck = trucks.find((truck) => truck.id === selectedTruckId);
    if (selectedTruck?.latitude !== null && selectedTruck?.latitude !== undefined
      && selectedTruck.longitude !== null && selectedTruck.longitude !== undefined) {
      mapRef.current?.flyTo({ center: [selectedTruck.longitude, selectedTruck.latitude], zoom: Math.max(mapRef.current.getZoom(), 7) });
    }
  }, [selectedTruckId, trucks]);

  return (
    <section className="absolute inset-0 overflow-hidden bg-secondary">
      {token ? (
        <div ref={mapContainer} className="absolute inset-0" />
      ) : (
        <div className="absolute inset-0 grid place-items-center bg-secondary px-5 text-center">
          <div className="max-w-md rounded-2xl border border-border bg-card p-6 shadow-sm">
            <MapPin className="mx-auto h-8 w-8 text-primary" />
            <h2 className="mt-3 font-bold text-primary">Mapbox is not configured</h2>
            <p className="mt-2 text-sm text-muted-foreground">Add VITE_MAPBOX_ACCESS_TOKEN to .env and restart the app to show live truck locations.</p>
          </div>
        </div>
      )}
      <div className="absolute left-4 top-4 rounded-xl border border-border bg-card/95 px-4 py-3 shadow-sm backdrop-blur">
        <p className="font-bold text-primary">Live fleet map</p>
        <p className="mt-1 text-xs text-muted-foreground">{trucks.length} vehicles · {trucks.filter((truck) => truck.latitude !== null && truck.longitude !== null).length} reporting locations</p>
        {token && (
          <div className={`mt-2 text-xs ${mapError ? "text-destructive" : "text-muted-foreground"}`}>
            <p role={mapError ? "alert" : "status"}>{mapError ? `Mapbox error: ${mapError}` : mapLoaded ? "Map loaded." : "Loading map…"}</p>
            {mapError && <p className="mt-1 max-w-xs">Check token permissions or URL restrictions, network access, and browser WebGL support.</p>}
          </div>
        )}
      </div>
    </section>
  );
}

function getSafeMapErrorMessage(error: unknown, token: string) {
  const message = error instanceof Error ? error.message : "Mapbox returned an unknown error.";
  return message
    .replace(token, "[redacted]")
    .replace(/access_token=[^\s&]+/gi, "access_token=[redacted]")
    .slice(0, 200);
}

function TruckList({ trucks, drivers, jobs, selectedTruckId, onSelect }: { trucks: FleetTruck[]; drivers: FleetDriver[]; jobs: FleetJob[]; selectedTruckId: string | null; onSelect: (id: string) => void }) {
  const selectedTruck = trucks.find((truck) => truck.id === selectedTruckId);
  return (
    <aside className="absolute bottom-20 right-3 z-10 max-h-[58%] w-[min(22rem,calc(100%-1.5rem))] overflow-y-auto rounded-2xl border border-border bg-card/95 p-3 shadow-lg backdrop-blur md:bottom-4 md:right-4 md:max-h-[70%] md:p-4">
      <h2 className="font-bold text-primary">Fleet roster</h2>
      <p className="mt-1 text-xs text-muted-foreground">Select a vehicle to focus its location.</p>
      <div className="mt-3 space-y-2">
        {trucks.length === 0 && <p className="rounded-lg bg-secondary/60 p-3 text-xs text-muted-foreground">No trucks have been added to the fleet.</p>}
        {trucks.map((truck) => {
          const driver = drivers.find((item) => item.id === truck.driverId);
          return (
            <button key={truck.id} onClick={() => onSelect(truck.id)} className={`w-full rounded-xl p-3 text-left transition-colors ${selectedTruckId === truck.id ? "bg-secondary/70 ring-1 ring-primary/40" : "hover:bg-secondary/50"}`}>
              <span className="flex items-center justify-between gap-2"><span className="font-bold text-primary">{truck.registration}</span><StatusPill status={getTruckStatus(truck, jobs)} /></span>
              <span className="mt-1 block text-xs text-muted-foreground">{truck.model} · {truck.locationName}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{driver?.name ?? "No driver assigned"}</span>
            </button>
          );
        })}
      </div>
      {selectedTruck && (
        <div className="mt-4 rounded-xl bg-primary p-4 text-primary-foreground">
          <p className="text-xs uppercase tracking-wide text-primary-foreground/65">Last check-in</p>
          <p className="mt-1 font-bold">{selectedTruck.lastCheckIn}</p>
          <p className="mt-1 text-xs text-primary-foreground/70">{selectedTruck.locationName}</p>
        </div>
      )}
    </aside>
  );
}

function CreateJobDialog({ open, onOpenChange, onCreate }: { open: boolean; onOpenChange: (open: boolean) => void; onCreate: (job: Omit<FleetJob, "id" | "status" | "truckId" | "driverId">) => void }) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onCreate({
      clientName: String(form.get("clientName")).trim(),
      clientEmail: String(form.get("clientEmail")).trim().toLowerCase(),
      cargo: String(form.get("cargo")).trim(),
      origin: String(form.get("origin")).trim(),
      destination: String(form.get("destination")).trim(),
      deliveryDate: String(form.get("deliveryDate")),
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>New project</DialogTitle><DialogDescription>Add the customer and delivery details, then assign a vehicle and driver.</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <FormField id="job-client" label="Client name"><Input id="job-client" name="clientName" required /></FormField>
          <FormField id="job-email" label="Client email"><Input id="job-email" name="clientEmail" type="email" required /></FormField>
          <FormField id="job-cargo" label="Cargo"><Input id="job-cargo" name="cargo" required /></FormField>
          <FormField id="job-delivery-date" label="Delivery date"><Input id="job-delivery-date" name="deliveryDate" type="date" required /></FormField>
          <FormField id="job-origin" label="Origin"><Input id="job-origin" name="origin" required /></FormField>
          <FormField id="job-destination" label="Destination"><Input id="job-destination" name="destination" required /></FormField>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={() => onOpenChange(false)} className="rounded-lg border border-border px-4 py-2 text-sm font-semibold">Cancel</button>
            <button className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-primary-foreground">Create project</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AssignmentDialog({ open, onOpenChange, job, trucks, drivers, jobs, onAssign }: { open: boolean; onOpenChange: (open: boolean) => void; job: FleetJob | null; trucks: FleetTruck[]; drivers: FleetDriver[]; jobs: FleetJob[]; onAssign: (jobId: string, truckId: string, driverId: string) => void }) {
  if (!job) return null;
  const jobId = job.id;
  const assignedTruckIds = jobs.filter((item) => item.id !== job.id && item.status !== "Delivered").map((item) => item.truckId);
  const availableTrucks = trucks.filter((truck) => (
    (truck.status === "Available" && !assignedTruckIds.includes(truck.id))
    || truck.id === job.truckId
  ));
  const assignedDriverIds = jobs.filter((item) => item.id !== job.id && item.status !== "Delivered").map((item) => item.driverId);
  const availableDrivers = drivers.filter((driver) => !assignedDriverIds.includes(driver.id) || driver.id === job.driverId);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const truckId = String(form.get("truckId"));
    const driverId = String(form.get("driverId"));
    if (!truckId || !driverId) {
      toast.error("Select both a truck and a driver.");
      return;
    }
    onAssign(jobId, truckId, driverId);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Assign {job.id}</DialogTitle><DialogDescription>{job.origin} to {job.destination} for {job.clientName}</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <FormField id="assign-truck" label="Available truck">
            <select id="assign-truck" name="truckId" required defaultValue={job.truckId ?? ""} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
              <option value="" disabled>Select a truck</option>
              {availableTrucks.map((truck) => <option key={truck.id} value={truck.id}>{truck.registration} · {truck.model}</option>)}
            </select>
          </FormField>
          <FormField id="assign-driver" label="Available driver">
            <select id="assign-driver" name="driverId" required defaultValue={job.driverId ?? ""} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
              <option value="" disabled>Select a driver</option>
              {availableDrivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.name}</option>)}
            </select>
          </FormField>
          <div className="flex justify-end"><button className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-primary-foreground">Save assignment</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CreateInvoiceDialog({ open, onOpenChange, jobs, onCreate }: { open: boolean; onOpenChange: (open: boolean) => void; jobs: FleetJob[]; onCreate: (invoice: Omit<FleetInvoice, "id" | "clientName" | "clientEmail" | "issueDate" | "status">) => void }) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amount = Number(form.get("amount"));
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("Enter an invoice amount greater than zero.");
      return;
    }
    const currency = form.get("currency");
    onCreate({
      jobId: String(form.get("jobId")),
      description: String(form.get("description")).trim(),
      amount,
      currency: currency === "ZAR" || currency === "ZWG" ? currency : "USD",
      dueDate: String(form.get("dueDate")),
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Create invoice</DialogTitle><DialogDescription>Link the invoice to a project and set the service and amount.</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <FormField id="invoice-job" label="Project">
            <select id="invoice-job" name="jobId" required defaultValue="" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
              <option value="" disabled>Select a project</option>
              {jobs.map((job) => <option key={job.id} value={job.id}>{job.id} · {job.clientName}</option>)}
            </select>
          </FormField>
          <FormField id="invoice-description" label="Description"><Input id="invoice-description" name="description" required placeholder="Freight service" /></FormField>
          <div className="grid grid-cols-2 gap-4">
            <FormField id="invoice-amount" label="Amount"><Input id="invoice-amount" name="amount" type="number" min="0.01" step="0.01" required /></FormField>
            <FormField id="invoice-currency" label="Currency">
              <select id="invoice-currency" name="currency" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="USD">USD</option><option value="ZAR">ZAR</option><option value="ZWG">ZiG (ZWG)</option></select>
            </FormField>
          </div>
          <FormField id="invoice-due" label="Due date"><Input id="invoice-due" name="dueDate" type="date" required /></FormField>
          <div className="flex justify-end"><button className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-primary-foreground">Create invoice</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FormField({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return <div className="space-y-1.5"><Label htmlFor={id}>{label}</Label>{children}</div>;
}

function InvoiceTable({
  invoices,
  onPrint,
  onDelete,
  onStatusChange,
}: {
  invoices: FleetInvoice[];
  onPrint: (invoice: FleetInvoice) => void;
  onDelete?: (invoice: FleetInvoice) => void;
  onStatusChange?: (invoiceId: string, status: InvoiceStatus) => void;
}) {
  const table = useTablePagination(
    invoices,
    (invoice) => `${invoice.id} ${invoice.clientName} ${invoice.jobId} ${formatMoney(invoice.amount, invoice.currency)}`,
    (invoice) => invoice.status,
  );
  const [invoiceToDelete, setInvoiceToDelete] = useState<FleetInvoice | null>(null);

  if (invoices.length === 0) return <p className="rounded-xl bg-secondary/60 p-6 text-center text-sm text-muted-foreground">No invoices yet.</p>;

  function statusControl(invoice: FleetInvoice) {
    if (!onStatusChange) return <StatusPill status={invoice.status} />;
    return (
      <select
        aria-label={`Update status for invoice ${invoice.id}`}
        value={invoice.status}
        onChange={(event) => onStatusChange(invoice.id, event.target.value as InvoiceStatus)}
        className="rounded-md border border-input bg-background px-2 py-1.5 text-xs font-semibold"
      >
        <option value="Draft">Draft</option>
        <option value="Sent">Sent</option>
        <option value="Paid">Paid</option>
      </select>
    );
  }

  function deleteAction(invoice: FleetInvoice) {
    if (!onDelete) return null;
    return (
      <button
        type="button"
        onClick={() => setInvoiceToDelete(invoice)}
        aria-label={`Delete invoice ${invoice.id}`}
        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-destructive hover:border-destructive"
      >
        <Trash2 className="h-3.5 w-3.5" />Delete
      </button>
    );
  }

  return (
    <div className="min-w-0">
      <TableControls
        id="invoices"
        search={table.search}
        onSearchChange={table.setSearch}
        searchPlaceholder="Search invoice, client, project, or amount"
        filterLabel="Invoice status"
        filterValue={table.filter}
        onFilterChange={table.setFilter}
        filterOptions={[
          { value: "all", label: "All invoice statuses" },
          { value: "Draft", label: "Draft" },
          { value: "Sent", label: "Sent" },
          { value: "Paid", label: "Paid" },
        ]}
        page={table.page}
        pageCount={table.pageCount}
        totalCount={table.totalCount}
        onPageChange={table.setPage}
      />
      {table.totalCount === 0 ? (
        <p className="rounded-xl bg-secondary/60 p-6 text-center text-sm text-muted-foreground">No invoices match your search and filter.</p>
      ) : (
      <>
      <div className="space-y-2 xl:hidden">
        {table.visibleItems.map((invoice) => (
          <article key={invoice.id} className="space-y-3 rounded-lg border border-border p-3">
            <div className="flex min-w-0 items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="break-words text-sm font-bold text-primary">{invoice.id}</h3>
                <p className="mt-0.5 break-words text-xs">{invoice.clientName}</p>
              </div>
              {statusControl(invoice)}
            </div>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Project</p>
                <p className="mt-0.5 break-words text-xs">{invoice.jobId}</p>
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Amount</p>
                <p className="mt-0.5 break-words text-xs font-semibold">{formatMoney(invoice.amount, invoice.currency)}</p>
              </div>
            </div>
            <button onClick={() => onPrint(invoice)} className="inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-bold text-primary hover:border-primary">
              <Download className="h-3.5 w-3.5" /> Save PDF
            </button>
            {deleteAction(invoice)}
          </article>
        ))}
      </div>
      <div className="hidden xl:block">
      <table className="w-full table-fixed text-left text-sm">
        <thead><tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground"><th className="pb-3 pr-4">Invoice</th><th className="pb-3 pr-4">Client</th><th className="pb-3 pr-4">Project</th><th className="pb-3 pr-4">Amount</th><th className="pb-3 pr-4">Status</th><th className="pb-3">{onDelete ? "Actions" : "Document"}</th></tr></thead>
        <tbody>
          {table.visibleItems.map((invoice) => (
            <tr key={invoice.id} className="border-b border-border/70 last:border-0">
              <td className="break-all py-4 pr-4 font-bold text-primary">{invoice.id}</td>
              <td className="break-words py-4 pr-4">{invoice.clientName}</td>
              <td className="break-all py-4 pr-4">{invoice.jobId}</td>
              <td className="py-4 pr-4 font-semibold">{formatMoney(invoice.amount, invoice.currency)}</td>
              <td className="py-4 pr-4">{statusControl(invoice)}</td>
              <td className="py-4">
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => onPrint(invoice)} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-bold text-primary hover:border-primary"><Download className="h-3.5 w-3.5" /> Save PDF</button>
                  {deleteAction(invoice)}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      </>
      )}
      {onDelete && (
        <AlertDialog open={Boolean(invoiceToDelete)} onOpenChange={(open) => { if (!open) setInvoiceToDelete(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this invoice?</AlertDialogTitle>
              <AlertDialogDescription>
                Invoice {invoiceToDelete?.id} will be permanently removed from the portal. This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={(event) => {
                  event.preventDefault();
                  if (invoiceToDelete) onDelete(invoiceToDelete);
                  setInvoiceToDelete(null);
                }}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                Delete invoice
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}

function DriverPortal({ user, data, onLogout, onCheckIn }: { user: ManagementUser; data: ManagementData; onLogout: () => void; onCheckIn: (latitude: number, longitude: number) => Promise<void> }) {
  const driver = data.drivers.find((item) => item.id === user.driverId);
  const truck = data.trucks.find((item) => item.driverId === user.driverId);
  const job = data.jobs.find((item) => item.driverId === user.driverId && item.status !== "Delivered");

  function checkIn() {
    if (!navigator.geolocation) {
      toast.error("This browser cannot share a location. Check your device location settings.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        void onCheckIn(position.coords.latitude, position.coords.longitude)
          .then(() => toast.success("Your location was sent to operations."))
          .catch((error: unknown) => toast.error(error instanceof Error ? error.message : "The location could not be sent."));
      },
      () => toast.error("Location was not shared. Allow location access and try again."),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  }

  return (
    <PortalFrame title="Driver workspace" name={driver?.name ?? user.name} email={user.email} accountId={user.accountId ?? ""} onLogout={onLogout} role="Driver">
      {job ? (
        <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <section id="active-job" className="scroll-mt-24 rounded-xl border border-border bg-card p-4 shadow-sm md:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><p className="text-[11px] font-bold uppercase tracking-wide text-brand-red">Active job</p><h2 className="mt-1 text-xl font-extrabold text-primary">{job.id}</h2><p className="mt-0.5 text-sm text-muted-foreground">{job.clientName}</p></div>
              <StatusPill status={job.status} />
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <DetailCard icon={MapPin} label="Collection" value={job.origin} />
              <DetailCard icon={Navigation} label="Delivery" value={job.destination} />
              <DetailCard icon={PackageSearch} label="Cargo" value={job.cargo} />
              <DetailCard icon={CalendarDays} label="Delivery date" value={formatDate(job.deliveryDate)} />
            </div>
            <div className="mt-4 rounded-lg bg-secondary/70 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Vehicle</p>
              <p className="mt-0.5 text-sm font-bold text-primary">{truck ? `${truck.model} · ${truck.registration}` : "No truck assigned"}</p>
            </div>
            <button onClick={checkIn} disabled={!truck} className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-brand-red px-4 py-2 font-display text-xs font-bold uppercase text-brand-red-foreground disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"><MapPin className="h-4 w-4" /> Check in</button>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">Share your device location with operations. Allow location access when prompted.</p>
          </section>
          <section id="latest-check-in" className="scroll-mt-24 rounded-xl border border-border bg-card p-4 shadow-sm">
            <div className="flex items-center gap-2.5"><span className="grid h-9 w-9 place-items-center rounded-lg bg-secondary text-primary"><Clock className="h-4 w-4" /></span><div><h2 className="text-sm font-bold text-primary">Latest check-in</h2><p className="text-xs text-muted-foreground">Location saved for operations</p></div></div>
            <p className="mt-4 text-xl font-extrabold text-primary">{truck?.locationName ?? "Not available"}</p>
            <p className="mt-1 text-xs text-muted-foreground">{truck?.lastCheckIn ?? "No check-in received"}</p>
            <div className="mt-4 rounded-lg bg-secondary/60 p-3 text-xs text-muted-foreground">Your dispatcher can see the latest location on the fleet map.</div>
          </section>
        </div>
      ) : (
        <section id="active-job" className="rounded-xl border border-border bg-card p-5 text-center shadow-sm">
          <CheckCircle2 className="mx-auto h-8 w-8 text-primary" />
          <h2 className="mt-3 text-lg font-bold text-primary">No active job assigned</h2>
          <p className="mt-1 text-sm text-muted-foreground">Your next project will appear here once operations assigns it.</p>
          {truck && (
            <div id="latest-check-in" className="mx-auto mt-4 flex max-w-md flex-col items-center gap-2 border-t border-border pt-4 sm:flex-row sm:justify-between">
              <p className="text-xs text-muted-foreground">You can still share your location for {truck.registration}.</p>
              <button onClick={checkIn} className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg bg-brand-red px-3 py-1.5 text-xs font-bold text-brand-red-foreground"><MapPin className="h-3.5 w-3.5" /> Check in</button>
            </div>
          )}
        </section>
      )}
    </PortalFrame>
  );
}

function ClientPortal({ user, data, onLogout, onPrintInvoice }: { user: ManagementUser; data: ManagementData; onLogout: () => void; onPrintInvoice: (invoice: FleetInvoice) => void }) {
  const clientEmail = user.clientEmail ?? user.email;
  const jobs = data.jobs.filter((job) => job.clientEmail.toLowerCase() === clientEmail.toLowerCase());
  const invoices = data.invoices.filter((invoice) => invoice.clientEmail.toLowerCase() === clientEmail.toLowerCase());
  return (
    <PortalFrame title="Client portal" name={user.name} email={user.email} accountId={user.accountId ?? ""} onLogout={onLogout} role="Client">
      <div className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
        <section id="client-deliveries" className="rounded-xl border border-border bg-card p-4 shadow-sm md:p-5">
          <div className="mb-4"><h2 className="text-base font-bold text-primary">My deliveries</h2><p className="mt-0.5 text-xs text-muted-foreground">Current job status and planned delivery.</p></div>
          {jobs.length ? (
            <div className="space-y-3">
              {jobs.map((job) => (
                <article key={job.id} className="rounded-lg border border-border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-bold text-primary">{job.id}</p><p className="mt-1 text-xs text-muted-foreground">Tracking number: {job.trackingId ?? "Ask your dispatcher for your tracking number"}</p><p className="mt-1 text-xs text-muted-foreground">{job.cargo}</p></div><StatusPill status={job.status} /></div>
                  <div className="mt-3 flex items-center gap-2 text-sm"><span>{job.origin}</span><ArrowRight className="h-4 w-4 shrink-0 text-brand-red" /><span>{job.destination}</span></div>
                  <p className="mt-2 text-xs text-muted-foreground">Planned delivery: {formatDate(job.deliveryDate)}</p>
                </article>
              ))}
            </div>
          ) : <p className="rounded-lg bg-secondary/60 p-4 text-center text-sm text-muted-foreground">No projects are linked to this account.</p>}
        </section>
        <section id="client-invoices" className="rounded-xl border border-border bg-card p-4 shadow-sm md:p-5">
          <div className="mb-4"><h2 className="text-base font-bold text-primary">My invoices</h2><p className="mt-0.5 text-xs text-muted-foreground">View and save invoice PDFs.</p></div>
          {invoices.length ? <InvoiceTable invoices={invoices} onPrint={onPrintInvoice} /> : <p className="rounded-lg bg-secondary/60 p-4 text-center text-sm text-muted-foreground">No invoices are available yet.</p>}
        </section>
      </div>
    </PortalFrame>
  );
}

function PortalFrame({ title, name, email, accountId, onLogout, role, children }: { title: string; name: string; email: string; accountId: string; onLogout: () => void; role: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-secondary/50 px-3 py-4 pb-20 sm:px-4 md:py-5">
      <div className="mx-auto max-w-6xl">
        <header className="sticky top-0 z-30 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/95 px-3 py-2.5 shadow-sm backdrop-blur sm:px-4">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-primary text-primary-foreground">{role === "Driver" ? <Truck className="h-4 w-4" /> : <Building2 className="h-4 w-4" />}</span>
            <div><p className="text-[10px] font-bold uppercase tracking-wide text-brand-red">{role} access</p><h1 className="text-base font-extrabold text-primary">{title}</h1></div>
          </div>
          <div className="flex items-center gap-2.5">
            <NotificationCenter accountId={accountId} />
            <div className="hidden text-right sm:block"><p className="text-xs font-bold text-primary">{name}</p><p className="text-[11px] text-muted-foreground">{email}</p></div>
            <button onClick={onLogout} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-secondary"><LogOut className="h-3.5 w-3.5" /> Sign out</button>
          </div>
        </header>
        {children}
        <p className="mt-4 text-center text-[11px] text-muted-foreground">Changes are saved only in this browser.</p>
      </div>
      <nav aria-label={`${role} navigation`} className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-around border-t border-border bg-background/95 px-2 pb-[env(safe-area-inset-bottom)] pt-2 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur md:hidden">
        {role === "Driver" ? (
          <>
            <a href="#active-job" className="flex flex-col items-center gap-1 py-1 text-xs font-semibold text-muted-foreground"><Truck className="h-5 w-5" />Active job</a>
            <a href="#latest-check-in" className="flex flex-col items-center gap-1 py-1 text-xs font-semibold text-muted-foreground"><MapPin className="h-5 w-5" />Check-in</a>
          </>
        ) : (
          <>
            <a href="#client-deliveries" className="flex flex-col items-center gap-1 py-1 text-xs font-semibold text-muted-foreground"><PackageSearch className="h-5 w-5" />Deliveries</a>
            <a href="#client-invoices" className="flex flex-col items-center gap-1 py-1 text-xs font-semibold text-muted-foreground"><Receipt className="h-5 w-5" />Invoices</a>
          </>
        )}
        <button onClick={onLogout} className="flex flex-col items-center gap-1 py-1 text-xs font-semibold text-muted-foreground"><LogOut className="h-5 w-5" />Sign out</button>
      </nav>
    </div>
  );
}

function DetailCard({ icon: Icon, label, value }: { icon: typeof MapPin; label: string; value: string }) {
  return <div className="rounded-lg bg-secondary/60 p-3"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"><Icon className="h-3.5 w-3.5 text-brand-red" />{label}</div><p className="mt-1 text-sm font-bold text-primary">{value}</p></div>;
}

function StatusPill({ status }: { status: JobStatus | InvoiceStatus | TruckStatus }) {
  const style = status === "Paid" || status === "Delivered" || status === "Available"
    ? "bg-emerald-100 text-emerald-800"
    : status === "In transit" || status === "On job" || status === "Sent"
      ? "bg-blue-100 text-blue-800"
      : status === "Maintenance" || status === "Draft"
        ? "bg-amber-100 text-amber-900"
        : "bg-secondary text-secondary-foreground";
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${style}`}>{status}</span>;
}

function InvoicePrintLayer({ invoice }: { invoice: FleetInvoice | null }) {
  if (!invoice) return null;
  return (
    <article className="invoice-print hidden">
      <div className="flex items-start justify-between border-b border-slate-200 pb-8">
        <div><p className="text-2xl font-extrabold uppercase text-slate-900">Chirex Logistics</p><p className="mt-2 text-sm text-slate-500">Harare, Zimbabwe<br />info@chirexlogistics.com</p></div>
        <div className="text-right"><p className="text-sm font-bold uppercase tracking-widest text-slate-500">Invoice</p><p className="mt-2 text-2xl font-bold text-slate-900">{invoice.id}</p></div>
      </div>
      <div className="grid grid-cols-2 gap-8 py-8 text-sm">
        <div><p className="font-bold uppercase tracking-wide text-slate-500">Bill to</p><p className="mt-2 font-bold text-slate-900">{invoice.clientName}</p><p className="text-slate-600">{invoice.clientEmail}</p></div>
        <div className="text-right"><p><span className="text-slate-500">Issue date: </span>{formatDate(invoice.issueDate)}</p><p className="mt-1"><span className="text-slate-500">Due date: </span>{formatDate(invoice.dueDate)}</p><p className="mt-1"><span className="text-slate-500">Project: </span>{invoice.jobId}</p></div>
      </div>
      <table className="w-full border-collapse text-sm">
        <thead><tr className="border-y border-slate-200 text-left text-slate-500"><th className="py-3">Description</th><th className="py-3 text-right">Amount</th></tr></thead>
        <tbody><tr className="border-b border-slate-200"><td className="py-5 text-slate-800">{invoice.description}</td><td className="py-5 text-right font-semibold text-slate-900">{formatMoney(invoice.amount, invoice.currency)}</td></tr></tbody>
      </table>
      <div className="ml-auto mt-8 max-w-xs border-t border-slate-200 pt-4"><div className="flex justify-between text-base font-extrabold text-slate-900"><span>Total due</span><span>{formatMoney(invoice.amount, invoice.currency)}</span></div></div>
      <p className="mt-16 border-t border-slate-200 pt-5 text-center text-xs text-slate-500">Thank you for choosing Chirex Logistics.</p>
    </article>
  );
}

function formatMoney(amount: number, currency: FleetInvoice["currency"]) {
  return new Intl.NumberFormat("en", { style: "currency", currency, minimumFractionDigits: 2 }).format(amount);
}

function formatDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en", { year: "numeric", month: "short", day: "numeric" });
}

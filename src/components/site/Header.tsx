import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Menu, PackageSearch, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import logo from "@/assets/chirex_logistics_logo.png";
import { PinAccessPanel } from "@/components/management/PinAccessPanel";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { callPortal, clearManagementSession, readManagementSession } from "@/lib/management-accounts";
import type { ManagementAccount } from "@/lib/management-types";

export const nav = [
  { to: "/", label: "Home" },
  { to: "/about", label: "About" },
  { to: "/services", label: "Services" },
  { to: "/fleet", label: "Fleet" },
  { to: "/industries", label: "Industries" },
  { to: "/contact", label: "Contact Us" },
] as const;

export function Header() {
  const [open, setOpen] = useState(false);
  const [accountAccessOpen, setAccountAccessOpen] = useState(false);
  const [account, setAccount] = useState<ManagementAccount | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const isHome = useRouterState({ select: (r) => r.location.pathname === "/" });
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;
    if (!readManagementSession()) {
      setCheckingSession(false);
      return () => { cancelled = true; };
    }

    void callPortal<ManagementAccount>("session")
      .then((savedAccount) => {
        if (!cancelled) setAccount(savedAccount);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : "Your account session could not be restored.";
        if (message.includes("(HTTP 401)")) {
          clearManagementSession();
        } else {
          toast.error(message);
        }
      })
      .finally(() => {
        if (!cancelled) setCheckingSession(false);
      });

    return () => { cancelled = true; };
  }, []);

  function onAccountAccess(signedInAccount: ManagementAccount) {
    setAccount(signedInAccount);
    setCheckingSession(false);
    setAccountAccessOpen(false);
    void navigate({ to: "/management" });
  }

  function openAccountAccess() {
    if (account || (checkingSession && readManagementSession())) {
      void navigate({ to: "/management" });
      return;
    }
    setAccountAccessOpen(true);
  }

  return (
    <header className={isHome ? "absolute inset-x-0 top-full z-40 bg-transparent" : "sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur"}>
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3">
        <Link to="/" className="shrink-0" onClick={() => setOpen(false)}>
          <img src={logo} alt="Chirex Logistics" className={isHome ? "h-20 w-auto md:h-32" : "h-12 w-auto md:h-14"} />
        </Link>
        <div className="flex items-center gap-2 lg:flex-col lg:items-end lg:gap-2">
          <button type="button" onClick={openAccountAccess} className="hidden max-w-[14rem] items-center gap-2 truncate rounded-full border border-primary/20 bg-background/95 px-4 py-2 text-xs font-bold uppercase tracking-wide text-primary shadow-sm transition-colors hover:bg-brand-red hover:text-brand-red-foreground lg:inline-flex">
            <UserRound className="h-4 w-4" />
            {account?.name ?? "Account Access"}
          </button>
          <div className="flex items-center gap-2">
            <nav className="hidden items-stretch overflow-hidden rounded-full bg-primary shadow-md lg:flex">
              {nav.map((n) => (
                <Link key={n.to} to={n.to} activeOptions={{ exact: n.to === "/" }}
                  className="px-5 py-3 font-display text-xs font-bold uppercase tracking-wider text-primary-foreground transition-colors hover:bg-brand-red"
                  activeProps={{ className: "bg-brand-red" }}>
                  {n.label}
                </Link>
              ))}
              <Link to="/track" search={{ id: "" }} className="flex items-center gap-2 rounded-full border-l border-primary-foreground/20 bg-navy-deep px-5 py-3 font-display text-xs font-bold uppercase tracking-wider text-primary-foreground hover:bg-brand-red" activeProps={{ className: "bg-brand-red" }}>
                <PackageSearch className="h-4 w-4" /> Track Goods
              </Link>
            </nav>
            <button className="rounded-full bg-primary p-2 text-primary-foreground lg:hidden" onClick={() => setOpen(!open)} aria-label="Toggle menu">
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
      </div>
      {open && (
        <nav className="mx-4 overflow-hidden rounded-2xl bg-primary shadow-lg lg:hidden">
          {[...nav, { to: "/track", label: "Track Goods" } as const].map((n) => (
            <Link key={n.to} to={n.to} onClick={() => setOpen(false)} activeOptions={{ exact: n.to === "/" }}
              className="block border-b border-primary-foreground/10 px-5 py-3 font-display text-sm font-bold uppercase text-primary-foreground"
              activeProps={{ className: "bg-brand-red" }}>{n.label}</Link>
          ))}
          <Link to="/management" onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2 border-t border-primary-foreground/10 px-5 py-3 font-display text-sm font-bold uppercase text-primary-foreground">
            <UserRound className="h-4 w-4" />
            <span className="min-w-0 flex-1 truncate">{account?.name ?? "Account Access"}</span>
          </Link>
        </nav>
      )}
      <Dialog open={accountAccessOpen} onOpenChange={setAccountAccessOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogTitle className="sr-only">Account access</DialogTitle>
          <PinAccessPanel onSuccess={onAccountAccess} />
        </DialogContent>
      </Dialog>
    </header>
  );
}

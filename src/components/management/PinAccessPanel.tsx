import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, Delete } from "lucide-react";
import { toast } from "sonner";
import logo from "@/assets/chirex_logistics_logo.png";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { callPortal, isSupabaseConfigured, saveManagementSession } from "@/lib/management-accounts";
import type { ManagementAccount } from "@/lib/management-types";

export function PinAccessPanel({ onSuccess }: { onSuccess: (account: ManagementAccount) => void }) {
  const [hasAdmin, setHasAdmin] = useState<boolean | null>(null);
  const [loadError, setLoadError] = useState("");
  const [pin, setPin] = useState("");

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      setLoadError("Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to the .env file.");
      return;
    }
    void callPortal<{ hasAdmin: boolean }>("setup_status")
      .then(({ hasAdmin: configured }) => setHasAdmin(configured))
      .catch((error: unknown) => setLoadError(error instanceof Error ? error.message : "Account access could not be checked."));
  }, []);

  async function submitPin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^\d{5}$/.test(pin)) {
      toast.error("Enter your five-digit PIN.");
      return;
    }

    try {
      const { account, sessionToken } = await callPortal<{ account: ManagementAccount; sessionToken: string }>("login", { pin });
      saveManagementSession(sessionToken);
      onSuccess(account);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The PIN could not be verified.");
    }
  }

  if (loadError) {
    return <p role="alert" className="rounded-xl bg-destructive/10 p-4 text-sm text-destructive">{loadError}</p>;
  }
  if (hasAdmin === null) {
    return <p className="py-8 text-center text-sm text-muted-foreground">Loading account access…</p>;
  }
  if (!hasAdmin) {
    return (
      <div className="space-y-4 text-center">
        <img src={logo} alt="Chirex Logistics" className="mx-auto h-16 w-auto" />
        <h2 className="text-xl font-extrabold uppercase text-primary">Administrator setup required</h2>
        <p className="text-sm leading-6 text-muted-foreground">Run <code>supabase/first-admin.sql</code> in your Supabase SQL Editor to create the first administrator. Then refresh this page and sign in with the PIN you set there.</p>
      </div>
    );
  }

  return (
    <form className="space-y-5" onSubmit={submitPin}>
      <div className="text-center">
        <img src={logo} alt="Chirex Logistics" className="mx-auto h-16 w-auto" />
        <p className="mt-4 text-xs font-bold uppercase tracking-[0.18em] text-brand-red">Account access</p>
        <h2 className="mt-1 text-xl font-extrabold uppercase text-primary">Enter your PIN</h2>
        <p className="mt-2 text-sm text-muted-foreground">Use your five-digit account PIN to continue.</p>
      </div>
      <PinCodeInput value={pin} onChange={setPin} />
      <button className="w-full rounded-lg bg-brand-red px-5 py-3 font-display text-sm font-bold uppercase text-brand-red-foreground hover:opacity-90">Continue</button>
      <p className="text-center text-xs text-muted-foreground">Contact your administrator if you need an account or a new PIN.</p>
    </form>
  );
}

function PinCodeInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  function appendDigit(digit: string) {
    onChange(`${value}${digit}`.slice(0, 5));
  }

  return (
    <div>
      <div className="mx-auto flex max-w-[15rem] justify-center gap-3 md:hidden" aria-label={`${value.length} of 5 PIN digits entered`}>
        {Array.from({ length: 5 }, (_, index) => (
          <span key={index} className={`grid h-11 w-10 place-items-center rounded-lg border text-xl font-bold ${index < value.length ? "border-primary bg-primary/5 text-primary" : "border-border bg-background text-transparent"}`}>
            {index < value.length ? "•" : "0"}
          </span>
        ))}
      </div>
      <Input
        aria-label="Five-digit PIN"
        autoComplete="one-time-code"
        className="hidden text-center font-mono text-2xl tracking-[0.4em] md:block"
        inputMode="numeric"
        maxLength={5}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, "").slice(0, 5))}
        pattern="[0-9]{5}"
        type="password"
        value={value}
      />
      <div className="mx-auto mt-4 grid max-w-[15rem] grid-cols-3 gap-2 md:hidden">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "clear", "0", "back"].map((key) => (
          <button
            key={key}
            type="button"
            aria-label={key === "clear" ? "Clear PIN" : key === "back" ? "Delete last digit" : `Enter ${key}`}
            onClick={() => key === "clear" ? onChange("") : key === "back" ? onChange(value.slice(0, -1)) : appendDigit(key)}
            className="grid h-12 place-items-center rounded-xl border border-border bg-background text-lg font-bold text-primary shadow-sm active:bg-secondary"
          >
            {key === "clear" ? <ArrowLeft className="h-4 w-4" /> : key === "back" ? <Delete className="h-4 w-4" /> : key}
          </button>
        ))}
      </div>
    </div>
  );
}

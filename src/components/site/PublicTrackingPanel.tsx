import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Check, Circle, Search } from "lucide-react";
import { lookupPublicTracking } from "@/lib/management-accounts";
import type { PublicTrackingResult } from "@/lib/management-types";

const trackingSteps = ["Booked", "At pickup", "In transit", "Delivered"] as const;

export function PublicTrackingPanel({ initialTrackingId = "" }: { initialTrackingId?: string }) {
  const [trackingId, setTrackingId] = useState(initialTrackingId);
  const [shipment, setShipment] = useState<PublicTrackingResult | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const search = useCallback(async (value: string) => {
    const currentRequest = ++requestId.current;
    const normalized = value.trim().replace(/\s+/g, "").toUpperCase();
    setTrackingId(normalized);
    setShipment(null);
    setHasSearched(true);
    setError("");

    if (!normalized) {
      setError("Enter the tracking number provided by Chirex Logistics.");
      return;
    }

    setLoading(true);
    try {
      const result = await lookupPublicTracking(normalized);
      if (currentRequest === requestId.current) setShipment(result);
    } catch (cause) {
      if (currentRequest === requestId.current) {
        setError(cause instanceof Error ? cause.message : "Tracking progress could not be loaded.");
      }
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialTrackingId) void search(initialTrackingId);
  }, [initialTrackingId, search]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void search(trackingId);
  }

  const activeStep = shipment ? trackingSteps.indexOf(shipment.status) : -1;

  return (
    <div className="space-y-6">
      <form
        onSubmit={submit}
        className="flex w-full gap-2 rounded-full bg-card p-1.5 shadow-md ring-1 ring-border"
      >
        <input
          aria-label="Tracking number"
          autoComplete="off"
          className="min-w-0 flex-1 bg-transparent px-4 py-2 text-sm outline-hidden"
          onChange={(event) => setTrackingId(event.target.value)}
          placeholder="Enter your tracking number"
          value={trackingId}
        />
        <button
          className="inline-flex shrink-0 items-center gap-2 rounded-full bg-primary px-5 py-3 font-display text-xs font-bold uppercase text-primary-foreground hover:bg-brand-red disabled:cursor-wait disabled:opacity-70"
          disabled={loading}
          type="submit"
        >
          <Search className="h-4 w-4" />
          {loading ? "Searching" : "Track"}
        </button>
      </form>

      {error && (
        <p role="alert" className="rounded-xl bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </p>
      )}
      {hasSearched && !loading && !error && !shipment && (
        <p role="status" className="rounded-xl bg-secondary/70 p-4 text-sm text-muted-foreground">
          No shipment was found for that tracking number. Check it and try again.
        </p>
      )}
      {shipment && (
        <section
          aria-live="polite"
          className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-5">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                Tracking number
              </p>
              <h2 className="mt-1 break-all font-mono text-lg font-bold text-primary">
                {shipment.trackingId}
              </h2>
            </div>
            <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
              {shipment.status}
            </span>
          </div>

          <div className="mt-5 grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <p className="text-xs font-semibold uppercase text-muted-foreground">Cargo</p>
              <p className="mt-1 font-semibold text-primary">{shipment.cargo}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-muted-foreground">From</p>
              <p className="mt-1 font-semibold text-primary">{shipment.origin}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-muted-foreground">To</p>
              <p className="mt-1 font-semibold text-primary">{shipment.destination}</p>
            </div>
          </div>
          {shipment.deliveryDate && (
            <p className="mt-4 text-sm text-muted-foreground">
              Planned delivery: {new Date(`${shipment.deliveryDate}T00:00:00`).toLocaleDateString()}
            </p>
          )}

          <ol aria-label="Delivery progress" className="mt-7 grid gap-3 sm:grid-cols-4">
            {trackingSteps.map((step, index) => {
              const complete = index <= activeStep;
              return (
                <li
                  key={step}
                  aria-current={index === activeStep ? "step" : undefined}
                  className={`flex items-center gap-2 rounded-xl px-3 py-3 text-xs font-semibold ${complete ? "bg-primary/10 text-primary" : "bg-secondary/60 text-muted-foreground"}`}
                >
                  {complete ? (
                    <Check className="h-4 w-4 shrink-0" />
                  ) : (
                    <Circle className="h-4 w-4 shrink-0" />
                  )}
                  {step}
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
}

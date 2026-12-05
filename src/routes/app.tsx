import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { toast } from "sonner";
import { PinAccessPanel } from "@/components/management/PinAccessPanel";
import {
  callPortal,
  clearManagementSession,
  readManagementSession,
} from "@/lib/management-accounts";
import type { ManagementUser } from "@/lib/management-types";

const themeColor = "#b8202e";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
};

export const Route = createFileRoute("/app")({
  head: () => ({
    meta: [
      { title: "Chirex Logistics App" },
      { name: "description", content: "Secure access to your Chirex Logistics account." },
      { name: "robots", content: "noindex,nofollow" },
      { name: "theme-color", content: themeColor },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "Chirex" },
    ],
    links: [
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/pwa-192x192.png" },
    ],
  }),
  component: AppEntry,
});

function AppEntry() {
  const navigate = useNavigate();

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tankisol_install") !== "1") return;

    let deferredPrompt: InstallPromptEvent | null = null;
    const captureInstallPrompt = (event: Event) => {
      event.preventDefault();
      deferredPrompt = event as InstallPromptEvent;
    };
    const promptOnClick = () => {
      if (!deferredPrompt) return;
      const installPrompt = deferredPrompt;
      deferredPrompt = null;
      window.removeEventListener("click", promptOnClick);
      void installPrompt.prompt().catch((error: unknown) => {
        console.error("PWA installation prompt could not be shown.", error);
      });
    };

    window.addEventListener("beforeinstallprompt", captureInstallPrompt);
    window.addEventListener("click", promptOnClick);
    return () => {
      window.removeEventListener("beforeinstallprompt", captureInstallPrompt);
      window.removeEventListener("click", promptOnClick);
    };
  }, []);

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    void import("../pwa").catch((error: unknown) => {
      console.error("PWA registration could not be initialized.", error);
    });
  }, []);

  useEffect(() => {
    if (!readManagementSession()) return;
    let cancelled = false;

    void callPortal<ManagementUser>("session")
      .then(() => {
        if (!cancelled) void navigate({ to: "/management" });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        clearManagementSession();
        toast.error(
          error instanceof Error ? error.message : "Your account session could not be restored.",
        );
      });

    return () => {
      cancelled = true;
    };
  }, [navigate]);

  function onLogin() {
    void navigate({ to: "/management" });
  }

  return (
    <div className="flex min-h-[100svh] items-center justify-center bg-secondary/50 px-4 py-8">
      <section className="w-full max-w-md rounded-3xl border border-border bg-card p-5 shadow-xl sm:p-8">
        <PinAccessPanel onSuccess={onLogin} />
      </section>
    </div>
  );
}

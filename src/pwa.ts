import { registerSW } from "virtual:pwa-register";
import { toast } from "sonner";

const updateServiceWorker = registerSW({
  immediate: true,
  onNeedRefresh() {
    toast("A new version is available.", {
      description: "Reload to use the latest Chirex Logistics app.",
      action: {
        label: "Reload",
        onClick: () => {
          void updateServiceWorker(true);
        },
      },
    });
  },
  onRegisterError(error) {
    console.error("Service worker registration failed.", error);
  },
});

import { useEffect } from "react";

type TawkApi = {
  hideWidget?: () => void;
  showWidget?: () => void;
  onLoad?: () => void;
  customStyle?: {
    visibility: {
      desktop: { position: string; xOffset: string; yOffset: string };
      mobile: { position: string; xOffset: string; yOffset: string };
    };
  };
};

declare global {
  interface Window {
    Tawk_API?: TawkApi;
    Tawk_LoadStart?: Date;
  }
}

export function TawkWidget({ enabled = true }: { enabled?: boolean }) {
  useEffect(() => {
    let shouldShow = enabled;
    const api = window.Tawk_API ?? {};
    window.Tawk_API = api;
    api.customStyle = {
      visibility: {
        desktop: { position: "br", xOffset: "20px", yOffset: "20px" },
        mobile: { position: "br", xOffset: "16px", yOffset: "76px" },
      },
    };

    if (!enabled) {
      api.hideWidget?.();
      return;
    }

    api.onLoad = () => {
      if (shouldShow) api.showWidget?.();
      else api.hideWidget?.();
    };

    if (!document.getElementById("chirex-tawk-widget")) {
      window.Tawk_LoadStart = new Date();
      const script = document.createElement("script");
      script.id = "chirex-tawk-widget";
      script.async = true;
      script.src = "https://embed.tawk.to/6b114ed77c47863cb5129109/1k8tpnvut";
      script.charset = "UTF-8";
      script.setAttribute("crossorigin", "*");
      document.head.appendChild(script);
    } else {
      api.showWidget?.();
    }

    return () => {
      shouldShow = false;
      window.Tawk_API?.hideWidget?.();
    };
  }, [enabled]);

  return null;
}

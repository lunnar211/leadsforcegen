"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { pageviewPath, posthogConfig, shouldTrack } from "@/lib/posthog";

// Sends ONE $pageview per route change, only when PostHog env is set,
// the visitor accepted cookies, and DNT is off. Distinct id is a
// random in-memory value (memory persistence) — never stored, never
// tied to an account. See lib/posthog.ts for the privacy contract.
let distinctId = "";
export default function PosthogAnalytics() {
  const pathname = usePathname();
  useEffect(() => {
    const cfg = posthogConfig();
    if (!cfg || !pathname) return;
    const send = () => {
      let consented = false;
      try { consented = localStorage.getItem("lfg-cookie-consent") === "accepted"; } catch { /* no consent */ }
      if (!shouldTrack({ consented, doNotTrack: navigator.doNotTrack })) return;
      if (!distinctId) distinctId = crypto.randomUUID();
      const path = pageviewPath(pathname);
      fetch(`${cfg.host}/capture/`, {
        method: "POST", keepalive: true, credentials: "omit",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: cfg.key, event: "$pageview", distinct_id: distinctId,
          properties: { $current_url: `${window.location.origin}${path}`, $pathname: path, $host: window.location.host, $lib: "leadsforcegen-web" },
        }),
      }).catch(() => { /* analytics must never break the page */ });
    };
    send();
    window.addEventListener("lfg-cookie-choice", send);
    return () => window.removeEventListener("lfg-cookie-choice", send);
  }, [pathname]);
  return null;
}

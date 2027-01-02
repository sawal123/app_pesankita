"use client";

import { useEffect, useEffectEvent } from "react";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { PushNotifications } from "@capacitor/push-notifications";
import { supabase } from "@/lib/supabase/client";
import { createRefreshQueue } from "@/lib/utils/refresh-queue";

interface LiveRefreshOptions {
  key: string | null;
  privateTopic?: string;
  table?: string;
  filter?: string;
  intervalMs?: number;
}

export function useLiveRefresh(
  refresh: (signal: AbortSignal) => Promise<unknown> | void,
  { key, privateTopic, table, filter, intervalMs = 5000 }:
    LiveRefreshOptions,
) {
  const refreshCurrent = useEffectEvent(refresh);

  useEffect(() => {
    if (!key) return;
    const abort = new AbortController();
    const queue = createRefreshQueue(() => refreshCurrent(abort.signal));
    let nativeActive = true;
    const request = () => {
      if (
        abort.signal.aborted || !nativeActive ||
        document.visibilityState === "hidden" || navigator.onLine === false
      ) return;
      void queue.request().catch(
        () => {/* Data loaders report errors in their own UI. */},
      );
    };
    const channel = supabase.channel(privateTopic ?? `live-${key}`, {
      config: { private: Boolean(privateTopic) },
    });
    if (privateTopic) channel.on("broadcast", { event: "*" }, request);
    if (table) {
      channel.on("postgres_changes", {
        event: "*",
        schema: "public",
        table,
        ...(filter ? { filter } : {}),
      }, request);
    }
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") request();
    });
    const timer = window.setInterval(request, intervalMs);
    document.addEventListener("visibilitychange", request);
    window.addEventListener("focus", request);
    window.addEventListener("online", request);

    const listeners: Array<Promise<{ remove: () => Promise<void> }>> = [];
    const registeredListeners = new Set<{ remove: () => Promise<void> }>();
    if (Capacitor.isNativePlatform()) {
      listeners.push(App.addListener("appStateChange", ({ isActive }) => {
        nativeActive = isActive;
        if (isActive) request();
      }));
      listeners.push(
        PushNotifications.addListener("pushNotificationReceived", request),
      );
    }
    // Plugin listener promises can settle after unmount.
    for (const listener of listeners) {
      void listener.then((handle) => {
        if (abort.signal.aborted) return handle.remove();
        registeredListeners.add(handle);
      }).catch(() => {});
    }
    request();
    return () => {
      abort.abort();
      queue.dispose();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", request);
      window.removeEventListener("focus", request);
      window.removeEventListener("online", request);
      for (const listener of registeredListeners) {
        void listener.remove().catch(() => {});
      }
      registeredListeners.clear();
      void supabase.removeChannel(channel);
    };
  }, [key, privateTopic, table, filter, intervalMs]);
}

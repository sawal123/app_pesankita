"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { PushNotifications } from "@capacitor/push-notifications";
import { BellRing, X } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { useAuth } from "@/lib/store/auth-context";
import { playOrderAlarm, stopOrderAlarm } from "@/lib/utils/order-sound";

export const NATIVE_AUTH_CALLBACK_URL = "id.kitapesan.app://auth-callback";

const ROOT_PATHS = new Set([
  "/",
  "/food",
  "/landing",
  "/splash",
  "/login",
  "/merchant",
  "/driver",
  "/admin",
]);

function normalizePath(rawPath: string): string {
  const cleaned = rawPath.replace(/\/+$/, "");
  return cleaned === "" ? "/" : cleaned;
}

function getParentPath(pathname: string): string {
  if (pathname.startsWith("/profile/")) return "/profile";
  if (pathname.startsWith("/orders/")) return "/orders";
  if (pathname.startsWith("/merchant/menus/")) return "/merchant/menus";
  if (pathname.startsWith("/merchant/")) return "/merchant";
  if (pathname.startsWith("/driver/")) return "/driver";
  if (pathname.startsWith("/admin/")) return "/admin";
  return "/food";
}

interface ForegroundNotif {
  title: string;
  body: string;
  route?: string;
}

export function CapacitorBridge() {
  const router = useRouter();
  const { user } = useAuth();
  const lastBackPressRef = useRef<number>(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notifTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fcmTokenRef = useRef<string | null>(null);

  const [exitToast, setExitToast] = useState(false);
  const [foregroundNotif, setForegroundNotif] =
    useState<ForegroundNotif | null>(null);

  // 0. Proteksi global anti White Screen (ChunkLoadError / dynamic import gagal di WebView)
  useEffect(() => {
    const maybeRecoverFromChunkError = (message: string) => {
      const isChunkErr =
        message.includes("ChunkLoadError") ||
        message.includes("Loading chunk") ||
        message.includes("Failed to fetch dynamically imported module") ||
        message.includes("Importing a module script failed");
      if (!isChunkErr) return;

      try {
        const lastReload = Number(
          window.sessionStorage.getItem("kp_last_chunk_reload") || "0"
        );
        if (Date.now() - lastReload > 10000) {
          window.sessionStorage.setItem(
            "kp_last_chunk_reload",
            String(Date.now())
          );
          window.location.reload();
        }
      } catch {
        window.location.reload();
      }
    };

    const handleWindowError = (event: ErrorEvent) => {
      maybeRecoverFromChunkError(event.message || event.error?.message || "");
    };

    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const msg =
        typeof reason === "string"
          ? reason
          : typeof reason?.message === "string"
          ? reason.message
          : "";
      maybeRecoverFromChunkError(msg);
    };

    window.addEventListener("error", handleWindowError);
    window.addEventListener("unhandledrejection", handleUnhandledRejection);
    return () => {
      window.removeEventListener("error", handleWindowError);
      window.removeEventListener(
        "unhandledrejection",
        handleUnhandledRejection
      );
    };
  }, []);

  // 1. Hardware Back Button & OAuth Deep Link Listener
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let removed = false;

    const backListenerPromise = App.addListener(
      "backButton",
      ({ canGoBack }) => {
        const currentPath = normalizePath(window.location.pathname);

        if (!ROOT_PATHS.has(currentPath)) {
          if (canGoBack && window.history.length > 1) {
            router.back();
          } else {
            router.replace(getParentPath(currentPath));
          }
          return;
        }

        const now = Date.now();
        if (now - lastBackPressRef.current < 2000) {
          App.exitApp();
          return;
        }

        lastBackPressRef.current = now;
        setExitToast(true);
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => {
          setExitToast(false);
        }, 2000);
      }
    );

    const urlListenerPromise = App.addListener(
      "appUrlOpen",
      async ({ url }) => {
        if (!url || !url.startsWith(NATIVE_AUTH_CALLBACK_URL)) return;

        await Browser.close().catch(() => {});

        try {
          const parsed = new URL(url);
          const errorDesc =
            parsed.searchParams.get("error_description") ||
            parsed.searchParams.get("error");
          if (errorDesc) {
            router.replace(`/login?auth_error=${encodeURIComponent(errorDesc)}`);
            return;
          }

          const code = parsed.searchParams.get("code");
          if (code) {
            const { error } = await supabase.auth.exchangeCodeForSession(code);
            if (error) {
              router.replace(
                `/login?auth_error=${encodeURIComponent(error.message)}`
              );
            }
            return;
          }

          if (parsed.hash) {
            const hashParams = new URLSearchParams(
              parsed.hash.replace(/^#/, "")
            );
            const accessToken = hashParams.get("access_token");
            const refreshToken = hashParams.get("refresh_token");
            if (accessToken && refreshToken) {
              const { error } = await supabase.auth.setSession({
                access_token: accessToken,
                refresh_token: refreshToken,
              });
              if (error) {
                router.replace(
                  `/login?auth_error=${encodeURIComponent(error.message)}`
                );
              }
            }
          }
        } catch (err) {
          console.error("Gagal memproses callback OAuth:", err);
        }
      }
    );

    const handleNativeNavigate = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (typeof detail === "string" && detail.startsWith("/")) {
        router.push(detail);
      }
    };
    window.addEventListener("kp:navigate", handleNativeNavigate);

    return () => {
      removed = true;
      window.removeEventListener("kp:navigate", handleNativeNavigate);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      backListenerPromise.then((h) => {
        if (removed) h.remove();
      });
      urlListenerPromise.then((h) => {
        if (removed) h.remove();
      });
    };
  }, [router]);

  // 2. Push Notifications (FCM) Registration & Listeners
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    if (!user?.id) return;

    const platform = Capacitor.getPlatform() === "ios" ? "ios" : "android";

    const syncTokenToSupabase = async (token: string) => {
      fcmTokenRef.current = token;
      try { window.localStorage.setItem("kitapesan_fcm_token", token); } catch { /* abaikan */ }
      const { error } = await supabase.rpc("register_device_token", {
        p_token: token,
        p_platform: platform,
      });
      if (error) {
        console.error("Gagal mendaftarkan token FCM:", error.message);
      }
    };

    if (fcmTokenRef.current) {
      syncTokenToSupabase(fcmTokenRef.current);
    }

    let cancelled = false;
    const handles: Array<Promise<{ remove: () => Promise<void> }>> = [];

    (async () => {
      try {
        if (platform === "android") {
          await PushNotifications.createChannel({
            id: "orders",
            name: "Pesanan Kita Pesan",
            description: "Notifikasi pesanan masuk dan status pengantaran",
            importance: 5,
            visibility: 1,
            sound: "default",
            vibration: true,
          });
        }

        let perm = await PushNotifications.checkPermissions();
        if (perm.receive === "prompt") {
          perm = await PushNotifications.requestPermissions();
        }
        if (perm.receive !== "granted" || cancelled) return;

        handles.push(
          PushNotifications.addListener("registration", (token) => {
            if (token?.value) {
              syncTokenToSupabase(token.value);
            }
          })
        );

        handles.push(
          PushNotifications.addListener("registrationError", (err) => {
            console.error("Error registrasi FCM:", err);
          })
        );

        handles.push(
          PushNotifications.addListener(
            "pushNotificationReceived",
            (notification) => {
              const data = (notification.data ?? {}) as Record<string, unknown>;
              const route =
                typeof data.route === "string" ? data.route : undefined;
              const title =
                notification.title ||
                (typeof data.title === "string" ? data.title : "Notifikasi Baru");
              const body =
                notification.body ||
                (typeof data.body === "string" ? data.body : "");
              if (data.urgent === "true") {
                playOrderAlarm();
              }
              setForegroundNotif({
                title,
                body,
                route,
              });
              if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
              notifTimerRef.current = setTimeout(() => {
                setForegroundNotif(null);
              }, 6000);
            }
          )
        );

        handles.push(
          PushNotifications.addListener(
            "pushNotificationActionPerformed",
            (action) => {
              const route = action.notification?.data?.route;
              if (typeof route === "string" && route.startsWith("/")) {
                router.push(route);
              }
            }
          )
        );

        await PushNotifications.register();
      } catch (err) {
        console.error("Gagal inisialisasi PushNotifications:", err);
      }
    })();

    return () => {
      cancelled = true;
      if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
      for (const handle of handles) handle.then(listener => listener.remove()).catch(() => {});
    };
  }, [user?.id, router]);

  return (
    <>
      {foregroundNotif ? (
        <div
          role="alert"
          className="fixed top-4 left-3 right-3 z-[110] mx-auto max-w-md rounded-2xl bg-slate-900 text-white p-3.5 shadow-xl border border-slate-700 flex items-start gap-3"
        >
          <span className="w-9 h-9 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0">
            <BellRing className="w-4 h-4" />
          </span>
          <button
            type="button"
            onClick={() => {
              const target = foregroundNotif.route;
              stopOrderAlarm();
              setForegroundNotif(null);
              if (target && target.startsWith("/")) {
                router.push(target);
              }
            }}
            className="flex-1 text-left min-w-0 cursor-pointer"
          >
            <p className="text-xs font-bold leading-snug">
              {foregroundNotif.title}
            </p>
            {foregroundNotif.body ? (
              <p className="text-[11px] text-slate-300 mt-0.5 line-clamp-2">
                {foregroundNotif.body}
              </p>
            ) : null}
          </button>
          <button
            type="button"
            aria-label="Tutup notifikasi"
            onClick={() => {
              stopOrderAlarm();
              setForegroundNotif(null);
            }}
            className="p-1 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : null}

      {exitToast ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[100] rounded-full bg-slate-900/90 text-white px-4 py-2 text-xs font-medium shadow-lg pointer-events-none"
        >
          Tekan sekali lagi untuk keluar
        </div>
      ) : null}
    </>
  );
}

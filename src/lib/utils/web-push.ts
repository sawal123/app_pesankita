import { Capacitor } from "@capacitor/core";
import { supabase } from "@/lib/supabase/client";

export function supportsWebPush(): boolean {
  return !Capacitor.isNativePlatform() && typeof window !== "undefined" && window.isSecureContext &&
    "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export async function registerWebPush(askPermission = false): Promise<boolean> {
  const key = process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY;
  if (!supportsWebPush() || !key) return false;
  let permission = Notification.permission;
  if (permission === "default" && askPermission) permission = await Notification.requestPermission();
  if (permission !== "granted") return false;
  const registration = await navigator.serviceWorker.register("/push-sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    const padding = "=".repeat((4 - key.length % 4) % 4);
    const raw = atob((key + padding).replace(/-/g, "+").replace(/_/g, "/"));
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: Uint8Array.from(raw, char => char.charCodeAt(0)),
    });
  }
  const json = subscription.toJSON();
  const { error } = await supabase.rpc("register_web_push", {
    p_endpoint: subscription.endpoint, p_p256dh: json.keys?.p256dh, p_auth: json.keys?.auth,
  });
  if (error) throw new Error("Notifikasi belum dapat diaktifkan. Silakan coba lagi.");
  return true;
}

export async function unregisterWebPush(): Promise<void> {
  if (!supportsWebPush()) return;
  const registration = await navigator.serviceWorker.getRegistration("/push-sw.js");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await subscription.unsubscribe();
  const { error } = await supabase.rpc("unregister_web_push", { p_endpoint: subscription.endpoint });
  if (error) throw error;
}

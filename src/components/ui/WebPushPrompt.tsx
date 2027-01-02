"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/store/auth-context";
import { registerWebPush, supportsWebPush } from "@/lib/utils/web-push";

export function WebPushPrompt() {
  const { user } = useAuth();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!user || !supportsWebPush() || !process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY) return;
    let active = true;
    registerWebPush().then(enabled => {
      if (active) setVisible(!enabled && Notification.permission === "default");
    }).catch(() => { if (active) setVisible(true); });
    return () => { active = false; };
  }, [user]);
  if (!user || !visible) return null;
  const enable = async () => {
    setBusy(true);
    setError("");
    try {
      const enabled = await registerWebPush(true);
      setVisible(!enabled);
      if (!enabled) setError("Izin notifikasi belum diberikan. Periksa pengaturan notifikasi browser Anda.");
    }
    catch (err) { setError(err instanceof Error ? err.message : "Notifikasi belum dapat diaktifkan."); }
    finally { setBusy(false); }
  };
  return (
    <aside className="fixed bottom-24 inset-x-3 z-[100] mx-auto max-w-md rounded-2xl border border-amber-200 bg-white p-4 shadow-lg" aria-label="Notifikasi pesanan">
      <p className="text-sm font-semibold text-slate-900">Terima kabar pesanan saat aplikasi ditutup</p>
      <p className="mt-1 text-xs text-slate-600">Aktifkan notifikasi agar pesanan dan tawaran pengantaran tidak terlewat.</p>
      {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
      <div className="mt-3 flex gap-3">
        <button type="button" disabled={busy} onClick={enable} className="rounded-full bg-amber-400 px-4 py-2 text-xs font-semibold text-slate-900 disabled:opacity-50">
          {busy ? "Mengaktifkan..." : "Aktifkan notifikasi"}
        </button>
        <button type="button" disabled={busy} onClick={() => setVisible(false)} className="px-2 py-2 text-xs text-slate-600">Nanti saja</button>
      </div>
    </aside>
  );
}

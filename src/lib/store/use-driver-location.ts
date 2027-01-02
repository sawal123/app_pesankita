"use client";

import { useCallback, useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { supabase } from "@/lib/supabase/client";
import {
  NativeDriverLocation,
  currentLocation,
} from "@/lib/utils/driver-location";
import { freshLocation, type LocationFix } from "@/lib/utils/location";
import { updateMyDriverLocation } from "@/lib/supabase/queries/driver";
import { merchantError } from "@/lib/utils/merchant";

export function useDriverLocation(userId: string | null, enabled: boolean) {
  const [snapshot, setSnapshot] = useState<{
    userId: string | null;
    fix: LocationFix | null;
    error: string;
  }>({ userId: null, fix: null, error: "" });
  const [now, setNow] = useState(() => Date.now());
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(async () => {
    if (!userId) throw new Error("Silakan masuk kembali.");
    const fix = await currentLocation();
    await updateMyDriverLocation(fix, enabled);
    setSnapshot({ userId, fix, error: "" });
    setRevision((value) => value + 1);
    return fix;
  }, [userId, enabled]);
  useEffect(() => {
    if (!userId || !enabled) {
      if (Capacitor.getPlatform() === "android")
        void NativeDriverLocation.stop().catch(() => {});
      return;
    }
    const owner = userId;
    let disposed = false;
    let lastSend = 0;
    let sending = false;
    let syncing = false;
    let nativeToken = "";
    const fail = (error: unknown) => {
      if (!disposed)
        setSnapshot((previous) => ({
          userId: owner,
          fix: previous.userId === owner ? previous.fix : null,
          error: merchantError(
            error,
            "GPS belum tersedia. Periksa izin dan koneksi.",
          ),
        }));
    };
    const native = Capacitor.getPlatform() === "android";
    const sync = async () => {
      if (syncing || disposed) return;
      syncing = true;
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (disposed || !session || session.user.id !== owner) return;
        const { data: grant, error } = await supabase.rpc(
          "start_native_location_session",
        );
        if (error) throw new Error(error.message);
        if (disposed) {
          void supabase.rpc("end_native_location_session", {
            p_token: grant.token,
          });
          return;
        }
        nativeToken = grant.token;
        await NativeDriverLocation.start({
          url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
          key:
            process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
            process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
            "",
          token: nativeToken,
          userId: owner,
        });
      } catch (error) {
        fail(error);
      } finally {
        syncing = false;
      }
    };
    let watch: number | undefined;
    if (native) void sync();
    else if (navigator.geolocation)
      watch = navigator.geolocation.watchPosition(
        (position) => {
          const fix = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            accuracy: position.coords.accuracy,
            timestamp: position.timestamp,
          };
          if (disposed) return;
          if (!freshLocation(fix)) {
            fail(new Error("GPS belum akurat. Aktifkan lokasi presisi."));
            return;
          }
          setSnapshot({ userId: owner, fix, error: "" });
          if (sending || Date.now() - lastSend < 4000) return;
          sending = true;
          lastSend = Date.now();
          void updateMyDriverLocation(fix, true)
            .catch(fail)
            .finally(() => {
              sending = false;
            });
        },
        (error) =>
          fail(
            new Error(
              error.code === 1
                ? "Izin lokasi ditolak. Izinkan GPS untuk mode driver."
                : "GPS belum tersedia. Coba di tempat terbuka.",
            ),
          ),
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
      );
    const poll = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      setNow(Date.now());
      if (!native) return;
      void NativeDriverLocation.getStatus()
        .then((status) => {
          if (!disposed && status.userId === owner)
            setSnapshot({
              userId: owner,
              fix: status.fix ?? null,
              error:
                status.error ||
                (!status.running
                  ? "Perbarui GPS untuk melanjutkan pelacakan."
                  : ""),
            });
        })
        .catch(fail);
    }, 5000);
    const subscription = supabase.auth.onAuthStateChange((event, session) => {
      if (native && event === "SIGNED_OUT")
        void NativeDriverLocation.stop().catch(() => {});
      else if (
        native &&
        session?.user.id === owner &&
        document.visibilityState !== "hidden"
      )
        void sync();
    });
    const resume = App.addListener("appStateChange", ({ isActive }) => {
      if (isActive && native) void sync();
    });
    return () => {
      disposed = true;
      subscription.data.subscription.unsubscribe();
      window.clearInterval(poll);
      if (watch !== undefined) navigator.geolocation.clearWatch(watch);
      void resume.then((handle) => handle.remove()).catch(() => {});
      if (native) {
        void NativeDriverLocation.stop().catch(() => {});
        if (nativeToken)
          void supabase.rpc("end_native_location_session", {
            p_token: nativeToken,
          });
      }
    };
  }, [userId, enabled, revision]);
  const fix =
    snapshot.userId === userId && freshLocation(snapshot.fix, 30000, 100, now)
      ? snapshot.fix
      : null;
  return {
    fix,
    error: enabled
      ? (snapshot.userId === userId ? snapshot.error : "") ||
        (!fix
          ? "GPS belum tersedia atau kedaluwarsa. Perbarui GPS untuk melanjutkan."
          : "")
      : "",
    refresh,
    enabled,
  };
}

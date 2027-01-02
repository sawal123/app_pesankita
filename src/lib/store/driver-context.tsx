"use client";

import {
  type SetStateAction,
  createContext,
  useContext,
  useCallback,
  useRef,
  useState,
} from "react";
import { usePathname } from "next/navigation";
import { useDriverLocation } from "@/lib/store/use-driver-location";
import { useAuth } from "@/lib/store/auth-context";
import { getMyDriverProfile } from "@/lib/supabase/queries/driver";
import type { Driver } from "@/types/database";
import { useLiveDriverRefresh } from "@/lib/store/use-live-driver-refresh";

function useDriverState() {
  const { user, profile, loading: authLoading } = useAuth();
  const pathname = usePathname();
  const userId = user?.id ?? null;
  const [snapshot, setSnapshot] = useState<{
    ownerId: string | null;
    driver: Driver | null;
    loading: boolean;
    error: string | null;
  }>({ ownerId: null, driver: null, loading: true, error: null });
  const requestId = useRef(0);

  const loadDriver = useCallback(
    async (silent = false, signal?: AbortSignal) => {
      if (authLoading || !userId) return;
      const version = ++requestId.current;
      if (!silent) {
        setSnapshot((prev) => ({
          ownerId: userId,
          driver: prev.ownerId === userId ? prev.driver : null,
          loading: true,
          error: null,
        }));
      }
      try {
        const data = await getMyDriverProfile(userId);
        if (signal?.aborted || version !== requestId.current) return;
        setSnapshot((prev) => {
          if (
            prev.ownerId === userId &&
            !prev.loading &&
            !prev.error &&
            JSON.stringify(prev.driver) === JSON.stringify(data)
          )
            return prev;
          return { ownerId: userId, driver: data, loading: false, error: null };
        });
      } catch (err) {
        if (signal?.aborted || version !== requestId.current) return;
        const message =
          err instanceof Error ? err.message : "Gagal memuat data driver.";
        setSnapshot((prev) => ({
          ownerId: userId,
          driver: prev.ownerId === userId ? prev.driver : null,
          loading: false,
          error: message,
        }));
      }
    },
    [authLoading, userId],
  );

  useLiveDriverRefresh((signal) => loadDriver(true, signal), {
    key:
      !authLoading &&
      userId &&
      (profile?.is_driver ||
        pathname.startsWith("/driver") ||
        Boolean(snapshot.ownerId === userId && snapshot.driver))
        ? `profile-${userId}`
        : null,
    privateTopic: userId ? `driver-state-${userId}` : undefined,
    intervalMs: 15000,
  });

  const setDriver = useCallback(
    (next: SetStateAction<Driver | null>) => {
      setSnapshot((prev) => {
        if (prev.ownerId !== userId) return prev;
        return {
          ...prev,
          driver: typeof next === "function" ? next(prev.driver) : next,
        };
      });
    },
    [userId],
  );
  const ownsSnapshot = snapshot.ownerId === userId;

  return {
    user,
    profile,
    driver: ownsSnapshot ? snapshot.driver : null,
    setDriver,
    loading:
      authLoading || Boolean(userId && (!ownsSnapshot || snapshot.loading)),
    error: ownsSnapshot ? snapshot.error : null,
    reloadDriver: loadDriver,
  };
}

const DriverContext = createContext<
  | (ReturnType<typeof useDriverState> & {
      location: ReturnType<typeof useDriverLocation>;
    })
  | null
>(null);
export function DriverProvider({ children }: { children: React.ReactNode }) {
  const state = useDriverState();
  const enabled = Boolean(
    state.driver?.status === "active" &&
    (state.driver.is_online || state.driver.has_active_order),
  );
  const location = useDriverLocation(state.user?.id ?? null, enabled);
  return (
    <DriverContext.Provider value={{ ...state, location }}>
      {children}
    </DriverContext.Provider>
  );
}
export function useDriverContext() {
  const state = useContext(DriverContext);
  if (!state) throw new Error("DriverProvider belum tersedia.");
  return state;
}

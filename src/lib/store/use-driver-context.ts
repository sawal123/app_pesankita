"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/store/auth-context";
import { getMyDriverProfile } from "@/lib/supabase/queries/driver";
import type { Driver } from "@/types/database";

export function useDriverContext() {
  const { user, profile, loading: authLoading } = useAuth();
  const [driver, setDriver] = useState<Driver | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDriver = useCallback(
    async (silent = false) => {
      if (authLoading) return;
      if (!user) {
        setDriver(null);
        setLoading(false);
        return;
      }

      if (!silent) setLoading(true);
      setError(null);
      try {
        const data = await getMyDriverProfile(user.id);
        setDriver(data);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Gagal memuat data driver."
        );
      } finally {
        setLoading(false);
      }
    },
    [authLoading, user]
  );

  useEffect(() => {
    loadDriver();
  }, [loadDriver]);

  return {
    user,
    profile,
    driver,
    setDriver,
    loading: authLoading || loading,
    error,
    reloadDriver: loadDriver,
  };
}

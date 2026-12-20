"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/store/auth-context";
import {
  getOwnerMerchants,
  type MerchantWithBranches,
} from "@/lib/supabase/queries/merchant";
import type { MerchantBranch } from "@/types/database";

const BRANCH_STORAGE_KEY = "kitapesan_active_branch_id";

export function useMerchantContext() {
  const { user, loading: authLoading } = useAuth();
  const [merchants, setMerchants] = useState<MerchantWithBranches[]>([]);
  const [activeBranchId, setActiveBranchId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMerchants = useCallback(
    async (silent = false) => {
      if (authLoading) return;
      if (!user) {
        setMerchants([]);
        setActiveBranchId(null);
        setLoading(false);
        return;
      }

      if (!silent) setLoading(true);
      setError(null);
      try {
        const list = await getOwnerMerchants(user.id);
        setMerchants(list);

        const allBranches = list.flatMap((m) => m.merchant_branches ?? []);
        if (allBranches.length > 0) {
          const stored =
            typeof window !== "undefined"
              ? window.sessionStorage.getItem(BRANCH_STORAGE_KEY)
              : null;
          const found = allBranches.find((b) => b.id === stored);
          setActiveBranchId(found ? found.id : allBranches[0].id);
        } else {
          setActiveBranchId(null);
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Gagal memuat data warung."
        );
      } finally {
        setLoading(false);
      }
    },
    [authLoading, user]
  );

  useEffect(() => {
    loadMerchants();
  }, [loadMerchants]);

  const selectBranch = useCallback((branchId: string) => {
    setActiveBranchId(branchId);
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(BRANCH_STORAGE_KEY, branchId);
    }
  }, []);

  const allBranches: MerchantBranch[] = merchants.flatMap(
    (m) => m.merchant_branches ?? []
  );
  const activeBranch =
    allBranches.find((b) => b.id === activeBranchId) ?? allBranches[0] ?? null;
  const activeMerchant =
    merchants.find((m) => m.id === activeBranch?.merchant_id) ??
    merchants[0] ??
    null;

  return {
    user,
    authLoading,
    loading: authLoading || loading,
    error,
    merchants,
    allBranches,
    activeMerchant,
    activeBranch,
    selectBranch,
    reloadMerchants: loadMerchants,
  };
}

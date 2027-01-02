"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/lib/store/auth-context";
import { useLiveRefresh } from "./use-live-refresh";
import { getOwnerMerchants, type MerchantWithBranches } from "@/lib/supabase/queries/merchant";
import { merchantError } from "@/lib/utils/merchant";

const storageKey = (ownerId: string) => `kitapesan_active_branch_id:${ownerId}`;
function readSelection(ownerId: string) {
  try { return sessionStorage.getItem(storageKey(ownerId)); } catch { return null; }
}
function availableBranches(merchants: MerchantWithBranches[]) {
  return merchants.filter((m) => m.is_active).flatMap((m) => m.merchant_branches.filter((b) => b.is_active));
}

function useMerchantState() {
  const { user, loading: authLoading } = useAuth();
  const ownerId = user?.id ?? null;
  const [snapshot, setSnapshot] = useState<{
    ownerId: string | null; merchants: MerchantWithBranches[]; branchId: string | null; error: string | null;
  }>({ ownerId: null, merchants: [], branchId: null, error: null });
  const version = useRef(0);
  const reloadMerchants = useCallback(async (_silent = false, signal?: AbortSignal) => {
    void _silent; // Kept for existing retry/pull-to-refresh callers.
    if (!ownerId || authLoading) return;
    const request = ++version.current;
    try {
      const list = await getOwnerMerchants();
      if (signal?.aborted || request !== version.current) return;
      setSnapshot((previous) => {
        const branches = availableBranches(list);
        const selected = previous.ownerId === ownerId ? previous.branchId : readSelection(ownerId);
        const branchId = branches.find((b) => b.id === selected)?.id ?? branches[0]?.id ?? null;
        const merchants = previous.ownerId === ownerId && JSON.stringify(previous.merchants) === JSON.stringify(list)
          ? previous.merchants : list;
        return { ownerId, merchants, branchId, error: null };
      });
    } catch (error) {
      if (signal?.aborted || request !== version.current) return;
      setSnapshot((previous) => ({
        ownerId, merchants: previous.ownerId === ownerId ? previous.merchants : [],
        branchId: previous.ownerId === ownerId ? previous.branchId : null,
        error: merchantError(error, "Gagal memuat data warung."),
      }));
    }
  }, [ownerId, authLoading]);
  useLiveRefresh((signal) => reloadMerchants(true, signal), {
    key: !authLoading && ownerId ? `merchant-context-${ownerId}` : null,
    privateTopic: ownerId ? `merchant-state-${ownerId}` : undefined,
    intervalMs: 15000,
  });
  const merchants = snapshot.ownerId === ownerId ? snapshot.merchants : [];
  const allBranches = availableBranches(merchants);
  const activeBranch = allBranches.find((b) => b.id === snapshot.branchId) ?? allBranches[0] ?? null;
  const activeMerchant = merchants.find((m) => m.id === activeBranch?.merchant_id) ?? null;
  const selectBranch = (branchId: string) => {
    if (!ownerId || !allBranches.some((b) => b.id === branchId)) return;
    setSnapshot((previous) => ({ ...previous, branchId }));
    try { sessionStorage.setItem(storageKey(ownerId), branchId); } catch { /* Storage may be unavailable in WebViews. */ }
  };
  return {
    user, authLoading, merchants, allBranches, activeBranch, activeMerchant, selectBranch, reloadMerchants,
    loading: authLoading || Boolean(ownerId && snapshot.ownerId !== ownerId),
    error: snapshot.ownerId === ownerId ? snapshot.error ?? (merchants.length > 0 && !activeBranch
      ? "Warung atau cabang sedang dinonaktifkan. Hubungi admin untuk bantuan." : null) : null,
  };
}

const MerchantContext = createContext<ReturnType<typeof useMerchantState> | null>(null);
export function MerchantProvider({ children }: { children: ReactNode }) {
  const state = useMerchantState();
  return <MerchantContext.Provider value={state}>
    <div key={`${state.user?.id ?? "guest"}:${state.activeMerchant?.id ?? "none"}:${state.activeBranch?.id ?? "none"}`} className="contents">{children}</div>
  </MerchantContext.Provider>;
}
export function useMerchantContext() {
  const context = useContext(MerchantContext);
  if (!context) throw new Error("MerchantProvider belum tersedia.");
  return context;
}

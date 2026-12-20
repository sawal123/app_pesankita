"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

export interface CartBranchInfo {
  branchId: string;
  branchName: string;
  merchantName: string;
  merchantSlug: string;
  addressText: string;
  lat: number;
  lng: number;
}

export interface CartItem {
  key: string; // menuId + optionKey
  menuId: string;
  name: string;
  price: number; // unit price including extra option
  imageUrl: string | null;
  quantity: number;
  spiceLevel?: string;
  extraPrice?: number;
  note?: string;
}

interface CartState {
  branch: CartBranchInfo | null;
  items: CartItem[];
  selectedPromoId: string | null;
}

interface CartContextValue {
  branch: CartBranchInfo | null;
  items: CartItem[];
  selectedPromoId: string | null;
  totalCount: number;
  subtotal: number;
  addItem: (branch: CartBranchInfo, item: Omit<CartItem, "key">) => void;
  updateQty: (key: string, delta: number) => void;
  setSelectedPromoId: (promoId: string | null) => void;
  clearCart: () => void;
}

const STORAGE_KEY = "kitapesan_cart_v1";

const CartContext = createContext<CartContextValue>({
  branch: null,
  items: [],
  selectedPromoId: null,
  totalCount: 0,
  subtotal: 0,
  addItem: () => {},
  updateQty: () => {},
  setSelectedPromoId: () => {},
  clearCart: () => {},
});

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<CartState>({
    branch: null,
    items: [],
    selectedPromoId: null,
  });
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CartState;
        if (parsed && Array.isArray(parsed.items)) {
          setState(parsed);
        }
      }
    } catch {
      // ignore invalid storage
    } finally {
      setHydrated(true);
    }
  }, []);

  // Sinkronkan keranjang antar tab.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY || !e.newValue) return;
      try {
        const parsed = JSON.parse(e.newValue) as CartState;
        if (parsed && Array.isArray(parsed.items)) {
          setState(parsed);
        }
      } catch {
        // ignore invalid storage
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota error
    }
  }, [state, hydrated]);

  const addItem = useCallback(
    (branch: CartBranchInfo, newItem: Omit<CartItem, "key">) => {
      const key = `${newItem.menuId}__${newItem.spiceLevel || ""}__${newItem.note || ""}`;
      setState((prev) => {
        // 1 order = 1 cabang warung; jika ganti cabang, mulai keranjang baru
        const sameBranch = prev.branch?.branchId === branch.branchId;
        const baseItems = sameBranch ? prev.items : [];
        const existing = baseItems.find((i) => i.key === key);

        const nextItems = existing
          ? baseItems.map((i) =>
              i.key === key
                ? { ...i, quantity: i.quantity + newItem.quantity }
                : i
            )
          : [...baseItems, { ...newItem, key }];

        return {
          branch,
          items: nextItems,
          selectedPromoId: sameBranch ? prev.selectedPromoId : null,
        };
      });
    },
    []
  );

  const updateQty = useCallback((key: string, delta: number) => {
    setState((prev) => {
      const nextItems = prev.items
        .map((i) => (i.key === key ? { ...i, quantity: i.quantity + delta } : i))
        .filter((i) => i.quantity > 0);
      return {
        branch: nextItems.length > 0 ? prev.branch : null,
        items: nextItems,
        selectedPromoId: nextItems.length > 0 ? prev.selectedPromoId : null,
      };
    });
  }, []);

  const setSelectedPromoId = useCallback((promoId: string | null) => {
    setState((prev) => ({ ...prev, selectedPromoId: promoId }));
  }, []);

  const clearCart = useCallback(() => {
    setState({ branch: null, items: [], selectedPromoId: null });
  }, []);

  const totalCount = useMemo(
    () => state.items.reduce((sum, i) => sum + i.quantity, 0),
    [state.items]
  );

  const subtotal = useMemo(
    () => state.items.reduce((sum, i) => sum + i.price * i.quantity, 0),
    [state.items]
  );

  return (
    <CartContext.Provider
      value={{
        branch: state.branch,
        items: state.items,
        selectedPromoId: state.selectedPromoId,
        totalCount,
        subtotal,
        addItem,
        updateQty,
        setSelectedPromoId,
        clearCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  return useContext(CartContext);
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Home,
  ReceiptText,
  Tag,
  ShoppingBag,
  User,
  UtensilsCrossed,
  BarChart3,
  ClipboardList,
  Bike,
  Navigation,
  Wallet,
  Settings,
} from "lucide-react";

type Role = "customer" | "merchant" | "driver";

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_BY_ROLE: Record<Role, NavItem[]> = {
  customer: [
    { label: "Beranda", href: "/food", icon: Home },
    { label: "Pesanan", href: "/orders", icon: ReceiptText },
    { label: "Promo", href: "/profile/vouchers", icon: Tag },
    { label: "Keranjang", href: "/checkout", icon: ShoppingBag },
    { label: "Profil", href: "/profile", icon: User },
  ],
  merchant: [
    { label: "Pesanan", href: "/merchant", icon: ClipboardList },
    { label: "Menu", href: "/merchant/menus", icon: UtensilsCrossed },
    { label: "Promo", href: "/merchant/promos", icon: Tag },
    { label: "Laporan", href: "/merchant/reports", icon: BarChart3 },
    { label: "Pengaturan", href: "/merchant/settings", icon: Settings },
  ],
  driver: [
    { label: "Order", href: "/driver", icon: Bike },
    { label: "Aktif", href: "/driver/active", icon: Navigation },
    { label: "Dompet", href: "/driver/wallet", icon: Wallet },
    { label: "Profil", href: "/driver/profile", icon: User },
  ],
};

function normalizePathname(raw: string): string {
  const cleaned = raw.replace(/\/+$/, "");
  return cleaned === "" ? "/" : cleaned;
}

export function BottomNav({ role = "customer" }: { role?: Role }) {
  const rawPathname = usePathname();
  const pathname = normalizePathname(rawPathname || "/");
  const items = NAV_BY_ROLE[role];

  return (
    <nav
      aria-label="Navigasi utama"
      className="fixed bottom-0 left-0 right-0 z-30 max-w-md mx-auto bg-light-surface-container-lowest/95 backdrop-blur-sm border-t border-light-outline-variant px-gutter-sm py-2 grid items-center"
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const isActive =
          item.href === "/" ||
          item.href === "/food" ||
          item.href === "/merchant" ||
          item.href === "/driver"
            ? pathname === item.href
            : item.href === "/profile"
              ? pathname === "/profile" ||
                (pathname.startsWith("/profile/") &&
                  !items.some(
                    (other) =>
                      other.href !== "/profile" &&
                      pathname.startsWith(other.href)
                  ))
              : pathname === item.href || pathname.startsWith(`${item.href}/`);

        return (
          <Link
            key={item.href}
            href={item.href}
            prefetch={false}
            aria-current={isActive ? "page" : undefined}
            className={`relative flex flex-col items-center gap-1 py-0.5 transition-colors ${
              isActive
                ? "text-light-on-surface"
                : "text-light-on-surface-variant hover:text-light-on-surface"
            }`}
          >
            <span
              className={`inline-flex items-center justify-center rounded-full px-3.5 py-1 transition-all ${
                isActive
                  ? "bg-brand-gold text-on-brand-gold shadow-2xs"
                  : "bg-transparent"
              }`}
            >
              <Icon className="w-5 h-5" />
            </span>
            <span
              className={`font-label text-label-sm leading-none ${
                isActive ? "font-bold text-ink" : "font-medium"
              }`}
            >
              {item.label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}

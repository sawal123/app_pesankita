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
    { label: "Beranda", href: "/", icon: Home },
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
    { label: "Profil", href: "/profile", icon: User },
  ],
};

export function BottomNav({ role = "customer" }: { role?: Role }) {
  const pathname = usePathname();
  const items = NAV_BY_ROLE[role];

  return (
    <nav
      aria-label="Navigasi utama"
      className="fixed bottom-0 left-0 right-0 z-30 max-w-md mx-auto bg-light-surface-container-lowest border-t border-light-outline-variant px-gutter-md py-gutter-sm grid items-center"
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const isActive =
          item.href === "/" || item.href === "/merchant" || item.href === "/driver"
            ? pathname === item.href
            : pathname.startsWith(item.href);

        return (
          <Link
            key={item.href}
            href={item.href}
            className={`flex flex-col items-center gap-gutter-xs transition-colors ${
              isActive
                ? "text-light-on-surface font-semibold"
                : "text-light-on-surface-variant hover:text-light-on-surface"
            }`}
          >
            <Icon className="w-5 h-5" />
            <span className="font-label text-label-sm">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

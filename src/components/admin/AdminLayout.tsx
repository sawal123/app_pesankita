"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  ReceiptText,
  Bike,
  Store,
  SlidersHorizontal,
  LogOut,
  ShieldAlert,
  Loader2,
  Menu,
  X,
  Images,
  Users,
  CreditCard,
  Wallet,
} from "lucide-react";
import { useAuth } from "@/lib/store/auth-context";

const ADMIN_NAV = [
  { label: "Ringkasan", shortLabel: "Ringkasan", href: "/admin", icon: LayoutDashboard },
  { label: "Pesanan", shortLabel: "Pesanan", href: "/admin/orders", icon: ReceiptText },
  { label: "Mitra Driver", shortLabel: "Driver", href: "/admin/drivers", icon: Bike },
  { label: "Top-Up Driver", shortLabel: "Top-Up", href: "/admin/topups", icon: Wallet },
  { label: "Mitra Warung", shortLabel: "Warung", href: "/admin/merchants", icon: Store },
  { label: "Pengguna", shortLabel: "User", href: "/admin/users", icon: Users },
  { label: "Pembayaran", shortLabel: "Bayar", href: "/admin/payments", icon: CreditCard },
  { label: "Hero Beranda", shortLabel: "Hero", href: "/admin/hero-slides", icon: Images },
  { label: "Pengaturan Tarif", shortLabel: "Tarif", href: "/admin/settings", icon: SlidersHorizontal },
];

export function useAdminReady(): boolean {
  const { user, profile, loading } = useAuth();
  return Boolean(
    !loading &&
      user &&
      profile?.is_admin &&
      !profile.is_blocked &&
      !profile.deleted_at
  );
}

export function AdminLayout({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, profile, loading, signOut } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center gap-2 text-slate-600 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-orange-500" />
        <span>Memeriksa sesi Admin...</span>
      </div>
    );
  }

  if (!user || !profile?.is_admin || profile.is_blocked || profile.deleted_at) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-8 flex flex-col items-center text-center gap-4 shadow-xs">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">
            Akses Khusus Admin Pusat
          </h1>
          <p className="text-sm text-slate-600">
            {!user
              ? "Silakan masuk terlebih dahulu menggunakan akun yang memiliki hak akses Admin."
              : `Akun Anda (${user.email}) belum memiliki status is_admin = true di tabel profiles Supabase.`}
          </p>
          <div className="flex items-center gap-3 pt-2 w-full">
            <Link
              href="/login"
              className="flex-1 rounded-xl bg-slate-900 text-white py-2.5 text-sm font-semibold hover:bg-slate-800"
            >
              {user ? "Ganti Akun" : "Masuk di /login"}
            </Link>
            <Link
              href="/"
              className="flex-1 rounded-xl border border-slate-200 text-slate-700 py-2.5 text-sm font-semibold hover:bg-slate-50"
            >
              Ke Beranda
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const initials = (profile.full_name || user.email || "AP")
    .slice(0, 2)
    .toUpperCase();

  const handleSignOut = async () => {
    await signOut();
    router.push("/login");
  };

  const normalizedPath = (pathname || "/").replace(/\/+$/, "") || "/";
  const isNavActive = (href: string) =>
    href === "/admin"
      ? normalizedPath === "/admin"
      : normalizedPath === href || normalizedPath.startsWith(`${href}/`);

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Fixed Left Sidebar */}
      <aside className="hidden lg:flex lg:fixed lg:inset-y-0 lg:left-0 z-30 w-60 bg-white border-r border-slate-200 flex-col justify-between p-5">
        <div className="flex flex-col gap-6">
          <Link href="/admin" className="flex items-center gap-3 px-2 pt-1">
            <img
              src="/brand/kita-pesan-mark.svg"
              alt=""
              className="w-9 h-9 rounded-xl shrink-0"
            />
            <div className="flex flex-col">
              <span className="text-base font-bold text-slate-900 leading-tight">
                Kita Pesan
              </span>
              <span className="text-xs font-medium text-slate-500">
                Panel Admin
              </span>
            </div>
          </Link>

          <nav aria-label="Menu Admin" className="flex flex-col gap-1.5">
            {ADMIN_NAV.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm transition-colors ${
                    active
                      ? "bg-orange-50 text-orange-700 font-bold border border-orange-200/80 shadow-2xs"
                      : "text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium border border-transparent"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? "text-orange-600" : ""
                      }`}
                    />
                    <span>{item.label}</span>
                  </span>
                  {active ? (
                    <span className="w-2 h-2 rounded-full bg-orange-500 shrink-0" />
                  ) : null}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-slate-900 text-white text-xs font-bold flex items-center justify-center shrink-0">
              {initials}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-semibold text-slate-900 truncate">
                {profile.full_name || "Admin Pusat"}
              </span>
              <span className="text-[11px] text-slate-500 truncate">
                {user.email}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-700 shrink-0 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        {/* Mobile Top Header */}
        <header className="lg:hidden sticky top-0 z-20 bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Buka Menu Admin"
              className="w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <img
              src="/brand/kita-pesan-mark.svg"
              alt=""
              className="w-8 h-8 rounded-xl shrink-0"
            />
            <div className="flex flex-col min-w-0">
              <h1 className="text-sm font-bold text-slate-900 leading-tight truncate">
                {title}
              </h1>
              <span className="text-[11px] font-medium text-slate-500 leading-tight truncate">
                Kita Pesan · Admin
              </span>
            </div>
          </div>
          {actions ? <div className="shrink-0">{actions}</div> : null}
        </header>

        {/* Desktop Top Header */}
        <header className="hidden lg:flex bg-white border-b border-slate-200 px-8 py-4 items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex flex-col">
            <h1 className="text-lg font-bold text-slate-900 leading-tight">
              {title}
            </h1>
            {subtitle ? (
              <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
            ) : null}
          </div>
          <div className="flex items-center gap-3">{actions}</div>
        </header>

        <main className="p-4 pb-24 lg:p-8 lg:pb-8 flex flex-col gap-5 lg:gap-6">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi Admin Mobile"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-20 bg-white border-t border-slate-200 px-1 py-1.5 grid gap-0.5"
        style={{
          gridTemplateColumns: `repeat(${ADMIN_NAV.length}, minmax(0, 1fr))`,
        }}
      >
        {ADMIN_NAV.map((item) => {
          const Icon = item.icon;
          const active = isNavActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl min-w-0 transition-colors ${
                active
                  ? "text-orange-700 font-bold"
                  : "text-slate-500 hover:text-slate-800 font-medium"
              }`}
            >
              <span
                className={`inline-flex items-center justify-center rounded-full px-2.5 py-0.5 transition-colors ${
                  active ? "bg-orange-100 text-orange-600" : "bg-transparent"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
              </span>
              <span className="text-[10px] truncate max-w-full">
                {item.shortLabel}
              </span>
            </Link>
          );
        })}
      </nav>

      {/* Mobile Slide-Over Menu Drawer */}
      {drawerOpen ? (
        <div className="lg:hidden fixed inset-0 z-40">
          <div
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-slate-900/40"
          />
          <aside className="relative w-64 h-full bg-white border-r border-slate-200 flex flex-col justify-between p-5 shadow-xl">
            <div className="flex flex-col gap-6">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <img
                    src="/brand/kita-pesan-mark.svg"
                    alt=""
                    className="w-8 h-8 rounded-xl shrink-0"
                  />
                  <div className="flex flex-col">
                    <span className="text-sm font-bold text-slate-900 leading-tight">
                      Kita Pesan
                    </span>
                    <span className="text-[11px] font-medium text-slate-500">
                      Panel Admin
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Tutup Menu"
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <nav aria-label="Menu Admin Lengkap" className="flex flex-col gap-1.5">
                {ADMIN_NAV.map((item) => {
                  const Icon = item.icon;
                  const active = isNavActive(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      onClick={() => setDrawerOpen(false)}
                      className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm ${
                        active
                          ? "bg-orange-50 text-orange-700 font-bold border border-orange-200/80"
                          : "text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium border border-transparent"
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? "text-orange-600" : ""
                          }`}
                        />
                        <span>{item.label}</span>
                      </span>
                      {active ? (
                        <span className="w-2 h-2 rounded-full bg-orange-500 shrink-0" />
                      ) : null}
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-slate-900 text-white text-xs font-bold flex items-center justify-center shrink-0">
                  {initials}
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-xs font-semibold text-slate-900 truncate">
                    {profile.full_name || "Admin Pusat"}
                  </span>
                  <span className="text-[11px] text-slate-500 truncate">
                    {user.email}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-700 shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Keluar</span>
              </button>
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}

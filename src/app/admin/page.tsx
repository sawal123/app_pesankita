"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ShoppingBag,
  Banknote,
  Bike,
  Clock,
  ArrowRight,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import { AdminLayout, useAdminReady } from "@/components/admin/AdminLayout";
import {
  getAdminDashboardStats,
  getAdminDrivers,
  getAdminOrders,
  type AdminOrderRow,
  type DriverWithProfile,
} from "@/lib/supabase/queries/admin";
import { formatIDR } from "@/lib/utils/format";

export default function AdminOverviewPage() {
  const adminReady = useAdminReady();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    ordersToday: 0,
    revenueToday: 0,
    onlineDrivers: 0,
    totalActiveDrivers: 0,
    pendingDrivers: 0,
  });
  const [ongoingOrders, setOngoingOrders] = useState<AdminOrderRow[]>([]);
  const [pendingQueue, setPendingQueue] = useState<DriverWithProfile[]>([]);

  useEffect(() => {
    if (!adminReady) return;
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const [s, orders, drivers] = await Promise.all([
          getAdminDashboardStats(),
          getAdminOrders(),
          getAdminDrivers(),
        ]);
        if (!active) return;
        setStats(s);
        setOngoingOrders(
          orders
            .filter((o) => o.status !== "completed" && o.status !== "cancelled")
            .slice(0, 6)
        );
        setPendingQueue(drivers.filter((d) => d.status === "pending").slice(0, 5));
      } catch (err) {
        console.error("Gagal memuat ringkasan admin:", err);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [adminReady]);

  return (
    <AdminLayout
      title="Ringkasan Operasional"
      subtitle="Pantauan harian layanan pesan-antar lokal dari database Supabase"
      actions={
        <span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-200 px-3.5 py-1.5 text-xs font-semibold text-emerald-700">
          <span className="w-2 h-2 rounded-full bg-emerald-500" />
          Layanan Aktif
        </span>
      }
    >
      {loading ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-12 flex items-center justify-center gap-2 text-slate-500 text-sm">
          <Loader2 className="w-5 h-5 animate-spin text-orange-500" />
          <span>Memuat data operasional...</span>
        </div>
      ) : (
        <>
          {/* 4 KPI Stat Cards (2x2 on mobile, 4 cols on desktop) */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-5">
            <article className="rounded-2xl bg-white border border-slate-200 p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-500">
                  Pesanan Hari Ini
                </span>
                <span className="w-8 h-8 rounded-lg bg-orange-50 text-orange-500 inline-flex items-center justify-center">
                  <ShoppingBag className="w-4 h-4" />
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-3xl font-bold text-slate-900 tabular-nums">
                  {stats.ordersToday}
                </span>
                <span className="text-xs text-slate-500">Total masuk</span>
              </div>
            </article>

            <article className="rounded-2xl bg-white border border-slate-200 p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-500">
                  Omzet Hari Ini
                </span>
                <span className="w-8 h-8 rounded-lg bg-orange-50 text-orange-500 inline-flex items-center justify-center">
                  <Banknote className="w-4 h-4" />
                </span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-2xl font-bold text-slate-900 tabular-nums">
                  {formatIDR(stats.revenueToday)}
                </span>
                <span className="text-xs text-slate-500">
                  Transaksi non-batal
                </span>
              </div>
            </article>

            <article className="rounded-2xl bg-white border border-slate-200 p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-500">
                  Driver Online
                </span>
                <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 inline-flex items-center justify-center">
                  <Bike className="w-4 h-4" />
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-3xl font-bold text-slate-900 tabular-nums">
                  {stats.onlineDrivers} / {stats.totalActiveDrivers}
                </span>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Siap Antar
                </span>
              </div>
            </article>

            <article className="rounded-2xl bg-white border border-slate-200 p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-500">
                  Antrean Verifikasi Driver
                </span>
                <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 inline-flex items-center justify-center">
                  <Clock className="w-4 h-4" />
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-3xl font-bold text-slate-900 tabular-nums">
                  {stats.pendingDrivers}
                </span>
                <Link
                  href="/admin/drivers"
                  className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 text-amber-700 px-2.5 py-0.5 text-xs font-semibold hover:bg-amber-100"
                >
                  Perlu ditinjau
                </Link>
              </div>
            </article>
          </section>

          {/* 2-Column Split */}
          <section className="grid grid-cols-1 lg:grid-cols-[13fr_7fr] gap-6 items-start">
            <article className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Pesanan Sedang Berlangsung
                  </h2>
                  <p className="text-xs text-slate-500">
                    Pantauan transaksi aktif lintas warung &amp; kurir
                  </p>
                </div>
                <Link
                  href="/admin/orders"
                  className="text-xs font-semibold text-orange-600 hover:text-orange-700 inline-flex items-center gap-1"
                >
                  Lihat Semua <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              {/* Mobile Card List */}
              <div className="md:hidden divide-y divide-slate-100">
                {ongoingOrders.length === 0 ? (
                  <p className="px-4 py-8 text-center text-xs text-slate-500">
                    Belum ada pesanan aktif saat ini.
                  </p>
                ) : (
                  ongoingOrders.map((o) => (
                    <div key={o.id} className="px-4 py-3.5 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-700">
                          {o.order_code}
                        </span>
                        <span className="inline-flex items-center rounded-full bg-amber-50 text-amber-700 border border-amber-200 px-2.5 py-0.5 text-[11px] font-semibold">
                          {o.status}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-col min-w-0">
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {o.customer?.full_name || "Pelanggan"}
                          </span>
                          <span className="text-xs text-slate-500 truncate">
                            {o.branch?.merchants?.name || "-"} •{" "}
                            {o.driver?.profiles?.full_name || "Belum Ada Driver"}
                          </span>
                        </div>
                        <Link
                          href="/admin/orders"
                          className="text-xs font-semibold text-orange-600 hover:underline shrink-0"
                        >
                          Kelola
                        </Link>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                      <th className="py-3 pl-6 pr-3">Kode Order</th>
                      <th className="py-3 px-3">Pelanggan</th>
                      <th className="py-3 px-3">Warung</th>
                      <th className="py-3 px-3">Driver</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 pl-3 pr-6 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {ongoingOrders.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="py-8 text-center text-xs text-slate-500"
                        >
                          Belum ada pesanan aktif saat ini.
                        </td>
                      </tr>
                    ) : (
                      ongoingOrders.map((o) => (
                        <tr key={o.id} className="hover:bg-slate-50/70">
                          <td className="py-3.5 pl-6 pr-3 font-mono text-xs font-medium text-slate-700">
                            {o.order_code}
                          </td>
                          <td className="py-3.5 px-3 font-medium text-slate-900">
                            {o.customer?.full_name || "Pelanggan"}
                          </td>
                          <td className="py-3.5 px-3 text-slate-600">
                            {o.branch?.merchants?.name || "-"}
                          </td>
                          <td className="py-3.5 px-3 text-slate-600">
                            {o.driver?.profiles?.full_name || "Belum Ada"}
                          </td>
                          <td className="py-3.5 px-3">
                            <span className="inline-flex items-center rounded-full bg-amber-50 text-amber-700 border border-amber-200 px-2.5 py-0.5 text-xs font-semibold">
                              {o.status}
                            </span>
                          </td>
                          <td className="py-3.5 pl-3 pr-6 text-right">
                            <Link
                              href="/admin/orders"
                              className="text-xs font-semibold text-orange-600 hover:underline"
                            >
                              Kelola
                            </Link>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </article>

            <article className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Antrean Verifikasi Driver
                  </h2>
                  <p className="text-xs text-slate-500">
                    Calon mitra menunggu persetujuan
                  </p>
                </div>
                <Link
                  href="/admin/drivers"
                  className="text-xs font-semibold text-orange-600 hover:underline"
                >
                  Buka
                </Link>
              </div>
              <div className="divide-y divide-slate-100">
                {pendingQueue.length === 0 ? (
                  <p className="px-6 py-8 text-center text-xs text-slate-500">
                    Tidak ada pendaftar driver yang menunggu.
                  </p>
                ) : (
                  pendingQueue.map((d) => (
                    <div
                      key={d.id}
                      className="px-6 py-4 flex items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {d.profiles?.full_name || "Calon Driver"}
                        </p>
                        <p className="text-xs text-slate-500">
                          {d.vehicle_brand} • {d.plate_number}
                        </p>
                      </div>
                      <Link
                        href="/admin/drivers"
                        className="rounded-lg bg-orange-50 text-orange-600 px-3 py-1.5 text-xs font-semibold hover:bg-orange-100"
                      >
                        Tinjau
                      </Link>
                    </div>
                  ))
                )}
              </div>
            </article>
          </section>
        </>
      )}
    </AdminLayout>
  );
}

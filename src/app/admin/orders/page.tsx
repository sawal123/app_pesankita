"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Search,
  MessageCircle,
  UserCheck,
  Loader2,
  X,
  ReceiptText,
  CheckCircle2,
} from "lucide-react";
import { AdminLayout, useAdminReady } from "@/components/admin/AdminLayout";
import {
  assignOrderDriver,
  getAdminDrivers,
  getAdminOrders,
  markAdminOrderPaid,
  updateAdminOrderStatus,
  type AdminOrderRow,
  type DriverWithProfile,
} from "@/lib/supabase/queries/admin";
import { createWhatsAppLink, formatIDR } from "@/lib/utils/format";

export default function AdminOrdersPage() {
  const adminReady = useAdminReady();
  const [orders, setOrders] = useState<AdminOrderRow[]>([]);
  const [activeDrivers, setActiveDrivers] = useState<DriverWithProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  const [filter, setFilter] = useState("semua");
  const [query, setQuery] = useState("");

  // Assign driver modal
  const [assignTarget, setAssignTarget] = useState<AdminOrderRow | null>(null);
  const [selectedDriverId, setSelectedDriverId] = useState("");
  const [assignError, setAssignError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [ordersData, driversData] = await Promise.all([
        getAdminOrders(),
        getAdminDrivers(),
      ]);
      setOrders(ordersData);
      setActiveDrivers(driversData.filter((d) => d.status === "active"));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal memuat data pesanan."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!adminReady) return;
    loadData();
  }, [adminReady, loadData]);

  const handleStatusChange = async (orderId: string, nextStatus: string) => {
    setBusyOrderId(orderId);
    setErrorMsg(null);
    try {
      await updateAdminOrderStatus(orderId, nextStatus);
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal memperbarui status pesanan."
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleMarkPaid = async (orderId: string) => {
    setBusyOrderId(orderId);
    setErrorMsg(null);
    try {
      await markAdminOrderPaid(orderId);
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal mengonfirmasi pembayaran pesanan."
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTarget || !selectedDriverId) return;
    setSubmitting(true);
    setAssignError(null);
    try {
      await assignOrderDriver(assignTarget.id, selectedDriverId);
      setAssignTarget(null);
      setSelectedDriverId("");
      await loadData();
    } catch (err) {
      setAssignError(
        err instanceof Error ? err.message : "Gagal menugaskan driver."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = orders.filter((o) => {
    const matchStatus = filter === "semua" || o.status === filter;
    const customerName = o.customer?.full_name ?? "";
    const matchQuery =
      !query.trim() ||
      o.order_code.toLowerCase().includes(query.toLowerCase()) ||
      customerName.toLowerCase().includes(query.toLowerCase());
    return matchStatus && matchQuery;
  });

  return (
    <AdminLayout
      title="Manajemen Pesanan"
      subtitle="Pantau seluruh order, tugaskan driver manual, ubah status, dan hubungi via WhatsApp"
    >
      {errorMsg ? (
        <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 text-sm">
          {errorMsg}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: "semua", label: "Semua" },
            { id: "pending", label: "Pending" },
            { id: "cooking", label: "Dimasak" },
            { id: "ready", label: "Siap Diambil" },
            { id: "delivering", label: "Diantar" },
            { id: "completed", label: "Selesai" },
            { id: "cancelled", label: "Dibatalkan" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer ${
                filter === t.id
                  ? "bg-slate-900 text-white"
                  : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-2 rounded-xl bg-white border border-slate-200 px-3 py-2 w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari kode order atau pelanggan..."
            className="w-full text-sm bg-transparent focus:outline-none"
          />
        </label>
      </div>

      {loading ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-12 flex items-center justify-center gap-2 text-slate-500 text-sm">
          <Loader2 className="w-5 h-5 animate-spin text-orange-500" />
          <span>Memuat pesanan...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-12 text-center flex flex-col items-center gap-2">
          <ReceiptText className="w-10 h-10 text-slate-300" />
          <p className="text-sm font-semibold text-slate-800">
            Belum ada pesanan yang sesuai filter
          </p>
        </div>
      ) : (
        <>
          {/* Mobile Card List */}
          <div className="md:hidden flex flex-col gap-3">
            {filtered.map((o) => {
              const isTerminal =
                o.status === "completed" || o.status === "cancelled";
              const isBusy = busyOrderId === o.id;
              return (
                <article
                  key={o.id}
                  className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-700">
                        {o.order_code}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          o.payment_status === "paid"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {o.payment_method.toUpperCase()} ·{" "}
                        {o.payment_status === "paid" ? "Lunas" : "Belum Lunas"}
                      </span>
                    </div>
                    <select
                      value={o.status}
                      disabled={isTerminal || isBusy}
                      onChange={(e) => handleStatusChange(o.id, e.target.value)}
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 disabled:opacity-60"
                    >
                      <option value="pending">pending</option>
                      <option value="cooking">cooking</option>
                      <option value="ready">ready</option>
                      <option value="delivering">delivering</option>
                      <option value="completed">completed</option>
                      <option value="cancelled">cancelled</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-semibold text-slate-900">
                      {o.customer?.full_name || "Pelanggan"}
                    </span>
                    <span className="text-xs text-slate-500">
                      {o.branch?.merchants?.name || "-"} •{" "}
                      {o.branch?.branch_name || "-"}
                    </span>
                    <span className="text-xs text-slate-500">
                      Driver:{" "}
                      {o.driver?.profiles?.full_name || "Belum Ditugaskan"}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <span className="text-sm font-bold text-slate-900 tabular-nums">
                      {formatIDR(Number(o.total_amount))}
                    </span>
                    <div className="inline-flex flex-wrap items-center gap-2">
                      {o.payment_status !== "paid" &&
                      o.status !== "cancelled" ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleMarkPaid(o.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-sky-50 text-sky-700 px-2.5 py-1.5 text-xs font-semibold disabled:opacity-60 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Lunas
                        </button>
                      ) : null}
                      {!isTerminal ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setAssignTarget(o);
                            setSelectedDriverId(o.driver_id ?? "");
                            setAssignError(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-orange-50 text-orange-600 px-2.5 py-1.5 text-xs font-semibold disabled:opacity-60 cursor-pointer"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          Tugaskan
                        </button>
                      ) : null}
                      {o.customer?.phone ? (
                        <a
                          href={createWhatsAppLink(
                            o.customer.phone,
                            `Halo ${o.customer.full_name}, terkait pesanan ${o.order_code}`
                          )}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 text-emerald-700 px-2.5 py-1.5 text-xs font-semibold"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          WA
                        </a>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block rounded-2xl bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <th className="py-3.5 pl-6 pr-3">Kode Order</th>
                <th className="py-3.5 px-3">Pelanggan</th>
                <th className="py-3.5 px-3">Warung &amp; Cabang</th>
                <th className="py-3.5 px-3">Driver</th>
                <th className="py-3.5 px-3">Pembayaran</th>
                <th className="py-3.5 px-3">Status</th>
                <th className="py-3.5 px-3">Total</th>
                <th className="py-3.5 pl-3 pr-6 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.map((o) => {
                const isTerminal =
                  o.status === "completed" || o.status === "cancelled";
                const isBusy = busyOrderId === o.id;
                return (
                <tr key={o.id} className="hover:bg-slate-50/70">
                  <td className="py-4 pl-6 pr-3 font-mono text-xs font-medium text-slate-700">
                    {o.order_code}
                  </td>
                  <td className="py-4 px-3 font-medium text-slate-900">
                    {o.customer?.full_name || "Pelanggan"}
                  </td>
                  <td className="py-4 px-3 text-slate-600">
                    {o.branch?.merchants?.name || "-"} •{" "}
                    {o.branch?.branch_name || "-"}
                  </td>
                  <td className="py-4 px-3 text-slate-600">
                    {o.driver?.profiles?.full_name || "Belum Ditugaskan"}
                  </td>
                  <td className="py-4 px-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        o.payment_status === "paid"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {o.payment_method.toUpperCase()} ·{" "}
                      {o.payment_status === "paid" ? "Lunas" : "Belum Lunas"}
                    </span>
                  </td>
                  <td className="py-4 px-3">
                    <select
                      value={o.status}
                      disabled={isTerminal || isBusy}
                      onChange={(e) => handleStatusChange(o.id, e.target.value)}
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 disabled:opacity-60"
                    >
                      <option value="pending">pending</option>
                      <option value="cooking">cooking</option>
                      <option value="ready">ready</option>
                      <option value="delivering">delivering</option>
                      <option value="completed">completed</option>
                      <option value="cancelled">cancelled</option>
                    </select>
                  </td>
                  <td className="py-4 px-3 font-semibold text-slate-900 tabular-nums">
                    {formatIDR(Number(o.total_amount))}
                  </td>
                  <td className="py-4 pl-3 pr-6 text-right">
                    <div className="inline-flex items-center gap-2">
                      {o.payment_status !== "paid" &&
                      o.status !== "cancelled" ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleMarkPaid(o.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-sky-50 text-sky-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-sky-100 disabled:opacity-60 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Tandai Lunas
                        </button>
                      ) : null}
                      {!isTerminal ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setAssignTarget(o);
                            setSelectedDriverId(o.driver_id ?? "");
                            setAssignError(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-orange-50 text-orange-600 px-2.5 py-1.5 text-xs font-semibold hover:bg-orange-100 disabled:opacity-60 cursor-pointer"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          Tugaskan Driver
                        </button>
                      ) : null}
                      {o.customer?.phone ? (
                        <a
                          href={createWhatsAppLink(
                            o.customer.phone,
                            `Halo ${o.customer.full_name}, terkait pesanan ${o.order_code}`
                          )}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 text-emerald-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-emerald-100"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          WA
                        </a>
                      ) : null}
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}

      {/* Modal Tugaskan Driver */}
      {assignTarget ? (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleAssign}
            className="bg-white rounded-2xl max-w-md w-full p-6 flex flex-col gap-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-base font-bold text-slate-900">
                Tugaskan Driver: {assignTarget.order_code}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setAssignTarget(null);
                  setAssignError(null);
                }}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {assignError ? (
              <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2.5 text-xs">
                {assignError}
              </div>
            ) : null}

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Pilih Driver Aktif
              </span>
              <select
                required
                value={selectedDriverId}
                onChange={(e) => setSelectedDriverId(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">-- Pilih Driver --</option>
                {activeDrivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.profiles?.full_name || "Driver"} • {d.plate_number} (
                    {d.is_online ? "Online" : "Offline"})
                  </option>
                ))}
              </select>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-slate-900 text-white py-2.5 text-sm font-semibold hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? "Menyimpan..." : "Simpan Penugasan"}
            </button>
          </form>
        </div>
      ) : null}
    </AdminLayout>
  );
}

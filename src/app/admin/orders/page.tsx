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
  Eye,
  MapPin,
  Store,
  Bike,
  User,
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

  // Order detail modal
  const [detailTarget, setDetailTarget] = useState<AdminOrderRow | null>(null);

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
                      <option value={o.status}>{o.status}</option>
                      {o.status === "pending" && <option value="cooking">cooking</option>}
                      {o.status === "cooking" && <option value="ready">ready</option>}
                      {o.status === "ready" && o.driver_id && <option value="delivering">delivering</option>}
                      {o.status === "delivering" && o.payment_status === "paid" && <option value="completed">completed</option>}
                      {!isTerminal && <option value="cancelled">cancelled</option>}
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
                      <button
                        type="button"
                        onClick={() => setDetailTarget(o)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white text-slate-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Detail
                      </button>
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
                    <button
                      type="button"
                      onClick={() => setDetailTarget(o)}
                      className="text-left font-mono font-semibold text-orange-600 hover:underline cursor-pointer"
                    >
                      {o.order_code}
                    </button>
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
                      <button
                        type="button"
                        onClick={() => setDetailTarget(o)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white text-slate-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Detail
                      </button>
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

      {/* Modal Detail Transaksi Pesanan */}
      {detailTarget ? (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 flex flex-col gap-5 max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base font-bold text-slate-900">
                    Detail Transaksi {detailTarget.order_code}
                  </h2>
                  <span className="rounded-full bg-slate-100 text-slate-700 px-2.5 py-0.5 text-xs font-semibold capitalize">
                    {detailTarget.status}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      detailTarget.payment_status === "paid"
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {detailTarget.payment_method.toUpperCase()} ·{" "}
                    {detailTarget.payment_status === "paid"
                      ? "Lunas"
                      : "Belum Lunas"}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Dibuat pada{" "}
                  {new Date(detailTarget.created_at).toLocaleString("id-ID", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Info Pelanggan, Warung, Driver */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex flex-col gap-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 inline-flex items-center gap-1">
                  <User className="w-3 h-3" /> Pelanggan
                </span>
                <p className="text-sm font-bold text-slate-900">
                  {detailTarget.customer?.full_name || "Pelanggan"}
                </p>
                <p className="text-xs text-slate-500 font-mono">
                  {detailTarget.customer?.phone || "—"}
                </p>
                {detailTarget.customer?.phone ? (
                  <a
                    href={createWhatsAppLink(
                      detailTarget.customer.phone,
                      `Halo ${detailTarget.customer.full_name}, terkait pesanan ${detailTarget.order_code}`
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> Chat WA
                  </a>
                ) : null}
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex flex-col gap-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 inline-flex items-center gap-1">
                  <Store className="w-3 h-3" /> Warung
                </span>
                <p className="text-sm font-bold text-slate-900">
                  {detailTarget.branch?.merchants?.name || "—"}
                </p>
                <p className="text-xs text-slate-600">
                  {detailTarget.branch?.branch_name || "—"}
                </p>
                {detailTarget.branch?.phone_wa ? (
                  <a
                    href={createWhatsAppLink(
                      detailTarget.branch.phone_wa,
                      `Halo ${detailTarget.branch.merchants?.name}, terkait pesanan ${detailTarget.order_code}`
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WA Warung
                  </a>
                ) : null}
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex flex-col gap-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 inline-flex items-center gap-1">
                  <Bike className="w-3 h-3" /> Driver
                </span>
                <p className="text-sm font-bold text-slate-900">
                  {detailTarget.driver?.profiles?.full_name || "Belum Ditugaskan"}
                </p>
                <p className="text-xs text-slate-500 font-mono">
                  {detailTarget.driver?.plate_number || "—"}
                </p>
                {detailTarget.driver?.profiles?.phone ? (
                  <a
                    href={createWhatsAppLink(
                      detailTarget.driver.profiles.phone,
                      `Halo ${detailTarget.driver.profiles.full_name}, terkait pengantaran ${detailTarget.order_code}`
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WA Driver
                  </a>
                ) : null}
              </div>
            </div>

            {/* Rute & Alamat */}
            <div className="rounded-xl border border-slate-200 p-4 flex flex-col gap-2.5 text-xs">
              <div className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-orange-500 shrink-0 mt-0.5" />
                <div>
                  <span className="text-slate-400 block">Titik Jemput (Warung)</span>
                  <span className="text-slate-800 font-medium">
                    {detailTarget.pickup_address}
                  </span>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <span className="text-slate-400 block">
                    Alamat Pengantaran ({detailTarget.distance_km} km)
                  </span>
                  <span className="text-slate-800 font-medium">
                    {detailTarget.dropoff_address}
                  </span>
                </div>
              </div>
              {detailTarget.customer_note ? (
                <div className="rounded-lg bg-amber-50 border border-amber-200/70 px-3 py-2 text-amber-900">
                  <strong>Catatan Pelanggan:</strong> {detailTarget.customer_note}
                </div>
              ) : null}
              {detailTarget.cancel_reason ? (
                <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-rose-800">
                  <strong>Alasan Pembatalan:</strong> {detailTarget.cancel_reason}
                </div>
              ) : null}
            </div>

            {/* Daftar Item Pesanan */}
            <div className="flex flex-col gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Item Pesanan ({detailTarget.order_items?.length ?? 0})
              </h3>
              <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
                {(detailTarget.order_items ?? []).length === 0 ? (
                  <div className="p-4 text-xs text-slate-500 text-center">
                    Detail item tidak tersedia.
                  </div>
                ) : (
                  (detailTarget.order_items ?? []).map((item) => {
                    const spice =
                      typeof item.selected_options?.spice_level === "string"
                        ? item.selected_options.spice_level
                        : null;
                    return (
                      <div
                        key={item.id}
                        className="p-3 flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 text-sm">
                            {item.quantity}× {item.menu_name_snapshot}
                          </p>
                          <p className="text-slate-500 tabular-nums">
                            @ {formatIDR(Number(item.unit_price_snapshot))}
                            {spice ? ` · ${spice}` : ""}
                          </p>
                          {item.item_note ? (
                            <p className="text-slate-600 italic mt-0.5">
                              Catatan: {item.item_note}
                            </p>
                          ) : null}
                        </div>
                        <span className="font-semibold text-slate-900 tabular-nums shrink-0">
                          {formatIDR(
                            Number(item.unit_price_snapshot) * item.quantity
                          )}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Rincian Biaya */}
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-col gap-1.5 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal Makanan</span>
                <span className="tabular-nums">
                  {formatIDR(Number(detailTarget.subtotal_amount))}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Ongkos Kirim ({detailTarget.distance_km} km)</span>
                <span className="tabular-nums">
                  {formatIDR(Number(detailTarget.delivery_fee))}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Biaya Layanan</span>
                <span className="tabular-nums">
                  {formatIDR(Number(detailTarget.app_fee))}
                </span>
              </div>
              {Number(detailTarget.discount_amount) > 0 ? (
                <div className="flex justify-between text-emerald-700 font-medium">
                  <span>Diskon Promo</span>
                  <span className="tabular-nums">
                    -{formatIDR(Number(detailTarget.discount_amount))}
                  </span>
                </div>
              ) : null}
              <div className="h-px bg-slate-200 my-1" />
              <div className="flex justify-between text-sm font-bold text-slate-900">
                <span>Total Pembayaran</span>
                <span className="tabular-nums">
                  {formatIDR(Number(detailTarget.total_amount))}
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </AdminLayout>
  );
}

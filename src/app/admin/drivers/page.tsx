"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  XCircle,
  Eye,
  X,
  Loader2,
  Ban,
  Bike,
} from "lucide-react";
import { AdminLayout, useAdminReady } from "@/components/admin/AdminLayout";
import {
  getAdminDrivers,
  getPendingTopupRequests,
  getSignedDriverDocUrl,
  reviewDriverTopup,
  verifyDriverStatus,
  type DriverWithProfile,
  type TopupRequestWithDriver,
} from "@/lib/supabase/queries/admin";
import type { DriverStatus } from "@/types/database";
import { formatIDR } from "@/lib/utils/format";

export default function AdminDriversPage() {
  const adminReady = useAdminReady();
  const [drivers, setDrivers] = useState<DriverWithProfile[]>([]);
  const [topupRequests, setTopupRequests] = useState<TopupRequestWithDriver[]>([]);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | DriverStatus>("all");

  const [inspecting, setInspecting] = useState<DriverWithProfile | null>(null);
  const [docUrls, setDocUrls] = useState<Record<string, string | null>>({});
  const [docsLoading, setDocsLoading] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const inspectRequestRef = useRef(0);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [driverData, topupData] = await Promise.all([
        getAdminDrivers(),
        getPendingTopupRequests(),
      ]);
      setDrivers(driverData);
      setTopupRequests(topupData);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal memuat data driver."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!adminReady) return;
    loadData();
  }, [adminReady, loadData]);

  const openInspector = async (driver: DriverWithProfile) => {
    const reqId = ++inspectRequestRef.current;
    setInspecting(driver);
    setRejectReason(driver.rejection_reason ?? "");
    setDocUrls({});
    setModalError(null);
    setDocsLoading(true);
    try {
      const [ktp, sim, stnk, selfie] = await Promise.all([
        getSignedDriverDocUrl(driver.ktp_url),
        getSignedDriverDocUrl(driver.sim_url),
        getSignedDriverDocUrl(driver.stnk_url),
        getSignedDriverDocUrl(driver.selfie_ktp_url),
      ]);
      if (inspectRequestRef.current !== reqId) return;
      setDocUrls({ ktp, sim, stnk, selfie });
    } catch (err) {
      if (inspectRequestRef.current !== reqId) return;
      setModalError(
        err instanceof Error ? err.message : "Gagal memuat dokumen driver."
      );
    } finally {
      if (inspectRequestRef.current === reqId) {
        setDocsLoading(false);
      }
    }
  };

  const handleVerify = async (status: DriverStatus) => {
    if (!inspecting) return;
    if (status === "rejected" && !rejectReason.trim()) {
      setModalError("Alasan penolakan wajib diisi sebelum menolak pendaftaran.");
      return;
    }
    setSubmitting(true);
    setModalError(null);
    try {
      await verifyDriverStatus({
        driverId: inspecting.id,
        userId: inspecting.user_id,
        status,
        rejectionReason: rejectReason.trim(),
      });
      setInspecting(null);
      setRejectReason("");
      setDocUrls({});
      await loadData();
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Gagal memperbarui status driver."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewTopup = async (requestId: string, approve: boolean) => {
    setReviewingId(requestId);
    setErrorMsg(null);
    try {
      await reviewDriverTopup(requestId, approve);
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal memproses pengajuan top-up."
      );
    } finally {
      setReviewingId(null);
    }
  };

  const filtered = drivers.filter((d) =>
    statusFilter === "all" ? true : d.status === statusFilter
  );

  return (
    <AdminLayout
      title="Mitra Driver & Verifikasi Dokumen"
      subtitle="Periksa 4 foto dokumen (KTP, SIM C, STNK, Selfie KTP) dan kelola status driver"
    >
      {errorMsg ? (
        <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 text-sm">
          {errorMsg}
        </div>
      ) : null}

      {topupRequests.length > 0 ? (
        <section className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Pengajuan Top-Up Deposit ({topupRequests.length})
            </h2>
            <p className="text-xs text-slate-500">
              Setujui hanya setelah dana benar-benar masuk. Persetujuan langsung
              menambah saldo deposit driver.
            </p>
          </div>

          {topupRequests.map((req) => (
            <div
              key={req.id}
              className="rounded-xl border border-slate-200 p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">
                  {req.drivers?.profiles?.full_name || "Driver"} ·{" "}
                  {req.drivers?.plate_number || "-"}
                </p>
                <p className="text-xs text-slate-500">
                  {formatIDR(Number(req.amount))} ·{" "}
                  {new Date(req.created_at).toLocaleString("id-ID", {
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                  {req.note ? ` · ${req.note}` : ""}
                </p>
                <p className="text-xs text-slate-500">
                  Saldo deposit saat ini:{" "}
                  {formatIDR(Number(req.drivers?.wallet_balance ?? 0))}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={reviewingId === req.id}
                  onClick={() => handleReviewTopup(req.id, true)}
                  className="rounded-xl bg-emerald-600 text-white px-4 py-2 text-xs font-semibold hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                >
                  {reviewingId === req.id ? "Memproses..." : "Setujui"}
                </button>
                <button
                  type="button"
                  disabled={reviewingId === req.id}
                  onClick={() => handleReviewTopup(req.id, false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                >
                  Tolak
                </button>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: "all", label: "Semua" },
          { id: "pending", label: "Menunggu Verifikasi" },
          { id: "active", label: "Aktif" },
          { id: "rejected", label: "Ditolak" },
          { id: "suspended", label: "Suspended" },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setStatusFilter(tab.id as "all" | DriverStatus)}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer ${
              statusFilter === tab.id
                ? "bg-slate-900 text-white"
                : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-12 flex items-center justify-center gap-2 text-slate-500 text-sm">
          <Loader2 className="w-5 h-5 animate-spin text-orange-500" />
          <span>Memuat data mitra driver...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-12 text-center flex flex-col items-center gap-2">
          <Bike className="w-10 h-10 text-slate-300" />
          <p className="text-sm font-semibold text-slate-800">
            Tidak ada data driver pada filter ini
          </p>
        </div>
      ) : (
        <>
          {/* Mobile Card List */}
          <div className="md:hidden flex flex-col gap-3">
            {filtered.map((d) => (
              <article
                key={d.id}
                className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {d.profiles?.full_name || "Tanpa Nama"}
                    </p>
                    <p className="text-xs text-slate-500">
                      {d.profiles?.phone || "-"}
                    </p>
                  </div>
                  <span
                    className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      d.status === "active"
                        ? "bg-emerald-50 text-emerald-700"
                        : d.status === "pending"
                        ? "bg-amber-50 text-amber-700"
                        : "bg-rose-50 text-rose-700"
                    }`}
                  >
                    {d.status === "active"
                      ? "Aktif"
                      : d.status === "pending"
                      ? "Menunggu"
                      : d.status === "rejected"
                      ? "Ditolak"
                      : "Suspended"}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="text-xs text-slate-600">
                    <span>{d.vehicle_brand}</span> •{" "}
                    <span className="font-mono font-medium">{d.plate_number}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openInspector(d)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Periksa
                  </button>
                </div>
              </article>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block rounded-2xl bg-white border border-slate-200 overflow-hidden">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <th className="py-3.5 pl-6 pr-3">Nama Driver</th>
                <th className="py-3.5 px-3">WhatsApp</th>
                <th className="py-3.5 px-3">Kendaraan</th>
                <th className="py-3.5 px-3">Plat Nomor</th>
                <th className="py-3.5 px-3">Status</th>
                <th className="py-3.5 pl-3 pr-6 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50/70">
                  <td className="py-4 pl-6 pr-3 font-semibold text-slate-900">
                    {d.profiles?.full_name || "Tanpa Nama"}
                  </td>
                  <td className="py-4 px-3 text-slate-600 tabular-nums">
                    {d.profiles?.phone || "-"}
                  </td>
                  <td className="py-4 px-3 text-slate-600">
                    {d.vehicle_brand} ({d.vehicle_type})
                  </td>
                  <td className="py-4 px-3 font-mono text-xs text-slate-700">
                    {d.plate_number}
                  </td>
                  <td className="py-4 px-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        d.status === "active"
                          ? "bg-emerald-50 text-emerald-700"
                          : d.status === "pending"
                          ? "bg-amber-50 text-amber-700"
                          : "bg-rose-50 text-rose-700"
                      }`}
                    >
                      {d.status === "active"
                        ? "Aktif"
                        : d.status === "pending"
                        ? "Menunggu Verifikasi"
                        : d.status === "rejected"
                        ? "Ditolak"
                        : "Suspended"}
                    </span>
                  </td>
                  <td className="py-4 pl-3 pr-6 text-right">
                    <button
                      type="button"
                      onClick={() => openInspector(d)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 text-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Periksa Dokumen
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}

      {/* Document Verification Modal */}
      {inspecting ? (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 flex flex-col gap-5 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Verifikasi Dokumen:{" "}
                  {inspecting.profiles?.full_name || "Driver"}
                </h2>
                <p className="text-xs text-slate-500">
                  {inspecting.vehicle_brand} • {inspecting.plate_number} •{" "}
                  {inspecting.address_domicile || "Domisili belum diisi"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setInspecting(null);
                  setDocUrls({});
                  setModalError(null);
                }}
                className="p-2 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalError ? (
              <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2.5 text-xs">
                {modalError}
              </div>
            ) : null}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                { key: "ktp", label: "Foto e-KTP" },
                { key: "sim", label: "Foto SIM C" },
                { key: "stnk", label: "Foto STNK" },
                { key: "selfie", label: "Selfie Pegang KTP" },
              ].map((doc) => {
                const url = docUrls[doc.key];
                return (
                  <div
                    key={doc.key}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-col gap-2"
                  >
                    {docsLoading ? (
                      <div className="h-32 rounded-lg bg-slate-200/70 flex items-center justify-center text-xs font-medium text-slate-500 gap-1.5">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Memuat dokumen...
                      </div>
                    ) : url ? (
                      <a href={url} target="_blank" rel="noreferrer">
                        <img
                          src={url}
                          alt={doc.label}
                          className="h-32 w-full rounded-lg object-cover"
                        />
                      </a>
                    ) : (
                      <div className="h-32 rounded-lg bg-slate-200/70 flex items-center justify-center text-xs font-medium text-slate-500">
                        Belum diunggah
                      </div>
                    )}
                    <span className="text-xs font-semibold text-slate-700">
                      {doc.label}
                    </span>
                  </div>
                );
              })}
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Alasan Penolakan (wajib diisi jika menolak)
              </span>
              <input
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Contoh: Foto STNK buram / masa berlaku habis"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              />
            </label>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-200">
              {inspecting.status === "active" ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleVerify("suspended")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-700 px-4 py-2 text-sm font-semibold hover:bg-amber-100 cursor-pointer"
                >
                  <Ban className="w-4 h-4" />
                  Suspend Driver
                </button>
              ) : null}
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleVerify("rejected")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 px-4 py-2 text-sm font-semibold hover:bg-rose-100 cursor-pointer"
              >
                <XCircle className="w-4 h-4" />
                Tolak Pendaftaran
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleVerify("active")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-4 py-2 text-sm font-semibold hover:bg-emerald-700 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                Setujui &amp; Aktifkan
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </AdminLayout>
  );
}

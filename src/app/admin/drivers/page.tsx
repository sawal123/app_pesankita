"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  XCircle,
  Eye,
  EyeOff,
  X,
  Loader2,
  Ban,
  Bike,
  Plus,
  UserPlus,
  Users,
  Wand2,
  Copy,
  Check,
  Clock,
} from "lucide-react";
import { AdminLayout, useAdminReady } from "@/components/admin/AdminLayout";
import {
  clearDriverCooldown,
  createDriverManual,
  createMerchantOwnerAccount,
  getAdminDrivers,
  getMerchantOwnerCandidates,
  getPendingTopupRequests,
  getSignedDriverDocUrl,
  reviewDriverTopup,
  verifyDriverStatus,
  type DriverWithProfile,
  type MerchantOwnerCandidate,
  type TopupRequestWithDriver,
} from "@/lib/supabase/queries/admin";
import type { DriverStatus, VehicleType } from "@/types/database";
import { formatIDR } from "@/lib/utils/format";

function generateDriverPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  let out = "KP-";
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export default function AdminDriversPage() {
  const adminReady = useAdminReady();
  const [drivers, setDrivers] = useState<DriverWithProfile[]>([]);
  const [candidates, setCandidates] = useState<MerchantOwnerCandidate[]>([]);
  const [topupRequests, setTopupRequests] = useState<TopupRequestWithDriver[]>([]);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | DriverStatus>("all");

  // Create Driver Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [accountMode, setAccountMode] = useState<"new" | "existing">("new");
  const [selectedUserId, setSelectedUserId] = useState("");
  const [driverName, setDriverName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [driverEmail, setDriverEmail] = useState("");
  const [driverPassword, setDriverPassword] = useState("");
  const [showDriverPassword, setShowDriverPassword] = useState(false);
  const [vehicleType, setVehicleType] = useState<VehicleType>("motor");
  const [vehicleBrand, setVehicleBrand] = useState("");
  const [vehicleYear, setVehicleYear] = useState("");
  const [plateNumber, setPlateNumber] = useState("");
  const [domicile, setDomicile] = useState("");
  const [creatingDriver, setCreatingDriver] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdCredentials, setCreatedCredentials] = useState<{
    name: string;
    email: string;
    password: string;
    plate: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  const [inspecting, setInspecting] = useState<DriverWithProfile | null>(null);
  const [docUrls, setDocUrls] = useState<Record<string, string | null>>({});
  const [docsLoading, setDocsLoading] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [clearingCooldownId, setClearingCooldownId] = useState<string | null>(
    null
  );
  const inspectRequestRef = useRef(0);

  const todayIsoDate = new Date().toISOString().slice(0, 10);

  const handleClearCooldown = async (driverId: string) => {
    setClearingCooldownId(driverId);
    setErrorMsg(null);
    try {
      await clearDriverCooldown(driverId);
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal mencabut masa jeda driver."
      );
    } finally {
      setClearingCooldownId(null);
    }
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [driverData, topupData, candidateData] = await Promise.all([
        getAdminDrivers(),
        getPendingTopupRequests(),
        getMerchantOwnerCandidates().catch(() => [] as MerchantOwnerCandidate[]),
      ]);
      setDrivers(driverData);
      setTopupRequests(topupData);
      setCandidates(candidateData);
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

  const existingDriverUserIds = new Set(drivers.map((d) => d.user_id));
  const availableUserCandidates = candidates.filter(
    (c) => !existingDriverUserIds.has(c.id)
  );

  const openCreateModal = () => {
    setAccountMode("new");
    setSelectedUserId(availableUserCandidates[0]?.id ?? "");
    setDriverName("");
    setDriverPhone("");
    setDriverEmail("");
    setDriverPassword("");
    setShowDriverPassword(false);
    setVehicleType("motor");
    setVehicleBrand("");
    setVehicleYear("");
    setPlateNumber("");
    setDomicile("");
    setCreateError(null);
    setShowCreateModal(true);
  };

  const handleCreateDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingDriver(true);
    setCreateError(null);

    try {
      if (!vehicleBrand.trim()) {
        throw new Error("Merek & tipe kendaraan wajib diisi.");
      }
      if (!plateNumber.trim()) {
        throw new Error("Nomor polisi (plat kendaraan) wajib diisi.");
      }

      const parsedYear = vehicleYear.trim() ? Number(vehicleYear) : undefined;
      if (
        parsedYear !== undefined &&
        (!Number.isInteger(parsedYear) || parsedYear < 1980 || parsedYear > 2100)
      ) {
        throw new Error("Tahun kendaraan tidak valid.");
      }

      let resolvedUserId = selectedUserId;
      let newCreds: {
        name: string;
        email: string;
        password: string;
        plate: string;
      } | null = null;

      if (accountMode === "new") {
        if (!driverName.trim()) {
          throw new Error("Nama lengkap driver wajib diisi.");
        }
        if (!driverEmail.trim()) {
          throw new Error("Email login driver wajib diisi.");
        }
        if (driverPassword.length < 6) {
          throw new Error("Kata sandi driver minimal 6 karakter.");
        }

        const created = await createMerchantOwnerAccount({
          full_name: driverName.trim(),
          email: driverEmail.trim().toLowerCase(),
          password: driverPassword,
          phone: driverPhone.trim() || undefined,
          role: "driver",
        });
        resolvedUserId = created.user_id;
        newCreds = {
          name: created.full_name,
          email: created.email,
          password: driverPassword,
          plate: plateNumber.trim().toUpperCase(),
        };
      }

      if (!resolvedUserId) {
        throw new Error("Pilih akun pengguna terlebih dahulu.");
      }

      await createDriverManual({
        user_id: resolvedUserId,
        vehicle_type: vehicleType,
        vehicle_brand: vehicleBrand.trim(),
        vehicle_year: parsedYear,
        plate_number: plateNumber.trim().toUpperCase(),
        address_domicile: domicile.trim() || undefined,
      });

      setShowCreateModal(false);
      if (newCreds) {
        setCreatedCredentials(newCreds);
        setCopiedCreds(false);
      }
      await loadData();
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === "object" &&
              err !== null &&
              "message" in err &&
              typeof (err as { message?: unknown }).message === "string"
            ? (err as { message: string }).message
            : "Gagal mendaftarkan driver baru.";
      setCreateError(msg);
    } finally {
      setCreatingDriver(false);
    }
  };

  const filtered = drivers.filter((d) =>
    statusFilter === "all" ? true : d.status === statusFilter
  );

  return (
    <AdminLayout
      title="Mitra Driver & Verifikasi Dokumen"
      subtitle="Periksa 4 foto dokumen (KTP, SIM C, STNK, Selfie KTP) dan kelola status driver"
      actions={
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 text-white px-4 py-2 text-xs font-semibold hover:bg-orange-600 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Daftarkan Driver Baru
        </button>
      }
    >
      {createdCredentials ? (
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-1 text-sm">
            <p className="font-bold text-emerald-900">
              Mitra Driver &amp; Akun Berhasil Dibuat!
            </p>
            <p className="text-emerald-800 text-xs">
              Bagikan info login ini kepada{" "}
              <span className="font-semibold">{createdCredentials.name}</span>{" "}
              ({createdCredentials.plate}) untuk masuk ke panel{" "}
              <span className="font-mono">/driver</span>:
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 font-mono text-xs text-emerald-900">
              <span>
                Email: <strong>{createdCredentials.email}</strong>
              </span>
              <span>
                Sandi: <strong>{createdCredentials.password}</strong>
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={async () => {
                const text = `Akun Mitra Driver Kita Pesan (${createdCredentials.name})\nEmail: ${createdCredentials.email}\nKata Sandi: ${createdCredentials.password}\nMasuk di: ${window.location.origin}/login`;
                await navigator.clipboard.writeText(text).catch(() => {});
                setCopiedCreds(true);
                setTimeout(() => setCopiedCreds(false), 2500);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 text-white px-3.5 py-2 text-xs font-semibold hover:bg-emerald-800 cursor-pointer"
            >
              {copiedCreds ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Tersalin
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Salin Info Login
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setCreatedCredentials(null)}
              aria-label="Tutup pemberitahuan"
              className="w-8 h-8 rounded-lg hover:bg-emerald-100 flex items-center justify-center text-emerald-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      ) : null}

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
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      d.status === "active"
                        ? "bg-emerald-100 text-emerald-800"
                        : d.status === "pending"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-rose-100 text-rose-800"
                    }`}
                  >
                    {d.status === "active" ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : null}
                    {d.status === "active"
                      ? "Terverifikasi · Aktif"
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
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      d.status === "pending"
                        ? "bg-slate-900 text-white"
                        : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {d.status === "pending" ? "Periksa" : "Detail"}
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
              {filtered.map((d) => {
                const inCooldown =
                  Boolean(d.cooldown_until) &&
                  new Date(d.cooldown_until!).getTime() > Date.now();
                const todayRejects =
                  d.daily_reject_date === todayIsoDate
                    ? Number(d.daily_reject_count ?? 0)
                    : 0;
                return (
                <tr key={d.id} className="hover:bg-slate-50/70">
                  <td className="py-4 pl-6 pr-3 font-semibold text-slate-900">
                    <div>{d.profiles?.full_name || "Tanpa Nama"}</div>
                    {todayRejects > 0 ? (
                      <span
                        className={`inline-flex items-center mt-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          todayRejects >= 5
                            ? "bg-rose-100 text-rose-700"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        Tolak hari ini: {todayRejects}x
                      </span>
                    ) : null}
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
                    <div className="flex flex-col items-start gap-0.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          d.status === "active"
                            ? "bg-emerald-100 text-emerald-800"
                            : d.status === "pending"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-rose-100 text-rose-800"
                        }`}
                      >
                        {d.status === "active" ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : null}
                        {d.status === "active"
                          ? "Terverifikasi · Aktif"
                          : d.status === "pending"
                          ? "Menunggu Verifikasi"
                          : d.status === "rejected"
                          ? "Ditolak"
                          : "Suspended"}
                      </span>
                      {inCooldown ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 text-rose-700 px-2 py-0.5 text-[10px] font-semibold mt-0.5">
                          <Clock className="w-3 h-3" />
                          Cooldown s/d{" "}
                          {new Date(d.cooldown_until!).toLocaleTimeString(
                            "id-ID",
                            { hour: "2-digit", minute: "2-digit" }
                          )}
                        </span>
                      ) : null}
                      {d.status === "active" && d.verified_at ? (
                        <span className="text-[11px] text-slate-400 pl-1">
                          Verifikasi:{" "}
                          {new Date(d.verified_at).toLocaleDateString("id-ID", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })}
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="py-4 pl-3 pr-6 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {inCooldown ? (
                        <button
                          type="button"
                          disabled={clearingCooldownId === d.id}
                          onClick={() => handleClearCooldown(d.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                        >
                          {clearingCooldownId === d.id
                            ? "Mencabut..."
                            : "Cabut Jeda"}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => openInspector(d)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                          d.status === "pending"
                            ? "bg-slate-900 text-white hover:bg-slate-800"
                            : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {d.status === "pending"
                          ? "Periksa Dokumen"
                          : "Lihat Detail"}
                      </button>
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

      {/* Document Verification Modal */}
      {inspecting ? (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 flex flex-col gap-5 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {inspecting.status === "active"
                    ? "Detail Mitra Driver"
                    : "Verifikasi Dokumen"}
                  : {inspecting.profiles?.full_name || "Driver"}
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

            {/* Banner Status Verifikasi */}
            {inspecting.status === "active" ? (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-emerald-900">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <div>
                    <p className="text-sm font-bold leading-tight">
                      Sudah Terverifikasi &amp; Aktif
                    </p>
                    <p className="text-xs text-emerald-700 mt-0.5">
                      {inspecting.verified_at
                        ? `Diverifikasi pada ${new Date(
                            inspecting.verified_at
                          ).toLocaleString("id-ID", {
                            day: "numeric",
                            month: "long",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}`
                        : "Akun driver telah disetujui admin."}
                    </p>
                  </div>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold shrink-0 ${
                    inspecting.is_online
                      ? "bg-emerald-600 text-white"
                      : "bg-white border border-emerald-200 text-emerald-700"
                  }`}
                >
                  {inspecting.is_online ? "Online" : "Offline"}
                </span>
              </div>
            ) : inspecting.status === "suspended" ? (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 flex items-center gap-2.5 text-amber-900">
                <Ban className="w-5 h-5 text-amber-600 shrink-0" />
                <div>
                  <p className="text-sm font-bold leading-tight">
                    Akun Driver Ditangguhkan (Suspended)
                  </p>
                  <p className="text-xs text-amber-700 mt-0.5">
                    Driver tidak dapat menerima order sampai diaktifkan kembali.
                  </p>
                </div>
              </div>
            ) : inspecting.status === "rejected" ? (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 flex items-center gap-2.5 text-rose-900">
                <XCircle className="w-5 h-5 text-rose-600 shrink-0" />
                <div>
                  <p className="text-sm font-bold leading-tight">
                    Pendaftaran Ditolak
                  </p>
                  {inspecting.rejection_reason ? (
                    <p className="text-xs text-rose-700 mt-0.5">
                      Alasan: {inspecting.rejection_reason}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900">
                <strong>Menunggu Verifikasi Admin:</strong> Periksa 4 foto
                dokumen di bawah sebelum menyetujui atau menolak pendaftaran.
              </div>
            )}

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

            {inspecting.status === "pending" ||
            inspecting.status === "rejected" ? (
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
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-200">
              {inspecting.status === "active" ? (
                <>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleVerify("suspended")}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-700 px-4 py-2 text-sm font-semibold hover:bg-amber-100 cursor-pointer"
                  >
                    <Ban className="w-4 h-4" />
                    Suspend Driver
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInspecting(null);
                      setDocUrls({});
                      setModalError(null);
                    }}
                    className="rounded-xl bg-slate-900 text-white px-5 py-2 text-sm font-semibold hover:bg-slate-800 cursor-pointer"
                  >
                    Tutup
                  </button>
                </>
              ) : inspecting.status === "suspended" ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setInspecting(null);
                      setDocUrls({});
                      setModalError(null);
                    }}
                    className="rounded-xl border border-slate-200 text-slate-700 px-4 py-2 text-sm font-semibold hover:bg-slate-50 cursor-pointer"
                  >
                    Tutup
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleVerify("active")}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-4 py-2 text-sm font-semibold hover:bg-emerald-700 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Aktifkan Kembali
                  </button>
                </>
              ) : (
                <>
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
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal Daftarkan Driver Baru */}
      {showCreateModal ? (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateDriver}
            className="bg-white rounded-2xl max-w-lg w-full p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Daftarkan Mitra Driver Baru
                </h2>
                <p className="text-xs text-slate-500">
                  Driver yang dibuat oleh Admin langsung berstatus{" "}
                  <strong>Aktif</strong> dan siap menerima order.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowCreateModal(false);
                  setCreateError(null);
                }}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {createError ? (
              <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2.5 text-xs">
                {createError}
              </div>
            ) : null}

            {/* Akun Driver */}
            <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  Akun Mitra Driver
                </span>
                <div className="inline-flex rounded-lg bg-slate-200/80 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setAccountMode("new")}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                      accountMode === "new"
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Buat Akun Baru
                  </button>
                  <button
                    type="button"
                    onClick={() => setAccountMode("existing")}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                      accountMode === "existing"
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    Akun Sudah Ada
                  </button>
                </div>
              </div>

              {accountMode === "new" ? (
                <div className="flex flex-col gap-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-semibold text-slate-700">
                        Nama Lengkap Driver
                      </span>
                      <input
                        type="text"
                        required
                        value={driverName}
                        onChange={(e) => setDriverName(e.target.value)}
                        placeholder="Contoh: Budi Santoso"
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-semibold text-slate-700">
                        No. HP / WhatsApp
                      </span>
                      <input
                        type="tel"
                        value={driverPhone}
                        onChange={(e) => setDriverPhone(e.target.value)}
                        placeholder="0812xxxxxxxx"
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-semibold text-slate-700">
                        Email Login Driver
                      </span>
                      <input
                        type="email"
                        required
                        value={driverEmail}
                        onChange={(e) => setDriverEmail(e.target.value)}
                        placeholder="driver@contoh.com"
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700">
                          Kata Sandi
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setDriverPassword(generateDriverPassword());
                            setShowDriverPassword(true);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-600 hover:text-orange-700 cursor-pointer"
                        >
                          <Wand2 className="w-3 h-3" />
                          Acak
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          type={showDriverPassword ? "text" : "password"}
                          required
                          minLength={6}
                          value={driverPassword}
                          onChange={(e) => setDriverPassword(e.target.value)}
                          placeholder="Min. 6 karakter"
                          className="w-full rounded-xl border border-slate-200 bg-white pl-3 pr-9 py-2 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowDriverPassword((v) => !v)}
                          aria-label={
                            showDriverPassword
                              ? "Sembunyikan sandi"
                              : "Tampilkan sandi"
                          }
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          {showDriverPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </label>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    Akun langsung aktif (tanpa konfirmasi email) dengan status
                    mitra driver.
                  </span>
                </div>
              ) : (
                <label className="flex flex-col gap-1">
                  {availableUserCandidates.length === 0 ? (
                    <p className="text-xs text-slate-500 py-1">
                      Semua pengguna terdaftar sudah menjadi driver. Gunakan tab{" "}
                      <strong>Buat Akun Baru</strong>.
                    </p>
                  ) : (
                    <select
                      required
                      value={selectedUserId}
                      onChange={(e) => setSelectedUserId(e.target.value)}
                      className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                    >
                      {availableUserCandidates.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.full_name || "Pengguna"}
                          {c.phone ? ` (${c.phone})` : ""}
                        </option>
                      ))}
                    </select>
                  )}
                </label>
              )}
            </div>

            {/* Data Kendaraan */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-700">
                  Jenis Kendaraan
                </span>
                <select
                  value={vehicleType}
                  onChange={(e) =>
                    setVehicleType(e.target.value as VehicleType)
                  }
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                >
                  <option value="motor">Motor</option>
                  <option value="mobil">Mobil</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-700">
                  Nomor Polisi / Plat
                </span>
                <input
                  type="text"
                  required
                  value={plateNumber}
                  onChange={(e) => setPlateNumber(e.target.value.toUpperCase())}
                  placeholder="Contoh: BK 1234 ABC"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono uppercase"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="text-xs font-semibold text-slate-700">
                  Merek &amp; Tipe Kendaraan
                </span>
                <input
                  type="text"
                  required
                  value={vehicleBrand}
                  onChange={(e) => setVehicleBrand(e.target.value)}
                  placeholder="Contoh: Honda Beat Street"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-700">
                  Tahun (Opsional)
                </span>
                <input
                  type="number"
                  min="1980"
                  max="2100"
                  value={vehicleYear}
                  onChange={(e) => setVehicleYear(e.target.value)}
                  placeholder="2023"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-700">
                Alamat Domisili (Opsional)
              </span>
              <input
                type="text"
                value={domicile}
                onChange={(e) => setDomicile(e.target.value)}
                placeholder="Contoh: Jl. Helvetia Raya, Medan"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>

            <button
              type="submit"
              disabled={
                creatingDriver ||
                (accountMode === "existing" &&
                  availableUserCandidates.length === 0)
              }
              className="rounded-xl bg-orange-500 text-white py-2.5 text-sm font-semibold hover:bg-orange-600 disabled:opacity-60 cursor-pointer"
            >
              {creatingDriver
                ? "Mendaftarkan Driver..."
                : "Simpan & Aktifkan Driver"}
            </button>
          </form>
        </div>
      ) : null}
    </AdminLayout>
  );
}

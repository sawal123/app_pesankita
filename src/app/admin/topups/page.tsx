"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Wallet,
  Search,
  RefreshCw,
  Loader2,
  CheckCircle2,
  XCircle,
  Clock,
  Eye,
  X,
  MessageCircle,
  Plus,
  Copy,
  Check,
  ArrowUpRight,
} from "lucide-react";
import { AdminLayout, useAdminReady } from "@/components/admin/AdminLayout";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import {
  createAdminManualTopup,
  getAdminAllTopupRequests,
  getAdminAllWithdrawRequests,
  getAdminDrivers,
  reviewDriverTopup,
  reviewDriverWithdraw,
  type AdminTopupRow,
  type AdminWithdrawRow,
  type DriverWithProfile,
} from "@/lib/supabase/queries/admin";
import { createWhatsAppLink, formatIDR } from "@/lib/utils/format";
import type {
  TopupRequestStatus,
  WithdrawRequestStatus,
} from "@/types/database";

const TOPUP_SOURCES = [
  "Transfer Manual BCA",
  "Transfer Bank Lain (Mandiri / BRI / BNI)",
  "Tunai / Setor Langsung",
  "Voucher / Promo Driver",
  "Bonus Insentif",
  "Koreksi / Penyesuaian Saldo",
  "Lainnya",
];

const QUICK_AMOUNTS = [25000, 50000, 100000, 200000];

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getStatusBadge(status: TopupRequestStatus, isMidtrans = false) {
  if (status === "approved") {
    return {
      label: isMidtrans ? "Berhasil" : "Disetujui",
      cls: "bg-emerald-100 text-emerald-800",
      icon: CheckCircle2,
    };
  }
  if (status === "rejected") {
    return {
      label: isMidtrans ? "Gagal" : "Ditolak",
      cls: "bg-rose-100 text-rose-800",
      icon: XCircle,
    };
  }
  return {
    label: "Menunggu",
    cls: "bg-amber-100 text-amber-800",
    icon: Clock,
  };
}

function getWithdrawStatusBadge(status: WithdrawRequestStatus) {
  if (status === "approved") {
    return {
      label: "Berhasil",
      cls: "bg-emerald-100 text-emerald-800",
      icon: CheckCircle2,
    };
  }
  if (status === "rejected") {
    return {
      label: "Ditolak",
      cls: "bg-rose-100 text-rose-800",
      icon: XCircle,
    };
  }
  return {
    label: "Menunggu",
    cls: "bg-amber-100 text-amber-800",
    icon: Clock,
  };
}

export default function AdminTopupsPage() {
  const adminReady = useAdminReady();
  const [activeTab, setActiveTab] = useState<"topup" | "withdraw">("topup");
  const [rows, setRows] = useState<AdminTopupRow[]>([]);
  const [withdrawRows, setWithdrawRows] = useState<AdminWithdrawRow[]>([]);
  const [drivers, setDrivers] = useState<DriverWithProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | TopupRequestStatus>(
    "all"
  );
  const [withdrawStatusFilter, setWithdrawStatusFilter] = useState<
    "all" | WithdrawRequestStatus
  >("all");
  const [query, setQuery] = useState("");
  const [withdrawQuery, setWithdrawQuery] = useState("");
  const [detailTarget, setDetailTarget] = useState<AdminTopupRow | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const [confirmReview, setConfirmReview] = useState<{
    row: AdminTopupRow;
    approve: boolean;
    note?: string;
  } | null>(null);
  const [withdrawDetailTarget, setWithdrawDetailTarget] =
    useState<AdminWithdrawRow | null>(null);
  const [withdrawReviewNote, setWithdrawReviewNote] = useState("");
  const [confirmWithdrawReview, setConfirmWithdrawReview] = useState<{
    row: AdminWithdrawRow;
    approve: boolean;
    note?: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Modal Tambah Saldo Manual
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedDriverId, setSelectedDriverId] = useState("");
  const [sourceType, setSourceType] = useState(TOPUP_SOURCES[0]);
  const [customSource, setCustomSource] = useState("");
  const [amountInput, setAmountInput] = useState("50000");
  const [manualNote, setManualNote] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const loadTopups = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [data, withdraws, driverList] = await Promise.all([
        getAdminAllTopupRequests(),
        getAdminAllWithdrawRequests().catch(() => [] as AdminWithdrawRow[]),
        getAdminDrivers().catch(() => [] as DriverWithProfile[]),
      ]);
      setRows(data);
      setWithdrawRows(withdraws);
      setDrivers(driverList);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal memuat transaksi saldo driver."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const openCreateModal = () => {
    setSelectedDriverId(drivers[0]?.id ?? "");
    setSourceType(TOPUP_SOURCES[0]);
    setCustomSource("");
    setAmountInput("50000");
    setManualNote("");
    setCreateError(null);
    setShowCreateModal(true);
  };

  const handleCreateManualTopup = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    const parsedAmount = Number(amountInput);
    const resolvedSource =
      sourceType === "Lainnya" ? customSource.trim() : sourceType;

    if (!selectedDriverId) {
      setCreateError("Pilih driver terlebih dahulu.");
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setCreateError("Nominal saldo harus lebih besar dari 0.");
      return;
    }
    if (!resolvedSource) {
      setCreateError("Isi nama tipe / sumber saldo.");
      return;
    }

    setCreating(true);
    try {
      const newBalance = await createAdminManualTopup({
        driverId: selectedDriverId,
        amount: parsedAmount,
        sourceType: resolvedSource,
        note: manualNote.trim() || undefined,
      });
      const pickedDriver = drivers.find((d) => d.id === selectedDriverId);
      setShowCreateModal(false);
      setSuccessMsg(
        `Saldo ${pickedDriver?.profiles?.full_name || "Driver"} berhasil ditambah ${formatIDR(
          parsedAmount
        )} (${resolvedSource}). Saldo terbaru: ${formatIDR(newBalance)}.`
      );
      await loadTopups();
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : "Gagal menambahkan saldo driver."
      );
    } finally {
      setCreating(false);
    }
  };

  useEffect(() => {
    if (!adminReady) return;
    loadTopups();
  }, [adminReady, loadTopups]);

  const stats = useMemo(() => {
    const pending = rows.filter((r) => r.status === "pending");
    const approved = rows.filter((r) => r.status === "approved");
    const rejected = rows.filter((r) => r.status === "rejected");
    return {
      pendingCount: pending.length,
      pendingAmount: pending.reduce((s, r) => s + Number(r.amount ?? 0), 0),
      approvedCount: approved.length,
      approvedAmount: approved.reduce((s, r) => s + Number(r.amount ?? 0), 0),
      totalFee: approved.reduce((s, r) => s + Number(r.fee_amount ?? 0), 0),
      rejectedCount: rejected.length,
    };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (r.drivers?.profiles?.full_name || "").toLowerCase().includes(q) ||
        (r.drivers?.plate_number || "").toLowerCase().includes(q) ||
        (r.payment_method?.name || "").toLowerCase().includes(q) ||
        (r.note || "").toLowerCase().includes(q) ||
        (r.provider_order_id || "").toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q)
      );
    });
  }, [rows, statusFilter, query]);

  const withdrawStats = useMemo(() => {
    const pending = withdrawRows.filter((r) => r.status === "pending");
    const approved = withdrawRows.filter((r) => r.status === "approved");
    const rejected = withdrawRows.filter((r) => r.status === "rejected");
    return {
      pendingCount: pending.length,
      pendingAmount: pending.reduce((s, r) => s + Number(r.amount ?? 0), 0),
      approvedCount: approved.length,
      approvedAmount: approved.reduce((s, r) => s + Number(r.amount ?? 0), 0),
      rejectedCount: rejected.length,
    };
  }, [withdrawRows]);

  const filteredWithdraws = useMemo(() => {
    const q = withdrawQuery.trim().toLowerCase();
    return withdrawRows.filter((r) => {
      if (withdrawStatusFilter !== "all" && r.status !== withdrawStatusFilter)
        return false;
      if (!q) return true;
      return (
        (r.drivers?.profiles?.full_name || "").toLowerCase().includes(q) ||
        (r.drivers?.plate_number || "").toLowerCase().includes(q) ||
        (r.payout_method || "").toLowerCase().includes(q) ||
        (r.account_number || "").toLowerCase().includes(q) ||
        (r.account_holder || "").toLowerCase().includes(q) ||
        (r.note || "").toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q)
      );
    });
  }, [withdrawRows, withdrawStatusFilter, withdrawQuery]);

  const handleCopyAccount = async (id: string, accountNumber: string) => {
    try {
      await navigator.clipboard.writeText(accountNumber);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const requestWithdrawReviewConfirm = (
    row: AdminWithdrawRow,
    approve: boolean,
    note?: string
  ) => {
    setConfirmWithdrawReview({ row, approve, note });
  };

  const executeWithdrawReview = async () => {
    if (!confirmWithdrawReview) return;
    const { row, approve, note } = confirmWithdrawReview;

    setBusyId(row.id);
    setErrorMsg(null);
    try {
      await reviewDriverWithdraw(row.id, approve, note);
      setConfirmWithdrawReview(null);
      setWithdrawDetailTarget(null);
      setWithdrawReviewNote("");
      setSuccessMsg(
        approve
          ? `Penarikan ${formatIDR(Number(row.amount))} untuk ${
              row.drivers?.profiles?.full_name || "Driver"
            } ditandai Berhasil. Saldo driver telah dipotong.`
          : `Pengajuan penarikan ${formatIDR(Number(row.amount))} untuk ${
              row.drivers?.profiles?.full_name || "Driver"
            } telah ditolak. Saldo driver tidak berkurang.`
      );
      await loadTopups();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal memproses pengajuan penarikan saldo."
      );
      setConfirmWithdrawReview(null);
    } finally {
      setBusyId(null);
    }
  };

  const requestReviewConfirm = (
    row: AdminTopupRow,
    approve: boolean,
    note?: string
  ) => {
    setConfirmReview({ row, approve, note });
  };

  const executeReview = async () => {
    if (!confirmReview) return;
    const { row, approve, note } = confirmReview;

    setBusyId(row.id);
    setErrorMsg(null);
    try {
      await reviewDriverTopup(row.id, approve, note);
      setConfirmReview(null);
      setDetailTarget(null);
      setReviewNote("");
      await loadTopups();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal memproses transaksi top-up."
      );
      setConfirmReview(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AdminLayout
      title="Top-Up & Penarikan Driver"
      subtitle="Kelola pengisian saldo deposit (Midtrans & manual) serta persetujuan penarikan dana mitra driver"
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadTopups}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
            />
            Segarkan
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 text-white px-4 py-2 text-xs font-semibold hover:bg-orange-600 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Tambah Saldo Driver
          </button>
        </div>
      }
    >
      {successMsg ? (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 text-sm flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            {successMsg}
          </span>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="text-emerald-700 hover:bg-emerald-100 p-1 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : null}

      {errorMsg ? (
        <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 text-sm">
          {errorMsg}
        </div>
      ) : null}

      {/* Switcher Tab: Top-Up vs Penarikan Saldo */}
      <div className="inline-flex items-center gap-1.5 rounded-2xl bg-slate-100 p-1.5 w-fit">
        <button
          type="button"
          onClick={() => setActiveTab("topup")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors cursor-pointer ${
            activeTab === "topup"
              ? "bg-white text-slate-900 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <Wallet className="w-3.5 h-3.5" />
          <span>Top-Up Saldo</span>
          {stats.pendingCount > 0 ? (
            <span className="rounded-full bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[10px] font-bold">
              {stats.pendingCount}
            </span>
          ) : null}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("withdraw")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors cursor-pointer ${
            activeTab === "withdraw"
              ? "bg-white text-slate-900 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <ArrowUpRight className="w-3.5 h-3.5" />
          <span>Penarikan Saldo</span>
          {withdrawStats.pendingCount > 0 ? (
            <span className="rounded-full bg-rose-100 text-rose-700 px-1.5 py-0.5 text-[10px] font-bold">
              {withdrawStats.pendingCount}
            </span>
          ) : null}
        </button>
      </div>

      {activeTab === "topup" ? (
        <>
          {/* Ringkasan KPI Top-Up */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-1">
          <span className="text-xs text-slate-500">Menunggu Verifikasi</span>
          <span className="text-2xl font-bold text-amber-600 tabular-nums">
            {stats.pendingCount}
          </span>
          <span className="text-[11px] text-slate-500 tabular-nums">
            {formatIDR(stats.pendingAmount)}
          </span>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-1">
          <span className="text-xs text-slate-500">Top-Up Disetujui</span>
          <span className="text-2xl font-bold text-emerald-700 tabular-nums">
            {formatIDR(stats.approvedAmount)}
          </span>
          <span className="text-[11px] text-slate-500">
            {stats.approvedCount} transaksi sukses
          </span>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-1">
          <span className="text-xs text-slate-500">Total Fee Midtrans/Admin</span>
          <span className="text-2xl font-bold text-sky-700 tabular-nums">
            {formatIDR(stats.totalFee)}
          </span>
          <span className="text-[11px] text-slate-500">
            Dari transaksi disetujui
          </span>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-1">
          <span className="text-xs text-slate-500">Ditolak</span>
          <span className="text-2xl font-bold text-rose-700 tabular-nums">
            {stats.rejectedCount}
          </span>
          <span className="text-[11px] text-slate-500">Transaksi ditolak</span>
        </div>
      </section>

      {/* Filter & Tabel */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: "all", label: "Semua" },
                { key: "pending", label: "Menunggu" },
                { key: "approved", label: "Disetujui" },
                { key: "rejected", label: "Ditolak" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  statusFilter === tab.key
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari driver, plat, metode, catatan..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>
        </div>

        {loading ? (
          <div className="p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-orange-500" />
            <span>Memuat transaksi top-up...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center flex flex-col items-center gap-2 text-slate-500">
            <Wallet className="w-9 h-9 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700">
              Belum ada transaksi top-up
            </p>
            <p className="text-xs text-slate-500">
              Transaksi pengisian saldo deposit oleh driver akan muncul di sini.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Waktu &amp; ID</th>
                  <th className="py-3 px-4">Driver</th>
                  <th className="py-3 px-4">Metode &amp; Catatan</th>
                  <th className="py-3 px-4">Saldo Masuk</th>
                  <th className="py-3 px-4">Fee &amp; Total Bayar</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((r) => {
                  const isMidtrans =
                    r.payment_method?.provider === "midtrans" ||
                    Boolean(r.provider_order_id);
                  const badge = getStatusBadge(r.status, isMidtrans);
                  const BadgeIcon = badge.icon;
                  const fee = Number(r.fee_amount ?? 0);
                  const amount = Number(r.amount ?? 0);
                  const totalPayable = Number(r.total_payable ?? amount + fee);
                  const isBusy = busyId === r.id;

                  return (
                    <tr
                      key={r.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-3.5 px-4 whitespace-nowrap text-xs">
                        <div className="font-medium text-slate-900">
                          {formatDateTime(r.created_at)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400">
                          #{r.id.slice(0, 8).toUpperCase()}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-semibold text-slate-900 text-sm">
                          {r.drivers?.profiles?.full_name || "Driver"}
                        </div>
                        <div className="text-xs text-slate-500 font-mono">
                          {r.drivers?.plate_number || "—"}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex flex-col gap-0.5 max-w-[220px]">
                          {r.payment_method ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                              <span>{r.payment_method.name}</span>
                              <span className="rounded-full bg-sky-100 text-sky-800 px-1.5 py-0.5 text-[10px] uppercase">
                                {r.payment_method.provider}
                              </span>
                            </span>
                          ) : (
                            <span className="text-xs font-medium text-slate-600">
                              Manual / Transfer
                            </span>
                          )}
                          {r.note ? (
                            <span className="text-xs text-slate-500 truncate">
                              {r.note}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap font-bold text-slate-900 tabular-nums">
                        {formatIDR(amount)}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap text-xs tabular-nums">
                        <div className="text-slate-500">
                          Fee: {formatIDR(fee)}
                        </div>
                        <div className="font-semibold text-slate-900">
                          Bayar: {formatIDR(totalPayable)}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.cls}`}
                        >
                          <BadgeIcon className="w-3.5 h-3.5" />
                          {badge.label}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {r.status === "pending" ? (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => requestReviewConfirm(r, true)}
                                className="rounded-lg bg-emerald-600 text-white px-2.5 py-1.5 text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                              >
                                Setujui
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => requestReviewConfirm(r, false)}
                                className="rounded-lg border border-rose-200 bg-rose-50 text-rose-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                              >
                                Tolak
                              </button>
                            </>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => {
                              setDetailTarget(r);
                              setReviewNote(r.review_note ?? "");
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Detail
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
        </>
      ) : (
        <>
          {/* Ringkasan KPI Penarikan Saldo */}
          <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-1">
              <span className="text-xs text-slate-500">
                Menunggu Transfer Admin
              </span>
              <span className="text-2xl font-bold text-amber-600 tabular-nums">
                {withdrawStats.pendingCount}
              </span>
              <span className="text-[11px] text-slate-500 tabular-nums">
                Total: {formatIDR(withdrawStats.pendingAmount)}
              </span>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-1">
              <span className="text-xs text-slate-500">Penarikan Berhasil</span>
              <span className="text-2xl font-bold text-emerald-700 tabular-nums">
                {formatIDR(withdrawStats.approvedAmount)}
              </span>
              <span className="text-[11px] text-slate-500">
                {withdrawStats.approvedCount} pencairan selesai
              </span>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-1">
              <span className="text-xs text-slate-500">Ditolak</span>
              <span className="text-2xl font-bold text-rose-700 tabular-nums">
                {withdrawStats.rejectedCount}
              </span>
              <span className="text-[11px] text-slate-500">
                Pengajuan ditolak (saldo utuh)
              </span>
            </div>
          </section>

          {/* Filter & Tabel Penarikan Saldo */}
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: "all", label: "Semua" },
                    { key: "pending", label: "Menunggu" },
                    { key: "approved", label: "Berhasil" },
                    { key: "rejected", label: "Ditolak" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setWithdrawStatusFilter(tab.key)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      withdrawStatusFilter === tab.key
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full md:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={withdrawQuery}
                  onChange={(e) => setWithdrawQuery(e.target.value)}
                  placeholder="Cari driver, bank/e-wallet, no rek..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                />
              </div>
            </div>

            {loading ? (
              <div className="p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
                <Loader2 className="w-5 h-5 animate-spin text-orange-500" />
                <span>Memuat pengajuan penarikan saldo...</span>
              </div>
            ) : filteredWithdraws.length === 0 ? (
              <div className="p-12 text-center flex flex-col items-center gap-2 text-slate-500">
                <ArrowUpRight className="w-9 h-9 text-slate-300" />
                <p className="text-sm font-semibold text-slate-700">
                  Belum ada pengajuan penarikan saldo
                </p>
                <p className="text-xs text-slate-500">
                  Pengajuan tarik dana dari driver akan muncul di sini untuk
                  diproses &amp; disetujui.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4">Waktu &amp; ID</th>
                      <th className="py-3 px-4">Driver</th>
                      <th className="py-3 px-4">Rekening / E-Wallet Tujuan</th>
                      <th className="py-3 px-4">Nominal</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredWithdraws.map((w) => {
                      const badge = getWithdrawStatusBadge(w.status);
                      const BadgeIcon = badge.icon;
                      const isBusy = busyId === w.id;
                      const isCopied = copiedId === w.id;

                      return (
                        <tr
                          key={w.id}
                          className="hover:bg-slate-50/80 transition-colors"
                        >
                          <td className="py-3.5 px-4 whitespace-nowrap text-xs">
                            <div className="font-medium text-slate-900">
                              {formatDateTime(w.created_at)}
                            </div>
                            <div className="font-mono text-[11px] text-slate-400">
                              #{w.id.slice(0, 8).toUpperCase()}
                            </div>
                          </td>

                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <div className="font-semibold text-slate-900 text-sm">
                              {w.drivers?.profiles?.full_name || "Driver"}
                            </div>
                            <div className="text-xs text-slate-500 font-mono">
                              {w.drivers?.plate_number || "—"}
                            </div>
                          </td>

                          <td className="py-3.5 px-4">
                            <div className="flex flex-col gap-0.5 max-w-[260px]">
                              <span className="text-xs font-bold text-slate-900">
                                {w.payout_method}
                              </span>
                              <div className="inline-flex items-center gap-1.5">
                                <span className="font-mono text-xs font-semibold text-slate-800">
                                  {w.account_number}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyAccount(w.id, w.account_number)
                                  }
                                  title="Salin nomor rekening / e-wallet"
                                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200 cursor-pointer"
                                >
                                  {isCopied ? (
                                    <>
                                      <Check className="w-3 h-3 text-emerald-600" />
                                      <span>Disalin</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      <span>Salin</span>
                                    </>
                                  )}
                                </button>
                              </div>
                              <span className="text-xs text-slate-500 truncate">
                                a.n. {w.account_holder}
                              </span>
                            </div>
                          </td>

                          <td className="py-3.5 px-4 whitespace-nowrap font-bold text-slate-900 tabular-nums">
                            {formatIDR(Number(w.amount))}
                          </td>

                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.cls}`}
                            >
                              <BadgeIcon className="w-3.5 h-3.5" />
                              {badge.label}
                            </span>
                          </td>

                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {w.status === "pending" ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      requestWithdrawReviewConfirm(w, true)
                                    }
                                    className="rounded-lg bg-emerald-600 text-white px-2.5 py-1.5 text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                                  >
                                    Berhasil
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      requestWithdrawReviewConfirm(w, false)
                                    }
                                    className="rounded-lg border border-rose-200 bg-rose-50 text-rose-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                                  >
                                    Tolak
                                  </button>
                                </>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => {
                                  setWithdrawDetailTarget(w);
                                  setWithdrawReviewNote(w.review_note ?? "");
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Detail
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* Modal Detail Transaksi Top-Up */}
      {detailTarget ? (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Detail Transaksi Top-Up
                </h2>
                <p className="text-xs font-mono text-slate-500">
                  #{detailTarget.id.slice(0, 8).toUpperCase()} ·{" "}
                  {formatDateTime(detailTarget.created_at)}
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

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-slate-900">
                  {detailTarget.drivers?.profiles?.full_name || "Driver"}
                </p>
                <p className="text-xs text-slate-500 font-mono">
                  {detailTarget.drivers?.plate_number || "—"}
                  {detailTarget.drivers?.profiles?.phone
                    ? ` · ${detailTarget.drivers.profiles.phone}`
                    : ""}
                </p>
              </div>
              {detailTarget.drivers?.profiles?.phone ? (
                <a
                  href={createWhatsAppLink(
                    detailTarget.drivers.profiles.phone,
                    `Halo ${detailTarget.drivers.profiles.full_name}, terkait top-up saldo ${formatIDR(
                      Number(detailTarget.amount)
                    )}`
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 text-emerald-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-emerald-100 shrink-0"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  WA Driver
                </a>
              ) : null}
            </div>

            <div className="rounded-xl border border-slate-200 p-3.5 flex flex-col gap-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Metode Pembayaran</span>
                <span className="font-semibold text-slate-900">
                  {detailTarget.payment_method?.name || "Transfer Manual"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Saldo Masuk</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {formatIDR(Number(detailTarget.amount))}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Fee Midtrans / Admin</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {formatIDR(Number(detailTarget.fee_amount ?? 0))}
                </span>
              </div>
              <div className="h-px bg-slate-200 my-0.5" />
              <div className="flex justify-between text-sm font-bold text-slate-900">
                <span>Total Dibayar Driver</span>
                <span className="tabular-nums">
                  {formatIDR(
                    Number(
                      detailTarget.total_payable ??
                        Number(detailTarget.amount) +
                          Number(detailTarget.fee_amount ?? 0)
                    )
                  )}
                </span>
              </div>
            </div>

            {detailTarget.note ? (
              <div className="text-xs">
                <span className="text-slate-500 block">Catatan Driver:</span>
                <p className="text-slate-800 mt-0.5">{detailTarget.note}</p>
              </div>
            ) : null}

            {detailTarget.status === "pending" ? (
              <div className="flex flex-col gap-3 pt-2 border-t border-slate-200">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-slate-700">
                    Catatan Admin (Opsional)
                  </span>
                  <input
                    type="text"
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                    placeholder="Contoh: Dana masuk via Midtrans / Mutasi bank"
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === detailTarget.id}
                    onClick={() =>
                      requestReviewConfirm(
                        detailTarget,
                        false,
                        reviewNote.trim() || undefined
                      )
                    }
                    className="flex-1 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 py-2.5 text-xs font-semibold hover:bg-rose-100 cursor-pointer"
                  >
                    Tolak Top-Up
                  </button>
                  <button
                    type="button"
                    disabled={busyId === detailTarget.id}
                    onClick={() =>
                      requestReviewConfirm(
                        detailTarget,
                        true,
                        reviewNote.trim() || undefined
                      )
                    }
                    className="flex-1 rounded-xl bg-emerald-600 text-white py-2.5 text-xs font-semibold hover:bg-emerald-700 cursor-pointer"
                  >
                    Setujui &amp; Tambah Saldo
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 flex flex-col gap-1">
                <span>
                  Direview pada:{" "}
                  <strong>{formatDateTime(detailTarget.reviewed_at)}</strong>
                </span>
                {detailTarget.review_note ? (
                  <span>
                    Catatan Admin: <strong>{detailTarget.review_note}</strong>
                  </span>
                ) : null}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Modal Tambah Saldo Driver Manual */}
      {showCreateModal ? (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateManualTopup}
            className="bg-white rounded-2xl max-w-md w-full p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Tambah Saldo Driver (Manual)
                </h2>
                <p className="text-xs text-slate-500">
                  Saldo langsung masuk ke dompet driver &amp; tercatat di
                  riwayat transaksi.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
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

            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-700">
                Pilih Mitra Driver
              </span>
              {drivers.length === 0 ? (
                <p className="text-xs text-slate-500 py-1">
                  Belum ada driver terdaftar.
                </p>
              ) : (
                <select
                  required
                  value={selectedDriverId}
                  onChange={(e) => setSelectedDriverId(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                >
                  {drivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.profiles?.full_name || "Driver"} · {d.plate_number} (
                      Saldo: {formatIDR(Number(d.wallet_balance ?? 0))})
                    </option>
                  ))}
                </select>
              )}
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-700">
                Tipe / Sumber Saldo
              </span>
              <select
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                {TOPUP_SOURCES.map((src) => (
                  <option key={src} value={src}>
                    {src}
                  </option>
                ))}
              </select>
            </label>

            {sourceType === "Lainnya" ? (
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-700">
                  Nama Tipe / Sumber Lainnya
                </span>
                <input
                  type="text"
                  required
                  value={customSource}
                  onChange={(e) => setCustomSource(e.target.value)}
                  placeholder="Contoh: Transfer SeaBank / Dana / Refund"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
            ) : null}

            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-slate-700">
                Nominal Saldo (Rp)
              </span>
              <div className="grid grid-cols-4 gap-1.5">
                {QUICK_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setAmountInput(String(amt))}
                    className={`rounded-lg py-1.5 text-xs font-semibold border cursor-pointer ${
                      Number(amountInput) === amt
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {amt / 1000}rb
                  </button>
                ))}
              </div>
              <input
                type="number"
                required
                min={1000}
                step={1000}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="50000"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-700">
                Keterangan / Catatan Manual (Opsional)
              </span>
              <textarea
                rows={2}
                value={manualNote}
                onChange={(e) => setManualNote(e.target.value)}
                placeholder="Contoh: Transfer BCA a/n Budi Santoso tgl 26 Des, atau Voucher Bonus Mingguan"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>

            <button
              type="submit"
              disabled={creating || drivers.length === 0}
              className="rounded-xl bg-orange-500 text-white py-2.5 text-sm font-semibold hover:bg-orange-600 disabled:opacity-60 cursor-pointer"
            >
              {creating ? "Memproses..." : "Tambah Saldo Sekarang"}
            </button>
          </form>
        </div>
      ) : null}

      {/* Modal Detail Penarikan Saldo */}
      {withdrawDetailTarget ? (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Detail Penarikan Saldo
                </h2>
                <p className="text-xs font-mono text-slate-500">
                  #{withdrawDetailTarget.id.slice(0, 8).toUpperCase()} ·{" "}
                  {formatDateTime(withdrawDetailTarget.created_at)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWithdrawDetailTarget(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-slate-900">
                  {withdrawDetailTarget.drivers?.profiles?.full_name ||
                    "Driver"}
                </p>
                <p className="text-xs text-slate-500 font-mono">
                  {withdrawDetailTarget.drivers?.plate_number || "—"}
                  {withdrawDetailTarget.drivers?.profiles?.phone
                    ? ` · ${withdrawDetailTarget.drivers.profiles.phone}`
                    : ""}
                </p>
              </div>
              {withdrawDetailTarget.drivers?.profiles?.phone ? (
                <a
                  href={createWhatsAppLink(
                    withdrawDetailTarget.drivers.profiles.phone,
                    `Halo ${withdrawDetailTarget.drivers.profiles.full_name}, terkait penarikan saldo ${formatIDR(
                      Number(withdrawDetailTarget.amount)
                    )} ke ${withdrawDetailTarget.payout_method} ${withdrawDetailTarget.account_number}`
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 text-emerald-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-emerald-100 shrink-0"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  WA Driver
                </a>
              ) : null}
            </div>

            <div className="rounded-xl border border-slate-200 p-3.5 flex flex-col gap-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Bank / E-Wallet Tujuan</span>
                <span className="font-bold text-slate-900">
                  {withdrawDetailTarget.payout_method}
                </span>
              </div>
              <div className="flex justify-between items-center gap-2">
                <span className="text-slate-500">No. Rekening / HP</span>
                <span className="inline-flex items-center gap-1.5 font-mono font-bold text-slate-900">
                  {withdrawDetailTarget.account_number}
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyAccount(
                        withdrawDetailTarget.id,
                        withdrawDetailTarget.account_number
                      )
                    }
                    className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-sans font-semibold text-slate-600 hover:bg-slate-200 cursor-pointer"
                  >
                    {copiedId === withdrawDetailTarget.id ? "Disalin" : "Salin"}
                  </button>
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Nama Pemilik</span>
                <span className="font-semibold text-slate-900">
                  {withdrawDetailTarget.account_holder}
                </span>
              </div>
              <div className="h-px bg-slate-200 my-0.5" />
              <div className="flex justify-between text-sm font-bold text-slate-900">
                <span>Nominal Penarikan</span>
                <span className="tabular-nums">
                  {formatIDR(Number(withdrawDetailTarget.amount))}
                </span>
              </div>
            </div>

            {withdrawDetailTarget.note ? (
              <div className="text-xs">
                <span className="text-slate-500 block">Catatan Driver:</span>
                <p className="text-slate-800 mt-0.5">
                  {withdrawDetailTarget.note}
                </p>
              </div>
            ) : null}

            {withdrawDetailTarget.status === "pending" ? (
              <div className="flex flex-col gap-3 pt-2 border-t border-slate-200">
                <p className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900">
                  Pastikan Anda sudah mentransfer dana ke rekening/e-wallet di
                  atas sebelum klik <strong>Berhasil</strong>. Saldo driver baru
                  akan berkurang saat ditandai Berhasil.
                </p>
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-slate-700">
                    Catatan Admin (Opsional)
                  </span>
                  <input
                    type="text"
                    value={withdrawReviewNote}
                    onChange={(e) => setWithdrawReviewNote(e.target.value)}
                    placeholder="Contoh: Ditransfer via m-BCA ref #123456"
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === withdrawDetailTarget.id}
                    onClick={() =>
                      requestWithdrawReviewConfirm(
                        withdrawDetailTarget,
                        false,
                        withdrawReviewNote.trim() || undefined
                      )
                    }
                    className="flex-1 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 py-2.5 text-xs font-semibold hover:bg-rose-100 cursor-pointer"
                  >
                    Tolak
                  </button>
                  <button
                    type="button"
                    disabled={busyId === withdrawDetailTarget.id}
                    onClick={() =>
                      requestWithdrawReviewConfirm(
                        withdrawDetailTarget,
                        true,
                        withdrawReviewNote.trim() || undefined
                      )
                    }
                    className="flex-1 rounded-xl bg-emerald-600 text-white py-2.5 text-xs font-semibold hover:bg-emerald-700 cursor-pointer"
                  >
                    Berhasil (Potong Saldo)
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 flex flex-col gap-1">
                <span>
                  Diproses pada:{" "}
                  <strong>
                    {formatDateTime(withdrawDetailTarget.reviewed_at)}
                  </strong>
                </span>
                {withdrawDetailTarget.review_note ? (
                  <span>
                    Catatan Admin:{" "}
                    <strong>{withdrawDetailTarget.review_note}</strong>
                  </span>
                ) : null}
              </div>
            )}
          </div>
        </div>
      ) : null}

      <ConfirmModal
        open={Boolean(confirmReview)}
        title={
          confirmReview?.approve
            ? "Setujui Top-Up Driver?"
            : "Tolak Top-Up Driver?"
        }
        description={
          confirmReview
            ? confirmReview.approve
              ? `Setujui top-up ${formatIDR(
                  Number(confirmReview.row.amount)
                )} untuk ${
                  confirmReview.row.drivers?.profiles?.full_name || "Driver"
                }? Saldo deposit driver akan langsung bertambah.`
              : `Tolak pengajuan top-up ${formatIDR(
                  Number(confirmReview.row.amount)
                )} untuk ${
                  confirmReview.row.drivers?.profiles?.full_name || "Driver"
                }?`
            : ""
        }
        confirmLabel={
          confirmReview?.approve ? "Ya, Setujui & Tambah Saldo" : "Ya, Tolak"
        }
        tone={confirmReview?.approve ? "success" : "danger"}
        loading={Boolean(confirmReview && busyId === confirmReview.row.id)}
        onConfirm={executeReview}
        onCancel={() => setConfirmReview(null)}
      />

      <ConfirmModal
        open={Boolean(confirmWithdrawReview)}
        title={
          confirmWithdrawReview?.approve
            ? "Tandai Penarikan Berhasil?"
            : "Tolak Penarikan Saldo?"
        }
        description={
          confirmWithdrawReview
            ? confirmWithdrawReview.approve
              ? `Konfirmasi transfer ${formatIDR(
                  Number(confirmWithdrawReview.row.amount)
                )} ke ${confirmWithdrawReview.row.payout_method} ${
                  confirmWithdrawReview.row.account_number
                } (a.n. ${
                  confirmWithdrawReview.row.account_holder
                }) sudah berhasil? Saldo deposit ${
                  confirmWithdrawReview.row.drivers?.profiles?.full_name ||
                  "Driver"
                } akan langsung dipotong sekarang.`
              : `Tolak pengajuan penarikan ${formatIDR(
                  Number(confirmWithdrawReview.row.amount)
                )} dari ${
                  confirmWithdrawReview.row.drivers?.profiles?.full_name ||
                  "Driver"
                }? Saldo driver tidak akan berkurang.`
            : ""
        }
        confirmLabel={
          confirmWithdrawReview?.approve
            ? "Ya, Tandai Berhasil & Potong Saldo"
            : "Ya, Tolak Penarikan"
        }
        tone={confirmWithdrawReview?.approve ? "success" : "danger"}
        loading={Boolean(
          confirmWithdrawReview && busyId === confirmWithdrawReview.row.id
        )}
        onConfirm={executeWithdrawReview}
        onCancel={() => setConfirmWithdrawReview(null)}
      />
    </AdminLayout>
  );
}

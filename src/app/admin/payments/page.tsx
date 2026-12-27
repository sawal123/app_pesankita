"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CreditCard,
  Plus,
  Pencil,
  Trash2,
  Loader2,
  X,
  RefreshCw,
  CheckCircle2,
  Ban,
  Info,
} from "lucide-react";
import { AdminLayout, useAdminReady } from "@/components/admin/AdminLayout";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import {
  createAdminPaymentMethod,
  deleteAdminPaymentMethod,
  getAdminPaymentMethods,
  updateAdminPaymentMethod,
} from "@/lib/supabase/queries/admin";
import { formatIDR } from "@/lib/utils/format";
import type {
  PaymentFeeType,
  PaymentMethodMaster,
  PaymentProvider,
} from "@/types/database";

const MIDTRANS_PRESETS = [
  { value: "qris", label: "QRIS (qris)" },
  { value: "gopay", label: "GoPay (gopay)" },
  { value: "shopeepay", label: "ShopeePay (shopeepay)" },
  { value: "bca_va", label: "BCA Virtual Account (bca_va)" },
  { value: "bni_va", label: "BNI Virtual Account (bni_va)" },
  { value: "bri_va", label: "BRI Virtual Account (bri_va)" },
  { value: "echannel", label: "Mandiri Bill / VA (echannel)" },
  { value: "permata_va", label: "Permata VA (permata_va)" },
  { value: "other_va", label: "Virtual Account Lainnya (other_va)" },
];

function toCodeSlug(val: string): string {
  return val
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s_-]/g, "")
    .replace(/[\s-]+/g, "_");
}

function calcSampleFee(
  amount: number,
  feeType: PaymentFeeType,
  feeValue: number
): number {
  if (!Number.isFinite(feeValue) || feeValue <= 0) return 0;
  return feeType === "percent"
    ? Math.round((amount * feeValue) / 100)
    : Math.round(feeValue);
}

export default function AdminPaymentsPage() {
  const adminReady = useAdminReady();
  const [methods, setMethods] = useState<PaymentMethodMaster[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PaymentMethodMaster | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [provider, setProvider] = useState<PaymentProvider>("midtrans");
  const [midtransType, setMidtransType] = useState("qris");
  const [feeType, setFeeType] = useState<PaymentFeeType>("percent");
  const [feeValue, setFeeValue] = useState("0.7");
  const [minAmount, setMinAmount] = useState("10000");
  const [maxAmount, setMaxAmount] = useState("5000000");
  const [sortOrder, setSortOrder] = useState("1");
  const [description, setDescription] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PaymentMethodMaster | null>(
    null
  );

  const loadMethods = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await getAdminPaymentMethods();
      setMethods(data);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal memuat master metode pembayaran."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!adminReady) return;
    loadMethods();
  }, [adminReady, loadMethods]);

  const stats = useMemo(() => {
    return {
      total: methods.length,
      active: methods.filter((m) => m.is_active).length,
      midtrans: methods.filter((m) => m.provider === "midtrans").length,
      manual: methods.filter((m) => m.provider === "manual").length,
    };
  }, [methods]);

  const openCreateModal = () => {
    setEditing(null);
    setName("");
    setCode("");
    setProvider("midtrans");
    setMidtransType("qris");
    setFeeType("percent");
    setFeeValue("0.7");
    setMinAmount("10000");
    setMaxAmount("5000000");
    setSortOrder(String(methods.length + 1));
    setDescription("");
    setIsActive(true);
    setModalError(null);
    setModalOpen(true);
  };

  const openEditModal = (m: PaymentMethodMaster) => {
    setEditing(m);
    setName(m.name);
    setCode(m.code);
    setProvider(m.provider);
    setMidtransType(m.midtrans_payment_type || "qris");
    setFeeType(m.fee_type);
    setFeeValue(String(m.fee_value));
    setMinAmount(String(m.min_amount));
    setMaxAmount(m.max_amount != null ? String(m.max_amount) : "");
    setSortOrder(String(m.sort_order));
    setDescription(m.description ?? "");
    setIsActive(m.is_active);
    setModalError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    const parsedFee = Number(feeValue);
    const parsedMin = Number(minAmount);
    const parsedMax = maxAmount.trim() ? Number(maxAmount) : null;
    const parsedSort = Number(sortOrder) || 0;

    if (!name.trim() || !code.trim()) {
      setModalError("Nama dan kode metode pembayaran wajib diisi.");
      return;
    }
    if (!Number.isFinite(parsedFee) || parsedFee < 0) {
      setModalError("Nilai fee harus berupa angka >= 0.");
      return;
    }
    if (feeType === "percent" && parsedFee > 100) {
      setModalError("Fee persentase maksimal 100%.");
      return;
    }
    if (!Number.isFinite(parsedMin) || parsedMin < 0) {
      setModalError("Minimal nominal top-up tidak valid.");
      return;
    }
    if (parsedMax !== null && (!Number.isFinite(parsedMax) || parsedMax < parsedMin)) {
      setModalError("Maksimal nominal harus lebih besar atau sama dengan minimal.");
      return;
    }

    setSubmitting(true);
    try {
      if (editing) {
        await updateAdminPaymentMethod(editing.id, {
          code: code.trim().toLowerCase(),
          name: name.trim(),
          provider,
          midtrans_payment_type:
            provider === "midtrans" ? midtransType.trim().toLowerCase() : null,
          fee_type: feeType,
          fee_value: parsedFee,
          min_amount: parsedMin,
          max_amount: parsedMax,
          description: description.trim() || null,
          sort_order: parsedSort,
          is_active: isActive,
        });
      } else {
        await createAdminPaymentMethod({
          code: code.trim().toLowerCase(),
          name: name.trim(),
          provider,
          midtrans_payment_type:
            provider === "midtrans" ? midtransType.trim().toLowerCase() : null,
          fee_type: feeType,
          fee_value: parsedFee,
          min_amount: parsedMin,
          max_amount: parsedMax,
          description: description.trim() || null,
          sort_order: parsedSort,
          is_active: isActive,
        });
      }
      setModalOpen(false);
      await loadMethods();
    } catch (err) {
      setModalError(
        err instanceof Error
          ? err.message
          : "Gagal menyimpan metode pembayaran."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (m: PaymentMethodMaster) => {
    setBusyId(m.id);
    setErrorMsg(null);
    try {
      await updateAdminPaymentMethod(m.id, { is_active: !m.is_active });
      await loadMethods();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengubah status metode."
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = (m: PaymentMethodMaster) => {
    setDeleteTarget(m);
  };

  const executeDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    setErrorMsg(null);
    try {
      await deleteAdminPaymentMethod(deleteTarget.id);
      setDeleteTarget(null);
      await loadMethods();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal menghapus metode."
      );
      setDeleteTarget(null);
    } finally {
      setBusyId(null);
    }
  };

  const previewFee50k = calcSampleFee(50000, feeType, Number(feeValue));

  return (
    <AdminLayout
      title="Master Metode Pembayaran"
      subtitle="Kelola metode top-up saldo driver (Midtrans QRIS, GoPay, dll.) beserta biaya admin / fee Midtrans"
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadMethods}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 px-3 py-2 text-xs font-semibold hover:bg-slate-50 cursor-pointer disabled:opacity-60"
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
            Tambah Metode
          </button>
        </div>
      }
    >
      {errorMsg ? (
        <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 text-sm">
          {errorMsg}
        </div>
      ) : null}

      <div className="rounded-xl bg-sky-50 border border-sky-200 text-sky-950 px-4 py-3 text-xs flex items-start gap-2.5">
        <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-600" />
        <span>
          Metode yang berstatus <strong>Aktif</strong> akan otomatis tampil di
          menu <strong>Top-Up Saldo Driver</strong> lengkap dengan perhitungan
          fee Midtrans (contoh standar Midtrans: <strong>QRIS 0,7%</strong> &amp;{" "}
          <strong>GoPay 2%</strong>).
        </span>
      </div>

      {/* Ringkasan KPI */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-1">
          <span className="text-xs text-slate-500">Total Metode</span>
          <span className="text-2xl font-bold text-slate-900 tabular-nums">
            {stats.total}
          </span>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-1">
          <span className="text-xs text-slate-500">Aktif di Driver</span>
          <span className="text-2xl font-bold text-emerald-700 tabular-nums">
            {stats.active}
          </span>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-1">
          <span className="text-xs text-slate-500">Provider Midtrans</span>
          <span className="text-2xl font-bold text-sky-700 tabular-nums">
            {stats.midtrans}
          </span>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-1">
          <span className="text-xs text-slate-500">Transfer Manual</span>
          <span className="text-2xl font-bold text-slate-700 tabular-nums">
            {stats.manual}
          </span>
        </div>
      </section>

      {/* Tabel Master Pembayaran */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-orange-500" />
            <span>Memuat master metode pembayaran...</span>
          </div>
        ) : methods.length === 0 ? (
          <div className="p-12 text-center flex flex-col items-center gap-2 text-slate-500">
            <CreditCard className="w-9 h-9 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700">
              Belum ada metode pembayaran
            </p>
            <p className="text-xs text-slate-500">
              Klik tombol &ldquo;Tambah Metode&rdquo; untuk menambahkan QRIS,
              GoPay, atau metode lainnya.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Metode Pembayaran</th>
                  <th className="py-3 px-4">Provider</th>
                  <th className="py-3 px-4">Fee Midtrans / Admin</th>
                  <th className="py-3 px-4">Batas Nominal</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {methods.map((m) => {
                  const sampleFee = calcSampleFee(
                    50000,
                    m.fee_type,
                    Number(m.fee_value)
                  );
                  return (
                    <tr
                      key={m.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex flex-col">
                          <span className="font-semibold text-slate-900">
                            {m.name}
                          </span>
                          <span className="text-xs font-mono text-slate-500">
                            kode: {m.code} · urutan #{m.sort_order}
                          </span>
                          {m.description ? (
                            <span className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                              {m.description}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              m.provider === "midtrans"
                                ? "bg-sky-100 text-sky-800"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {m.provider === "midtrans" ? "Midtrans" : "Manual"}
                          </span>
                          {m.midtrans_payment_type ? (
                            <span className="text-[11px] font-mono text-slate-500">
                              type: {m.midtrans_payment_type}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex flex-col">
                          <span className="font-semibold text-slate-900 tabular-nums">
                            {m.fee_type === "percent"
                              ? `${Number(m.fee_value)}%`
                              : formatIDR(Number(m.fee_value))}
                          </span>
                          <span className="text-[11px] text-slate-500 tabular-nums">
                            Top-up 50rb → fee {formatIDR(sampleFee)}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap text-xs text-slate-600 tabular-nums">
                        <div>Min: {formatIDR(Number(m.min_amount))}</div>
                        <div>
                          Maks:{" "}
                          {m.max_amount != null
                            ? formatIDR(Number(m.max_amount))
                            : "Tanpa batas"}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={busyId === m.id}
                          onClick={() => handleToggleActive(m)}
                          className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                            m.is_active
                              ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                          }`}
                        >
                          {m.is_active ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : (
                            <Ban className="w-3.5 h-3.5" />
                          )}
                          {m.is_active ? "Aktif" : "Nonaktif"}
                        </button>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(m)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busyId === m.id}
                            onClick={() => handleDelete(m)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus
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

      {/* Modal Tambah / Edit Metode Pembayaran */}
      {modalOpen ? (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="bg-white rounded-2xl max-w-lg w-full p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {editing
                    ? "Edit Metode Pembayaran"
                    : "Tambah Metode Pembayaran"}
                </h2>
                <p className="text-xs text-slate-500">
                  Atur provider, kode Midtrans, dan biaya transaksi (fee).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalError ? (
              <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2.5 text-xs">
                {modalError}
              </div>
            ) : null}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-700">
                  Nama Metode
                </span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (!editing) setCode(toCodeSlug(e.target.value));
                  }}
                  placeholder="Contoh: QRIS (Midtrans)"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-700">
                  Kode Unik
                </span>
                <input
                  type="text"
                  required
                  value={code}
                  onChange={(e) => setCode(toCodeSlug(e.target.value))}
                  placeholder="qris / gopay"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-700">
                  Provider Pembayaran
                </span>
                <select
                  value={provider}
                  onChange={(e) =>
                    setProvider(e.target.value as PaymentProvider)
                  }
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                >
                  <option value="midtrans">Midtrans (Otomatis)</option>
                  <option value="manual">Manual (Verifikasi Admin)</option>
                </select>
              </label>

              {provider === "midtrans" ? (
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-slate-700">
                    Tipe Midtrans (`enabled_payments`)
                  </span>
                  <select
                    value={midtransType}
                    onChange={(e) => setMidtransType(e.target.value)}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white font-mono"
                  >
                    {MIDTRANS_PRESETS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-slate-700">
                    Urutan Tampil
                  </span>
                  <input
                    type="number"
                    min="0"
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value)}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  />
                </label>
              )}
            </div>

            {/* Konfigurasi Fee Midtrans */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-col gap-3">
              <span className="text-xs font-semibold text-slate-800">
                Pengaturan Biaya / Fee Midtrans
              </span>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-slate-600">
                    Jenis Fee
                  </span>
                  <select
                    value={feeType}
                    onChange={(e) =>
                      setFeeType(e.target.value as PaymentFeeType)
                    }
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="percent">Persentase (%)</option>
                    <option value="fixed">Nominal Tetap (Rp)</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-slate-600">
                    Nilai Fee ({feeType === "percent" ? "%" : "Rp"})
                  </span>
                  <input
                    type="number"
                    step={feeType === "percent" ? "0.1" : "100"}
                    min="0"
                    max={feeType === "percent" ? "100" : undefined}
                    required
                    value={feeValue}
                    onChange={(e) => setFeeValue(e.target.value)}
                    placeholder={feeType === "percent" ? "0.7" : "4000"}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums"
                  />
                </label>
              </div>
              <div className="rounded-lg bg-white border border-slate-200 px-3 py-2 text-xs text-slate-600 flex items-center justify-between">
                <span>Simulasi Top-Up Rp50.000:</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  Fee {formatIDR(previewFee50k)} → Total Bayar{" "}
                  {formatIDR(50000 + previewFee50k)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-700">
                  Min Top-Up (Rp)
                </span>
                <input
                  type="number"
                  min="0"
                  required
                  value={minAmount}
                  onChange={(e) => setMinAmount(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-700">
                  Maks Top-Up (Rp)
                </span>
                <input
                  type="number"
                  min="0"
                  value={maxAmount}
                  onChange={(e) => setMaxAmount(e.target.value)}
                  placeholder="Opsional"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-700">
                  Urutan
                </span>
                <input
                  type="number"
                  min="0"
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-700">
                Keterangan Singkat (Opsional)
              </span>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Contoh: Scan QRIS dari semua e-wallet & mobile banking"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>

            <label className="flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 cursor-pointer">
              <span className="text-xs font-semibold text-slate-700">
                Aktifkan Metode Pembayaran Ini
              </span>
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="w-4 h-4 accent-orange-500"
              />
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-orange-500 text-white py-2.5 text-sm font-semibold hover:bg-orange-600 disabled:opacity-60 cursor-pointer"
            >
              {submitting
                ? "Menyimpan..."
                : editing
                  ? "Simpan Perubahan"
                  : "Simpan Metode Pembayaran"}
            </button>
          </form>
        </div>
      ) : null}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Metode Pembayaran?"
        description={
          deleteTarget
            ? `Hapus metode "${deleteTarget.name}" dari master pembayaran? Transaksi lama tetap aman di riwayat.`
            : ""
        }
        confirmLabel="Ya, Hapus"
        tone="danger"
        loading={Boolean(deleteTarget && busyId === deleteTarget.id)}
        onConfirm={executeDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </AdminLayout>
  );
}

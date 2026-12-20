"use client";

import React, { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import {
  Plus,
  Store,
  MapPin,
  Trash2,
  Loader2,
  X,
  Phone,
  Clock,
} from "lucide-react";
import { AdminLayout, useAdminReady } from "@/components/admin/AdminLayout";
import { useAuth } from "@/lib/store/auth-context";
import {
  createBranch,
  createMerchantWithBranch,
  deleteBranch,
  deleteMerchant,
  getMerchantOwnerCandidates,
  getMerchantsWithBranches,
  updateBranch,
  updateMerchant,
  type MerchantOwnerCandidate,
  type MerchantWithBranches,
} from "@/lib/supabase/queries/admin";

const MapPicker = dynamic(
  () => import("@/components/maps/MapPicker").then((m) => m.MapPicker),
  {
    ssr: false,
    loading: () => (
      <div className="h-52 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-xs text-slate-500">
        Memuat peta OpenStreetMap...
      </div>
    ),
  }
);

function toSlug(val: string) {
  return val
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-");
}

export default function AdminMerchantsPage() {
  const { user } = useAuth();
  const adminReady = useAdminReady();
  const [merchants, setMerchants] = useState<MerchantWithBranches[]>([]);
  const [owners, setOwners] = useState<MerchantOwnerCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  // Create Merchant Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [ownerId, setOwnerId] = useState("");
  const [mName, setMName] = useState("");
  const [mDesc, setMDesc] = useState("");
  const [bName, setBName] = useState("Pusat");
  const [bPhone, setBPhone] = useState("");
  const [bAddress, setBAddress] = useState("");
  const [bDistrict, setBDistrict] = useState("");
  const [bLat, setBLat] = useState(-6.2607);
  const [bLng, setBLng] = useState(106.8131);
  const [bOpen, setBOpen] = useState("08:00");
  const [bClose, setBClose] = useState("22:00");

  // Add Branch Modal
  const [branchTarget, setBranchTarget] =
    useState<MerchantWithBranches | null>(null);

  const resetFormFields = useCallback(
    (defaultBranchName: string) => {
      setOwnerId(user?.id ?? "");
      setMName("");
      setMDesc("");
      setBName(defaultBranchName);
      setBPhone("");
      setBAddress("");
      setBDistrict("");
      setBLat(-6.2607);
      setBLng(106.8131);
      setBOpen("08:00");
      setBClose("22:00");
      setModalError(null);
    },
    [user?.id]
  );

  const openCreateModal = () => {
    setBranchTarget(null);
    resetFormFields("Pusat");
    setShowCreateModal(true);
  };

  const openAddBranchModal = (merchant: MerchantWithBranches) => {
    setShowCreateModal(false);
    resetFormFields("");
    setBranchTarget(merchant);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [data, ownerList] = await Promise.all([
        getMerchantsWithBranches(),
        getMerchantOwnerCandidates(),
      ]);
      setMerchants(data);
      setOwners(ownerList);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal memuat data warung."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!adminReady) return;
    loadData();
  }, [adminReady, loadData]);

  const handleCreateMerchant = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedOwnerId = ownerId || user?.id;
    if (!resolvedOwnerId) return;
    setSubmitting(true);
    setModalError(null);
    try {
      await createMerchantWithBranch({
        owner_id: resolvedOwnerId,
        name: mName.trim(),
        slug: `${toSlug(mName)}-${Date.now().toString().slice(-4)}`,
        description: mDesc.trim(),
        branch_name: bName.trim(),
        phone_wa: bPhone.trim(),
        address_text: bAddress.trim(),
        district: bDistrict.trim(),
        lat: bLat,
        lng: bLng,
        open_time: bOpen,
        close_time: bClose,
      });
      setShowCreateModal(false);
      resetFormFields("Pusat");
      await loadData();
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Gagal mendaftarkan warung."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchTarget) return;
    setSubmitting(true);
    setModalError(null);
    try {
      await createBranch({
        merchant_id: branchTarget.id,
        branch_name: bName.trim(),
        phone_wa: bPhone.trim(),
        address_text: bAddress.trim(),
        district: bDistrict.trim(),
        lat: bLat,
        lng: bLng,
        open_time: bOpen,
        close_time: bClose,
      });
      setBranchTarget(null);
      resetFormFields("Pusat");
      await loadData();
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Gagal menambah cabang."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleBranchOpen = async (branchId: string, isOpen: boolean) => {
    setBusyId(branchId);
    setErrorMsg(null);
    try {
      await updateBranch(branchId, { is_open: !isOpen });
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengubah status buka cabang."
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteBranch = async (branchId: string, branchName: string) => {
    if (!window.confirm(`Hapus cabang "${branchName}"?`)) return;
    setBusyId(branchId);
    setErrorMsg(null);
    try {
      await deleteBranch(branchId);
      await loadData();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Gagal menghapus cabang.";
      setErrorMsg(
        msg.includes("foreign key") || msg.includes("orders")
          ? `Cabang "${branchName}" tidak dapat dihapus karena sudah memiliki riwayat pesanan. Nonaktifkan warung atau tutup cabang sebagai gantinya.`
          : msg
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleMerchantActive = async (
    merchantId: string,
    isActive: boolean
  ) => {
    setBusyId(merchantId);
    setErrorMsg(null);
    try {
      await updateMerchant(merchantId, { is_active: !isActive });
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengubah status warung."
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteMerchant = async (
    merchantId: string,
    merchantName: string
  ) => {
    if (
      !window.confirm(
        `Hapus warung "${merchantName}" beserta seluruh cabang dan menunya?`
      )
    ) {
      return;
    }
    setBusyId(merchantId);
    setErrorMsg(null);
    try {
      await deleteMerchant(merchantId);
      await loadData();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Gagal menghapus warung.";
      setErrorMsg(
        msg.includes("foreign key") || msg.includes("orders")
          ? `Warung "${merchantName}" tidak dapat dihapus karena cabangnya sudah memiliki riwayat pesanan. Gunakan tombol Nonaktifkan sebagai gantinya.`
          : msg
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AdminLayout
      title="Mitra Warung & Cabang"
      subtitle="Kelola pendaftaran warung, cabang aktif, dan koordinat lokasi"
      actions={
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 text-white px-4 py-2 text-xs font-semibold hover:bg-orange-600 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Daftarkan Warung Baru
        </button>
      }
    >
      {errorMsg ? (
        <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 text-sm">
          {errorMsg}
        </div>
      ) : null}

      {loading ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-12 flex items-center justify-center gap-2 text-slate-500 text-sm">
          <Loader2 className="w-5 h-5 animate-spin text-orange-500" />
          <span>Memuat daftar warung...</span>
        </div>
      ) : merchants.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-12 text-center flex flex-col items-center gap-3">
          <Store className="w-10 h-10 text-slate-300" />
          <p className="text-sm font-semibold text-slate-800">
            Belum ada mitra warung terdaftar
          </p>
          <p className="text-xs text-slate-500">
            Klik tombol &ldquo;Daftarkan Warung Baru&rdquo; untuk menambahkan
            warung &amp; cabang pertama.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {merchants.map((w) => (
            <article
              key={w.id}
              className="rounded-2xl bg-white border border-slate-200 p-5 flex flex-col gap-4 justify-between"
            >
              <div className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
                      <Store className="w-4 h-4 text-orange-500 shrink-0" />
                      {w.name}
                    </h2>
                    <p className="text-xs text-slate-500 font-mono">
                      /{w.slug}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold shrink-0 ${
                      w.is_active
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {w.is_active ? "Aktif" : "Nonaktif"}
                  </span>
                </div>

                {w.description ? (
                  <p className="text-xs text-slate-600">{w.description}</p>
                ) : null}

                {/* Branches list */}
                <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">
                      Cabang ({w.merchant_branches.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => openAddBranchModal(w)}
                      className="text-xs font-semibold text-orange-600 hover:underline cursor-pointer"
                    >
                      + Tambah Cabang
                    </button>
                  </div>

                  {w.merchant_branches.map((b) => (
                    <div
                      key={b.id}
                      className="rounded-xl bg-slate-50 border border-slate-200/70 p-3 flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-orange-500" />
                          {b.branch_name}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === b.id}
                            onClick={() =>
                              handleToggleBranchOpen(b.id, b.is_open)
                            }
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold disabled:opacity-60 cursor-pointer ${
                              b.is_open
                                ? "bg-emerald-100 text-emerald-700"
                                : "bg-slate-200 text-slate-600"
                            }`}
                          >
                            {b.is_open ? "Buka" : "Tutup"}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === b.id}
                            onClick={() =>
                              handleDeleteBranch(b.id, b.branch_name)
                            }
                            aria-label="Hapus cabang"
                            className="text-slate-400 hover:text-rose-600 disabled:opacity-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">
                        {b.address_text}
                      </p>
                      <div className="flex items-center gap-3 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-3 h-3" /> {b.phone_wa}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" /> {b.open_time}–
                          {b.close_time}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={busyId === w.id}
                  onClick={() => handleToggleMerchantActive(w.id, w.is_active)}
                  className="flex-1 rounded-xl border border-slate-200 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                >
                  {w.is_active ? "Nonaktifkan" : "Aktifkan"}
                </button>
                <button
                  type="button"
                  disabled={busyId === w.id}
                  onClick={() => handleDeleteMerchant(w.id, w.name)}
                  className="rounded-xl border border-rose-200 bg-rose-50 text-rose-700 px-3 py-2 text-xs font-semibold hover:bg-rose-100 disabled:opacity-60 cursor-pointer"
                >
                  Hapus
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Modal Tambah Warung + Cabang Pertama */}
      {showCreateModal ? (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateMerchant}
            className="bg-white rounded-2xl max-w-lg w-full p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-base font-bold text-slate-900">
                Daftarkan Warung &amp; Cabang Pertama
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowCreateModal(false);
                  setModalError(null);
                }}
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

            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-700">
                Akun Pemilik Warung
              </span>
              <select
                required
                value={ownerId}
                onChange={(e) => setOwnerId(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.full_name || "Pengguna"}
                    {o.phone ? ` (${o.phone})` : ""}
                    {o.id === user?.id ? " — Akun Admin Ini" : ""}
                  </option>
                ))}
              </select>
              <span className="text-[11px] text-slate-500">
                Status mitra warung (is_merchant) otomatis diaktifkan untuk akun terpilih.
              </span>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-700">
                Nama Warung / Brand
              </span>
              <input
                type="text"
                required
                value={mName}
                onChange={(e) => setMName(e.target.value)}
                placeholder="Contoh: Warung Nusantara"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-700">
                Deskripsi Singkat
              </span>
              <input
                type="text"
                value={mDesc}
                onChange={(e) => setMDesc(e.target.value)}
                placeholder="Masakan rumahan khas Nusantara"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-700">
                  Nama Cabang
                </span>
                <input
                  type="text"
                  required
                  value={bName}
                  onChange={(e) => setBName(e.target.value)}
                  placeholder="Cabang Kemang"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-700">
                  No. WhatsApp Warung
                </span>
                <input
                  type="tel"
                  required
                  value={bPhone}
                  onChange={(e) => setBPhone(e.target.value)}
                  placeholder="0812xxxxxxxx"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-slate-700">
                Lokasi Cabang di Peta (Cari Alamat / Geser Pin)
              </span>
              <MapPicker
                lat={bLat}
                lng={bLng}
                address={bAddress}
                onChange={(loc) => {
                  setBLat(loc.lat);
                  setBLng(loc.lng);
                  setBAddress(loc.address);
                }}
              />
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-700">
                Alamat Lengkap Cabang
              </span>
              <input
                type="text"
                required
                value={bAddress}
                onChange={(e) => setBAddress(e.target.value)}
                placeholder="Ketik alamat atau pilih titik dari peta di atas..."
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <span className="text-[11px] font-mono text-slate-400">
                Koordinat: {bLat.toFixed(5)}, {bLng.toFixed(5)}
              </span>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-700">
                  Kecamatan / Area
                </span>
                <input
                  type="text"
                  value={bDistrict}
                  onChange={(e) => setBDistrict(e.target.value)}
                  placeholder="Kemang"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-slate-700">
                    Buka
                  </span>
                  <input
                    type="text"
                    value={bOpen}
                    onChange={(e) => setBOpen(e.target.value)}
                    className="rounded-xl border border-slate-200 px-2.5 py-2 text-sm"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-slate-700">
                    Tutup
                  </span>
                  <input
                    type="text"
                    value={bClose}
                    onChange={(e) => setBClose(e.target.value)}
                    className="rounded-xl border border-slate-200 px-2.5 py-2 text-sm"
                  />
                </label>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-orange-500 text-white py-2.5 text-sm font-semibold hover:bg-orange-600 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? "Menyimpan..." : "Simpan Warung & Cabang"}
            </button>
          </form>
        </div>
      ) : null}

      {/* Modal Tambah Cabang */}
      {branchTarget ? (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleAddBranch}
            className="bg-white rounded-2xl max-w-lg w-full p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-base font-bold text-slate-900">
                Tambah Cabang: {branchTarget.name}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setBranchTarget(null);
                  setModalError(null);
                }}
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

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-700">
                  Nama Cabang
                </span>
                <input
                  type="text"
                  required
                  value={bName}
                  onChange={(e) => setBName(e.target.value)}
                  placeholder="Cabang Cipete"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-700">
                  No. WhatsApp Cabang
                </span>
                <input
                  type="tel"
                  required
                  value={bPhone}
                  onChange={(e) => setBPhone(e.target.value)}
                  placeholder="0812xxxxxxxx"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-slate-700">
                Lokasi Cabang di Peta (Cari Alamat / Geser Pin)
              </span>
              <MapPicker
                lat={bLat}
                lng={bLng}
                address={bAddress}
                onChange={(loc) => {
                  setBLat(loc.lat);
                  setBLng(loc.lng);
                  setBAddress(loc.address);
                }}
              />
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-700">
                Alamat Cabang
              </span>
              <input
                type="text"
                required
                value={bAddress}
                onChange={(e) => setBAddress(e.target.value)}
                placeholder="Ketik alamat atau pilih titik dari peta di atas..."
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <span className="text-[11px] font-mono text-slate-400">
                Koordinat: {bLat.toFixed(5)}, {bLng.toFixed(5)}
              </span>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-700">
                  Kecamatan / Area
                </span>
                <input
                  type="text"
                  value={bDistrict}
                  onChange={(e) => setBDistrict(e.target.value)}
                  placeholder="Cipete"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-slate-700">
                    Buka
                  </span>
                  <input
                    type="text"
                    value={bOpen}
                    onChange={(e) => setBOpen(e.target.value)}
                    className="rounded-xl border border-slate-200 px-2.5 py-2 text-sm"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-slate-700">
                    Tutup
                  </span>
                  <input
                    type="text"
                    value={bClose}
                    onChange={(e) => setBClose(e.target.value)}
                    className="rounded-xl border border-slate-200 px-2.5 py-2 text-sm"
                  />
                </label>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-slate-900 text-white py-2.5 text-sm font-semibold hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? "Menyimpan..." : "Simpan Cabang"}
            </button>
          </form>
        </div>
      ) : null}
    </AdminLayout>
  );
}

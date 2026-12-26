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
  Eye,
  EyeOff,
  UserPlus,
  Users,
  Copy,
  Check,
  Wand2,
} from "lucide-react";
import { AdminLayout, useAdminReady } from "@/components/admin/AdminLayout";
import { useAuth } from "@/lib/store/auth-context";
import {
  createBranch,
  createMerchantOwnerAccount,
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

function generateMerchantPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  let out = "KP-";
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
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
  const [ownerMode, setOwnerMode] = useState<"new" | "existing">("new");
  const [ownerId, setOwnerId] = useState("");
  const [ownerFullName, setOwnerFullName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");
  const [showOwnerPassword, setShowOwnerPassword] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<{
    merchantName: string;
    ownerName: string;
    email: string;
    password: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);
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
      setOwnerMode("new");
      setOwnerId(user?.id ?? "");
      setOwnerFullName("");
      setOwnerEmail("");
      setOwnerPassword("");
      setShowOwnerPassword(false);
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
    setSubmitting(true);
    setModalError(null);
    try {
      let resolvedOwnerId = ownerId || user?.id;
      let newAccountCreds: {
        merchantName: string;
        ownerName: string;
        email: string;
        password: string;
      } | null = null;

      if (ownerMode === "new") {
        if (!ownerFullName.trim()) {
          throw new Error("Nama pemilik warung wajib diisi.");
        }
        if (!ownerEmail.trim()) {
          throw new Error("Email login pemilik warung wajib diisi.");
        }
        if (ownerPassword.length < 6) {
          throw new Error("Kata sandi pemilik warung minimal 6 karakter.");
        }

        const created = await createMerchantOwnerAccount({
          full_name: ownerFullName.trim(),
          email: ownerEmail.trim().toLowerCase(),
          password: ownerPassword,
          phone: bPhone.trim() || undefined,
        });
        resolvedOwnerId = created.user_id;
        newAccountCreds = {
          merchantName: mName.trim(),
          ownerName: created.full_name,
          email: created.email,
          password: ownerPassword,
        };
      }

      if (!resolvedOwnerId) {
        throw new Error("Akun pemilik warung belum dipilih.");
      }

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
      if (newAccountCreds) {
        setCreatedCredentials(newAccountCreds);
        setCopiedCreds(false);
      }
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
      {createdCredentials ? (
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-1 text-sm">
            <p className="font-bold text-emerald-900">
              Warung &amp; Akun Pemilik Berhasil Dibuat!
            </p>
            <p className="text-emerald-800 text-xs">
              Bagikan info login ini kepada{" "}
              <span className="font-semibold">
                {createdCredentials.ownerName}
              </span>{" "}
              ({createdCredentials.merchantName}) untuk masuk ke panel{" "}
              <span className="font-mono">/merchant</span>:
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
                const text = `Akun Mitra Warung Kita Pesan (${createdCredentials.merchantName})\nEmail: ${createdCredentials.email}\nKata Sandi: ${createdCredentials.password}\nMasuk di: ${window.location.origin}/login`;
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

            <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  Akun Pemilik Warung
                </span>
                <div className="inline-flex rounded-lg bg-slate-200/80 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setOwnerMode("new")}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                      ownerMode === "new"
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Buat Akun Baru
                  </button>
                  <button
                    type="button"
                    onClick={() => setOwnerMode("existing")}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                      ownerMode === "existing"
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    Akun Sudah Ada
                  </button>
                </div>
              </div>

              {ownerMode === "new" ? (
                <div className="flex flex-col gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-slate-700">
                      Nama Lengkap Pemilik
                    </span>
                    <input
                      type="text"
                      required
                      value={ownerFullName}
                      onChange={(e) => setOwnerFullName(e.target.value)}
                      placeholder="Contoh: Ibu Siti Rahayu"
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                    />
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-semibold text-slate-700">
                        Email Login Pemilik
                      </span>
                      <input
                        type="email"
                        required
                        value={ownerEmail}
                        onChange={(e) => setOwnerEmail(e.target.value)}
                        placeholder="warung@contoh.com"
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
                            setOwnerPassword(generateMerchantPassword());
                            setShowOwnerPassword(true);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-600 hover:text-orange-700 cursor-pointer"
                        >
                          <Wand2 className="w-3 h-3" />
                          Acak
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          type={showOwnerPassword ? "text" : "password"}
                          required
                          minLength={6}
                          value={ownerPassword}
                          onChange={(e) => setOwnerPassword(e.target.value)}
                          placeholder="Min. 6 karakter"
                          className="w-full rounded-xl border border-slate-200 bg-white pl-3 pr-9 py-2 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowOwnerPassword((v) => !v)}
                          aria-label={
                            showOwnerPassword
                              ? "Sembunyikan sandi"
                              : "Tampilkan sandi"
                          }
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          {showOwnerPassword ? (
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
                    mitra warung dan otomatis terhubung ke warung ini.
                  </span>
                </div>
              ) : (
                <label className="flex flex-col gap-1">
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
                    Status mitra warung (is_merchant) otomatis diaktifkan untuk
                    akun terpilih.
                  </span>
                </label>
              )}
            </div>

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

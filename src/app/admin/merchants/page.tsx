"use client";

import { validCoordinates } from "@/lib/utils/location";
import React, { useCallback, useEffect, useMemo, useState } from "react";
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
  Image as ImageIcon,
  Camera,
  Search,
  LayoutGrid,
  Table2,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { AdminLayout, useAdminReady } from "@/components/admin/AdminLayout";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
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
  uploadAdminMerchantAsset,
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

  // View mode, search, filter & pagination
  const [viewMode, setViewMode] = useState<"grid" | "table">("table");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "active" | "inactive"
  >("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(9);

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
  const [createLogoFile, setCreateLogoFile] = useState<File | null>(null);
  const [createLogoPreview, setCreateLogoPreview] = useState<string | null>(null);
  const [createBannerFile, setCreateBannerFile] = useState<File | null>(null);
  const [createBannerPreview, setCreateBannerPreview] = useState<string | null>(null);
  const [bName, setBName] = useState("Pusat");
  const [bPhone, setBPhone] = useState("");
  const [addressEditVersion,setAddressEditVersion]=useState(0);
  const [bAddress, setBAddress] = useState("");
  const [bDistrict, setBDistrict] = useState("");
  const [bPinConfirmed,setBPinConfirmed]=useState(false);
  const [bLat, setBLat] = useState(-6.2607);
  const [bLng, setBLng] = useState(106.8131);
  const [bOpen, setBOpen] = useState("08:00");
  const [bClose, setBClose] = useState("22:00");

  // Edit Merchant Profile & Banner Modal
  const [profileTarget, setProfileTarget] =
    useState<MerchantWithBranches | null>(null);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editLogoUrl, setEditLogoUrl] = useState<string | null>(null);
  const [editBannerUrl, setEditBannerUrl] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);

  // Add Branch Modal
  const [branchTarget, setBranchTarget] =
    useState<MerchantWithBranches | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{
    kind: "branch" | "merchant";
    id: string;
    name: string;
  } | null>(null);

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
      setCreateLogoFile(null);
      setCreateLogoPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setCreateBannerFile(null);
      setCreateBannerPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setBName(defaultBranchName);
      setBPhone("");
      setBAddress("");
      setBDistrict("");
      setBPinConfirmed(false);
      setBLat(-6.2607);
      setBLng(106.8131);
      setBOpen("08:00");
      setBClose("22:00");
      setModalError(null);
    },
    [user?.id]
  );

  const openProfileModal = (merchant: MerchantWithBranches) => {
    setShowCreateModal(false);
    setBranchTarget(null);
    setModalError(null);
    setProfileTarget(merchant);
    setEditName(merchant.name);
    setEditDesc(merchant.description ?? "");
    setEditLogoUrl(merchant.logo_url ?? null);
    setEditBannerUrl(merchant.banner_url ?? null);
  };

  const handleUploadProfileAsset = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: "logo" | "banner"
  ) => {
    const file = e.target.files?.[0];
    if (!file || !profileTarget) return;
    setModalError(null);
    if (kind === "logo") setUploadingLogo(true);
    else setUploadingBanner(true);

    try {
      const publicUrl = await uploadAdminMerchantAsset(
        file,
        profileTarget.id,
        kind
      );
      if (kind === "logo") {
        setEditLogoUrl(publicUrl);
        await updateMerchant(profileTarget.id, { logo_url: publicUrl });
      } else {
        setEditBannerUrl(publicUrl);
        await updateMerchant(profileTarget.id, { banner_url: publicUrl });
      }
      await loadData();
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Gagal mengunggah gambar warung."
      );
    } finally {
      if (kind === "logo") setUploadingLogo(false);
      else setUploadingBanner(false);
    }
  };

  const handleSaveProfileModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileTarget) return;
    setSubmitting(true);
    setModalError(null);
    try {
      await updateMerchant(profileTarget.id, {
        name: editName.trim(),
        description: editDesc.trim() || null,
        logo_url: editLogoUrl,
        banner_url: editBannerUrl,
      });
      setProfileTarget(null);
      await loadData();
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Gagal menyimpan profil warung."
      );
    } finally {
      setSubmitting(false);
    }
  };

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
      if(!bPinConfirmed || !validCoordinates(bLat,bLng))throw new Error("Konfirmasikan lokasi cabang pada peta terlebih dahulu.");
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

      const createdMerchant = await createMerchantWithBranch({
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

      if (createdMerchant?.id && (createLogoFile || createBannerFile)) {
        const assetUpdates: { logo_url?: string; banner_url?: string } = {};
        if (createLogoFile) {
          assetUpdates.logo_url = await uploadAdminMerchantAsset(
            createLogoFile,
            createdMerchant.id,
            "logo"
          );
        }
        if (createBannerFile) {
          assetUpdates.banner_url = await uploadAdminMerchantAsset(
            createBannerFile,
            createdMerchant.id,
            "banner"
          );
        }
        await updateMerchant(createdMerchant.id, assetUpdates);
      }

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
      if(!bPinConfirmed || !validCoordinates(bLat,bLng))throw new Error("Konfirmasikan lokasi cabang pada peta terlebih dahulu.");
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

  const handleDeleteBranch = (branchId: string, branchName: string) => {
    setConfirmDelete({ kind: "branch", id: branchId, name: branchName });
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

  const handleDeleteMerchant = (merchantId: string, merchantName: string) => {
    setConfirmDelete({ kind: "merchant", id: merchantId, name: merchantName });
  };

  const executeConfirmDelete = async () => {
    if (!confirmDelete) return;
    const { kind, id, name } = confirmDelete;
    setBusyId(id);
    setErrorMsg(null);
    try {
      if (kind === "branch") {
        await deleteBranch(id);
      } else {
        await deleteMerchant(id);
      }
      setConfirmDelete(null);
      await loadData();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : kind === "branch"
            ? "Gagal menghapus cabang."
            : "Gagal menghapus warung.";
      setErrorMsg(
        msg.includes("foreign key") || msg.includes("orders")
          ? kind === "branch"
            ? `Cabang "${name}" tidak dapat dihapus karena sudah memiliki riwayat pesanan. Nonaktifkan warung atau tutup cabang sebagai gantinya.`
            : `Warung "${name}" tidak dapat dihapus karena cabangnya sudah memiliki riwayat pesanan. Gunakan tombol Nonaktifkan sebagai gantinya.`
          : msg
      );
      setConfirmDelete(null);
    } finally {
      setBusyId(null);
    }
  };

  const filteredMerchants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return merchants.filter((w) => {
      if (statusFilter === "active" && !w.is_active) return false;
      if (statusFilter === "inactive" && w.is_active) return false;
      if (!q) return true;

      const matchMerchant =
        w.name.toLowerCase().includes(q) ||
        w.slug.toLowerCase().includes(q) ||
        (w.description || "").toLowerCase().includes(q);

      if (matchMerchant) return true;

      return w.merchant_branches.some(
        (b) =>
          b.branch_name.toLowerCase().includes(q) ||
          b.address_text.toLowerCase().includes(q) ||
          (b.district || "").toLowerCase().includes(q) ||
          (b.phone_wa || "").toLowerCase().includes(q)
      );
    });
  }, [merchants, searchQuery, statusFilter]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredMerchants.length / pageSize)
  );
  const safePage = Math.min(currentPage, totalPages);


  const paginatedMerchants = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredMerchants.slice(start, start + pageSize);
  }, [filteredMerchants, safePage, pageSize]);

  const showingFrom =
    filteredMerchants.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const showingTo = Math.min(
    safePage * pageSize,
    filteredMerchants.length
  );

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

      {/* Toolbar: Search, Filter Status, View Switcher (Tabel / Grid), Page Size */}
      {!loading && merchants.length > 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {setSearchQuery(e.target.value);setCurrentPage(1);}}
                placeholder="Cari nama warung, cabang, alamat, atau kecamatan..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              />
            </div>

            <div className="flex items-center gap-1.5">
              {(
                [
                  { key: "all", label: "Semua" },
                  { key: "active", label: "Aktif" },
                  { key: "inactive", label: "Nonaktif" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {setStatusFilter(tab.key);setCurrentPage(1);}}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    statusFilter === tab.key
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2.5">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <span>Tampil:</span>
              <select
                value={pageSize}
                onChange={(e) => {setPageSize(Number(e.target.value));setCurrentPage(1);}}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800"
              >
                <option value={6}>6</option>
                <option value={9}>9</option>
                <option value={12}>12</option>
                <option value={24}>24</option>
              </select>
            </label>

            <div className="inline-flex items-center rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  viewMode === "table"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                <span>Tabel</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  viewMode === "grid"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Grid</span>
              </button>
            </div>
          </div>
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
      ) : filteredMerchants.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-12 text-center flex flex-col items-center gap-2">
          <Search className="w-9 h-9 text-slate-300" />
          <p className="text-sm font-semibold text-slate-800">
            Warung atau alamat tidak ditemukan
          </p>
          <p className="text-xs text-slate-500">
            Coba kata kunci lain atau ubah filter status di atas.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery("");
              setStatusFilter("all");
            }}
            className="mt-1 rounded-xl border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Reset Pencarian
          </button>
        </div>
      ) : viewMode === "table" ? (
        <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 pl-5 pr-3">Mitra Warung</th>
                  <th className="py-3.5 px-3">Cabang &amp; Alamat</th>
                  <th className="py-3.5 px-3">Status</th>
                  <th className="py-3.5 pl-3 pr-5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {paginatedMerchants.map((w) => (
                  <tr
                    key={w.id}
                    className="hover:bg-slate-50/70 align-top transition-colors"
                  >
                    <td className="py-4 pl-5 pr-3 min-w-[220px]">
                      <div className="flex items-start gap-3">
                        {w.logo_url ? (
                          <img
                            src={w.logo_url}
                            alt={w.name}
                            className="w-10 h-10 rounded-xl object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-xl bg-orange-50 border border-orange-100 text-orange-500 flex items-center justify-center shrink-0">
                            <Store className="w-4 h-4" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 truncate">
                            {w.name}
                          </p>
                          <p className="text-[11px] text-slate-500 font-mono truncate">
                            /{w.slug}
                          </p>
                          {w.description ? (
                            <p className="text-xs text-slate-500 line-clamp-2 mt-0.5 max-w-[240px]">
                              {w.description}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </td>

                    <td className="py-4 px-3 min-w-[300px]">
                      <div className="flex flex-col gap-2">
                        {w.merchant_branches.map((b) => (
                          <div
                            key={b.id}
                            className="rounded-xl bg-slate-50 border border-slate-200/70 p-2.5 flex flex-col gap-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1">
                                <MapPin className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                                {b.branch_name}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={busyId === b.id}
                                  onClick={() =>
                                    handleToggleBranchOpen(b.id, b.is_open)
                                  }
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold disabled:opacity-60 cursor-pointer ${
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
                            <p className="text-[11px] text-slate-600 leading-snug">
                              {b.address_text}
                            </p>
                            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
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
                        <button
                          type="button"
                          onClick={() => openAddBranchModal(w)}
                          className="self-start text-xs font-semibold text-orange-600 hover:underline cursor-pointer"
                        >
                          + Tambah Cabang
                        </button>
                      </div>
                    </td>

                    <td className="py-4 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          w.is_active
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {w.is_active ? "Aktif" : "Nonaktif"}
                      </span>
                    </td>

                    <td className="py-4 pl-3 pr-5 text-right whitespace-nowrap">
                      <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openProfileModal(w)}
                          className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-orange-50 text-orange-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-orange-100 cursor-pointer"
                        >
                          <ImageIcon className="w-3.5 h-3.5" />
                          Profil
                        </button>
                        <button
                          type="button"
                          disabled={busyId === w.id}
                          onClick={() =>
                            handleToggleMerchantActive(w.id, w.is_active)
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                        >
                          {w.is_active ? "Nonaktifkan" : "Aktifkan"}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === w.id}
                          onClick={() => handleDeleteMerchant(w.id, w.name)}
                          className="rounded-lg border border-rose-200 bg-rose-50 text-rose-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-rose-100 disabled:opacity-60 cursor-pointer"
                        >
                          Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {paginatedMerchants.map((w) => (
            <article
              key={w.id}
              className="rounded-2xl bg-white border border-slate-200 overflow-hidden flex flex-col justify-between"
            >
              <div className="flex flex-col">
                {/* Banner preview */}
                <div className="relative h-24 bg-slate-100 border-b border-slate-100">
                  {w.banner_url ? (
                    <img
                      src={w.banner_url}
                      alt={`Banner ${w.name}`}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
                      <ImageIcon className="w-4 h-4" />
                      <span>Belum ada banner</span>
                    </div>
                  )}
                  <span
                    className={`absolute top-2.5 right-2.5 rounded-full px-2.5 py-0.5 text-xs font-semibold shadow-xs ${
                      w.is_active
                        ? "bg-emerald-50/95 text-emerald-700"
                        : "bg-slate-100/95 text-slate-600"
                    }`}
                  >
                    {w.is_active ? "Aktif" : "Nonaktif"}
                  </span>
                </div>

                <div className="p-5 flex flex-col gap-3">
                  <div className="flex items-start gap-3">
                    {w.logo_url ? (
                      <img
                        src={w.logo_url}
                        alt={w.name}
                        className="w-11 h-11 rounded-xl object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-xl bg-orange-50 border border-orange-100 text-orange-500 flex items-center justify-center shrink-0">
                        <Store className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <h2 className="text-base font-bold text-slate-900 truncate">
                        {w.name}
                      </h2>
                      <p className="text-xs text-slate-500 font-mono truncate">
                        /{w.slug}
                      </p>
                    </div>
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
              </div>

              <div className="flex flex-wrap items-center gap-2 px-5 pb-5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => openProfileModal(w)}
                  className="inline-flex items-center justify-center gap-1 rounded-xl border border-orange-200 bg-orange-50 text-orange-700 px-3 py-2 text-xs font-semibold hover:bg-orange-100 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  Profil &amp; Banner
                </button>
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

      {/* Pagination Bar */}
      {!loading && filteredMerchants.length > 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-slate-500 tabular-nums">
            Menampilkan{" "}
            <strong className="text-slate-800">
              {showingFrom}–{showingTo}
            </strong>{" "}
            dari{" "}
            <strong className="text-slate-800">
              {filteredMerchants.length}
            </strong>{" "}
            warung
          </p>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Sebelumnya
            </button>

            <div className="flex items-center gap-1">
              {Array.from({ length: totalPages }, (_, i) => i + 1)
                .filter((p) => {
                  if (totalPages <= 5) return true;
                  return (
                    p === 1 ||
                    p === totalPages ||
                    Math.abs(p - safePage) <= 1
                  );
                })
                .map((p, idx, arr) => (
                  <React.Fragment key={p}>
                    {idx > 0 && p - arr[idx - 1] > 1 ? (
                      <span className="px-1 text-xs text-slate-400">…</span>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setCurrentPage(p)}
                      className={`min-w-[30px] h-[30px] rounded-lg text-xs font-semibold tabular-nums cursor-pointer ${
                        p === safePage
                          ? "bg-slate-900 text-white"
                          : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {p}
                    </button>
                  </React.Fragment>
                ))}
            </div>

            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              Berikutnya
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : null}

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

            {/* Opsional: Foto Profil/Logo & Banner Warung */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  Logo / Foto Profil (Opsional)
                </span>
                <label className="rounded-xl border border-dashed border-slate-300 bg-white p-2.5 flex items-center gap-2.5 cursor-pointer hover:border-slate-400">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      if (createLogoPreview) URL.revokeObjectURL(createLogoPreview);
                      setCreateLogoFile(f);
                      setCreateLogoPreview(URL.createObjectURL(f));
                    }}
                    className="sr-only"
                  />
                  {createLogoPreview ? (
                    <img
                      src={createLogoPreview}
                      alt="Preview logo"
                      className="w-10 h-10 rounded-lg object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                      <Camera className="w-4 h-4" />
                    </div>
                  )}
                  <span className="text-xs text-slate-600 truncate">
                    {createLogoFile ? createLogoFile.name : "Pilih foto logo..."}
                  </span>
                </label>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  Banner Warung (Opsional)
                </span>
                <label className="rounded-xl border border-dashed border-slate-300 bg-white p-2.5 flex items-center gap-2.5 cursor-pointer hover:border-slate-400">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      if (createBannerPreview)
                        URL.revokeObjectURL(createBannerPreview);
                      setCreateBannerFile(f);
                      setCreateBannerPreview(URL.createObjectURL(f));
                    }}
                    className="sr-only"
                  />
                  {createBannerPreview ? (
                    <img
                      src={createBannerPreview}
                      alt="Preview banner"
                      className="w-14 h-10 rounded-lg object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-14 h-10 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                      <ImageIcon className="w-4 h-4" />
                    </div>
                  )}
                  <span className="text-xs text-slate-600 truncate">
                    {createBannerFile
                      ? createBannerFile.name
                      : "Pilih foto banner..."}
                  </span>
                </label>
              </div>
            </div>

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
              <MapPicker editVersion={addressEditVersion}
                lat={bLat}
                lng={bLng}
                address={bAddress}
                onChange={(loc) => {
                  setBPinConfirmed(true);setBLat(loc.lat);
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
                onChange={(e) => {setBAddress(e.target.value);setBPinConfirmed(false);setAddressEditVersion(version=>version+1);}}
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
              <MapPicker editVersion={addressEditVersion}
                lat={bLat}
                lng={bLng}
                address={bAddress}
                onChange={(loc) => {
                  setBPinConfirmed(true);setBLat(loc.lat);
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
                onChange={(e) => {setBAddress(e.target.value);setBPinConfirmed(false);setAddressEditVersion(version=>version+1);}}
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

      {/* Modal Edit Profil, Logo & Banner Warung */}
      {profileTarget ? (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveProfileModal}
            className="bg-white rounded-2xl max-w-lg w-full p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Profil, Logo &amp; Banner Warung
                </h2>
                <p className="text-xs text-slate-500">
                  Bantu melengkapi tampilan visual untuk{" "}
                  <strong>{profileTarget.name}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setProfileTarget(null);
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

            {/* Banner Warung */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Banner Warung (16:9)
                </span>
                {editBannerUrl ? (
                  <button
                    type="button"
                    onClick={() => setEditBannerUrl(null)}
                    className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                  >
                    Hapus Banner
                  </button>
                ) : null}
              </div>
              <div className="relative h-36 rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                {editBannerUrl ? (
                  <img
                    src={editBannerUrl}
                    alt="Banner warung"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-xs text-slate-400">
                    <ImageIcon className="w-6 h-6" />
                    <span>Belum ada banner warung</span>
                  </div>
                )}
                <label className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1.5 rounded-full bg-slate-900/90 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer hover:bg-slate-900">
                  {uploadingBanner ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Camera className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {uploadingBanner ? "Mengunggah..." : "Unggah Banner"}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingBanner}
                    onChange={(e) => handleUploadProfileAsset(e, "banner")}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            {/* Logo / Foto Profil Warung */}
            <div className="flex items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              {editLogoUrl ? (
                <img
                  src={editLogoUrl}
                  alt="Logo warung"
                  className="w-16 h-16 rounded-2xl object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-2xl bg-orange-100 text-orange-600 flex items-center justify-center shrink-0">
                  <Store className="w-7 h-7" />
                </div>
              )}
              <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-slate-800">
                  Foto Profil / Logo Warung
                </span>
                <p className="text-[11px] text-slate-500">
                  Otomatis dikompres maks. 450 KB. Disarankan rasio 1:1.
                </p>
                <div className="flex items-center gap-2 pt-0.5">
                  <label className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer hover:bg-slate-800">
                    {uploadingLogo ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {uploadingLogo ? "Mengunggah..." : "Unggah Logo"}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingLogo}
                      onChange={(e) => handleUploadProfileAsset(e, "logo")}
                      className="sr-only"
                    />
                  </label>
                  {editLogoUrl ? (
                    <button
                      type="button"
                      onClick={() => setEditLogoUrl(null)}
                      className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      Hapus
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-700">
                Nama Warung / Brand
              </span>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-700">
                Deskripsi Singkat
              </span>
              <textarea
                rows={2}
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                placeholder="Ceritakan menu andalan warung..."
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>

            <button
              type="submit"
              disabled={submitting || uploadingLogo || uploadingBanner}
              className="rounded-xl bg-orange-500 text-white py-2.5 text-sm font-semibold hover:bg-orange-600 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? "Menyimpan..." : "Simpan Profil & Banner"}
            </button>
          </form>
        </div>
      ) : null}

      <ConfirmModal
        open={Boolean(confirmDelete)}
        title={
          confirmDelete?.kind === "branch"
            ? "Hapus Cabang Warung?"
            : "Hapus Mitra Warung?"
        }
        description={
          confirmDelete
            ? confirmDelete.kind === "branch"
              ? `Hapus cabang "${confirmDelete.name}"? Tindakan ini tidak dapat dibatalkan.`
              : `Hapus warung "${confirmDelete.name}" beserta seluruh cabang dan menunya?`
            : ""
        }
        confirmLabel="Ya, Hapus"
        tone="danger"
        loading={Boolean(confirmDelete && busyId === confirmDelete.id)}
        onConfirm={executeConfirmDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </AdminLayout>
  );
}

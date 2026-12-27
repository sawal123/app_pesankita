"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Users,
  Search,
  RefreshCw,
  Loader2,
  Shield,
  Store,
  Bike,
  UserCheck,
  Ban,
  CheckCircle2,
  AlertTriangle,
  Mail,
  Phone,
} from "lucide-react";
import { AdminLayout, useAdminReady } from "@/components/admin/AdminLayout";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { useAuth } from "@/lib/store/auth-context";
import {
  getAdminUsers,
  toggleAdminUserBlock,
  type AdminUserRow,
} from "@/lib/supabase/queries/admin";

type RoleFilter =
  | "all"
  | "customer"
  | "merchant"
  | "driver"
  | "admin"
  | "blocked";

function formatShortDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "Belum pernah";
  return new Date(iso).toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getInitials(name: string, email: string | null): string {
  const src = (name || email || "U").trim();
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function AdminUsersPage() {
  const { user: currentAdmin } = useAuth();
  const adminReady = useAdminReady();

  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [rpcAvailable, setRpcAvailable] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [blockTarget, setBlockTarget] = useState<AdminUserRow | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await getAdminUsers();
      setUsers(res.users);
      setRpcAvailable(res.rpcAvailable);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal memuat daftar pengguna."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!adminReady) return;
    loadUsers();
  }, [adminReady, loadUsers]);

  const stats = useMemo(() => {
    const activeUsers = users.filter((u) => !u.deleted_at);
    return {
      total: activeUsers.length,
      customers: activeUsers.filter(
        (u) => u.is_customer && !u.is_merchant && !u.is_driver && !u.is_admin
      ).length,
      merchants: activeUsers.filter((u) => u.is_merchant).length,
      drivers: activeUsers.filter((u) => u.is_driver).length,
      admins: activeUsers.filter((u) => u.is_admin).length,
      blocked: users.filter((u) => u.is_blocked || Boolean(u.deleted_at)).length,
    };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter === "customer" && (!u.is_customer || u.deleted_at)) {
        return false;
      }
      if (roleFilter === "merchant" && (!u.is_merchant || u.deleted_at)) {
        return false;
      }
      if (roleFilter === "driver" && (!u.is_driver || u.deleted_at)) {
        return false;
      }
      if (roleFilter === "admin" && (!u.is_admin || u.deleted_at)) {
        return false;
      }
      if (roleFilter === "blocked" && !u.is_blocked && !u.deleted_at) {
        return false;
      }

      if (!q) return true;
      return (
        (u.full_name || "").toLowerCase().includes(q) ||
        (u.email || "").toLowerCase().includes(q) ||
        (u.phone || "").toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q)
      );
    });
  }, [users, query, roleFilter]);

  const handleToggleBlock = (target: AdminUserRow) => {
    setBlockTarget(target);
  };

  const executeToggleBlock = async () => {
    if (!blockTarget) return;
    const nextBlocked = !blockTarget.is_blocked;

    setBusyId(blockTarget.id);
    setErrorMsg(null);
    try {
      await toggleAdminUserBlock(blockTarget.id, nextBlocked);
      setBlockTarget(null);
      await loadUsers();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal mengubah status blokir pengguna."
      );
      setBlockTarget(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AdminLayout
      title="Daftar Pengguna"
      subtitle="Pantau seluruh akun pelanggan, mitra warung, mitra driver, dan admin pusat"
      actions={
        <button
          type="button"
          onClick={loadUsers}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Segarkan
        </button>
      }
    >
      {errorMsg ? (
        <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 text-sm">
          {errorMsg}
        </div>
      ) : null}

      {!rpcAvailable ? (
        <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-900 px-4 py-3 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
          <span>
            Migrasi SQL <code className="font-mono font-semibold">0017_admin_users_rpc.sql</code>{" "}
            belum diterapkan di Supabase. Kolom email, login terakhir, dan ringkasan aktivitas akan muncul setelah migrasi dijalankan.
          </span>
        </div>
      ) : null}

      {/* Ringkasan KPI */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-1">
          <span className="text-xs text-slate-500 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-slate-400" />
            Total Aktif
          </span>
          <span className="text-2xl font-bold text-slate-900 tabular-nums">
            {stats.total}
          </span>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-1">
          <span className="text-xs text-slate-500 flex items-center gap-1.5">
            <UserCheck className="w-3.5 h-3.5 text-sky-500" />
            Pelanggan
          </span>
          <span className="text-2xl font-bold text-slate-900 tabular-nums">
            {stats.customers}
          </span>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-1">
          <span className="text-xs text-slate-500 flex items-center gap-1.5">
            <Store className="w-3.5 h-3.5 text-orange-500" />
            Mitra Warung
          </span>
          <span className="text-2xl font-bold text-slate-900 tabular-nums">
            {stats.merchants}
          </span>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-1">
          <span className="text-xs text-slate-500 flex items-center gap-1.5">
            <Bike className="w-3.5 h-3.5 text-emerald-600" />
            Mitra Driver
          </span>
          <span className="text-2xl font-bold text-slate-900 tabular-nums">
            {stats.drivers}
          </span>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-1">
          <span className="text-xs text-slate-500 flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-violet-600" />
            Admin
          </span>
          <span className="text-2xl font-bold text-slate-900 tabular-nums">
            {stats.admins}
          </span>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col gap-1">
          <span className="text-xs text-slate-500 flex items-center gap-1.5">
            <Ban className="w-3.5 h-3.5 text-rose-500" />
            Diblokir/Hapus
          </span>
          <span className="text-2xl font-bold text-slate-900 tabular-nums">
            {stats.blocked}
          </span>
        </div>
      </section>

      {/* Filter & Pencarian */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: "all", label: "Semua" },
                { key: "customer", label: "Pelanggan" },
                { key: "merchant", label: "Mitra Warung" },
                { key: "driver", label: "Driver" },
                { key: "admin", label: "Admin" },
                { key: "blocked", label: "Diblokir / Dihapus" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setRoleFilter(tab.key)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  roleFilter === tab.key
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
              placeholder="Cari nama, email, atau no. HP..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>
        </div>

        {/* Tabel Pengguna */}
        {loading ? (
          <div className="p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-orange-500" />
            <span>Memuat data pengguna...</span>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-12 text-center flex flex-col items-center gap-2 text-slate-500">
            <Users className="w-8 h-8 text-slate-300" />
            <p className="text-sm font-medium text-slate-700">
              Tidak ada pengguna yang cocok
            </p>
            <p className="text-xs text-slate-500">
              Coba ubah kata kunci pencarian atau pilih filter peran lainnya.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Pengguna</th>
                  <th className="py-3 px-4">Kontak</th>
                  <th className="py-3 px-4">Peran</th>
                  <th className="py-3 px-4">Aktivitas</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Terdaftar</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredUsers.map((u) => {
                  const isSelf = u.id === currentAdmin?.id;
                  const isDeleted = Boolean(u.deleted_at);

                  return (
                    <tr
                      key={u.id}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        isDeleted ? "opacity-60" : ""
                      }`}
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          <div className="w-9 h-9 rounded-full bg-slate-900 text-amber-300 flex items-center justify-center text-xs font-bold shrink-0">
                            {getInitials(u.full_name, u.email)}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate flex items-center gap-1.5">
                              <span>{u.full_name || "Tanpa Nama"}</span>
                              {isSelf ? (
                                <span className="rounded-full bg-slate-100 text-slate-600 px-2 py-0.5 text-[10px] font-semibold">
                                  Anda
                                </span>
                              ) : null}
                            </div>
                            <div className="text-xs text-slate-500 flex items-center gap-1 truncate">
                              <Mail className="w-3 h-3 shrink-0 text-slate-400" />
                              <span className="truncate">
                                {u.email || `ID: ${u.id.slice(0, 8)}…`}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {u.phone ? (
                          <span className="inline-flex items-center gap-1 text-xs text-slate-700 font-mono">
                            <Phone className="w-3 h-3 text-slate-400" />
                            {u.phone}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex flex-wrap gap-1 min-w-[140px]">
                          {u.is_admin ? (
                            <span className="rounded-full bg-violet-100 text-violet-800 px-2.5 py-0.5 text-[11px] font-semibold">
                              Admin
                            </span>
                          ) : null}
                          {u.is_merchant ? (
                            <span className="rounded-full bg-orange-100 text-orange-800 px-2.5 py-0.5 text-[11px] font-semibold">
                              Warung
                            </span>
                          ) : null}
                          {u.is_driver ? (
                            <span className="rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-[11px] font-semibold">
                              Driver
                            </span>
                          ) : null}
                          {u.is_customer ? (
                            <span className="rounded-full bg-sky-100 text-sky-800 px-2.5 py-0.5 text-[11px] font-semibold">
                              Pelanggan
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        <div className="flex flex-col gap-0.5">
                          <span>{u.order_count} pesanan</span>
                          {u.merchant_count > 0 ? (
                            <span className="text-orange-700 font-medium">
                              {u.merchant_count} warung
                            </span>
                          ) : null}
                          {u.driver_status ? (
                            <span className="text-emerald-700 font-medium capitalize">
                              Driver: {u.driver_status}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {isDeleted ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 text-slate-700 px-2.5 py-0.5 text-[11px] font-semibold">
                            Dihapus
                          </span>
                        ) : u.is_blocked ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 text-rose-800 px-2.5 py-0.5 text-[11px] font-semibold">
                            <Ban className="w-3 h-3" />
                            Diblokir
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-[11px] font-semibold">
                            <CheckCircle2 className="w-3 h-3" />
                            Aktif
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap text-xs text-slate-600">
                        <div className="flex flex-col">
                          <span className="font-medium text-slate-800">
                            {formatShortDate(u.created_at)}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            Login: {formatDateTime(u.last_sign_in_at)}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {!isSelf && !isDeleted ? (
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => handleToggleBlock(u)}
                            className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                              u.is_blocked
                                ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200"
                                : "bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200"
                            }`}
                          >
                            {busyId === u.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : u.is_blocked ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : (
                              <Ban className="w-3.5 h-3.5" />
                            )}
                            {u.is_blocked ? "Aktifkan" : "Blokir"}
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/50 text-xs text-slate-500 flex items-center justify-between">
          <span>
            Menampilkan <strong>{filteredUsers.length}</strong> dari{" "}
            <strong>{users.length}</strong> pengguna
          </span>
        </div>
      </section>

      <ConfirmModal
        open={Boolean(blockTarget)}
        title={
          blockTarget?.is_blocked
            ? "Aktifkan Kembali Pengguna?"
            : "Blokir Akun Pengguna?"
        }
        description={
          blockTarget
            ? blockTarget.is_blocked
              ? `Aktifkan kembali akun "${
                  blockTarget.full_name || blockTarget.email || "pengguna ini"
                }" agar dapat menggunakan aplikasi kembali?`
              : `Blokir akun "${
                  blockTarget.full_name || blockTarget.email || "pengguna ini"
                }"? Pengguna tidak akan bisa mengakses layanan sampai diaktifkan kembali.`
            : ""
        }
        confirmLabel={
          blockTarget?.is_blocked ? "Ya, Aktifkan" : "Ya, Blokir Akun"
        }
        tone={blockTarget?.is_blocked ? "success" : "danger"}
        loading={Boolean(blockTarget && busyId === blockTarget.id)}
        onConfirm={executeToggleBlock}
        onCancel={() => setBlockTarget(null)}
      />
    </AdminLayout>
  );
}

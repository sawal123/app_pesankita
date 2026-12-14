"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  MapPin,
  Plus,
  CheckCircle2,
  Trash2,
  Loader2,
  X,
  LogIn,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { MapPicker } from "@/components/maps/MapPicker";
import { useAuth } from "@/lib/store/auth-context";
import {
  createSavedAddress,
  deleteSavedAddress,
  getSavedAddresses,
  setDefaultSavedAddress,
} from "@/lib/supabase/queries/customer";
import type { SavedAddress } from "@/types/database";

export default function SavedAddressesPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [label, setLabel] = useState("Rumah");
  const [addressText, setAddressText] = useState("");
  const [landmark, setLandmark] = useState("");
  const [lat, setLat] = useState(-6.2607);
  const [lng, setLng] = useState(106.8131);
  const [isDefault, setIsDefault] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const loadAddresses = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await getSavedAddresses(user.id);
      setAddresses(data);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal memuat alamat tersimpan."
      );
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    loadAddresses();
  }, [authLoading, user, loadAddresses]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await createSavedAddress({
        user_id: user.id,
        label,
        address_text: addressText,
        landmark,
        lat,
        lng,
        is_default: isDefault || addresses.length === 0,
      });
      setModalOpen(false);
      setAddressText("");
      setLandmark("");
      await loadAddresses();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal menambah alamat."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetDefault = async (addressId: string) => {
    if (!user) return;
    try {
      await setDefaultSavedAddress(user.id, addressId);
      await loadAddresses();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengubah alamat utama."
      );
    }
  };

  const handleDelete = async (addressId: string) => {
    try {
      await deleteSavedAddress(addressId);
      setAddresses((prev) => prev.filter((a) => a.id !== addressId));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal menghapus alamat."
      );
    }
  };

  return (
    <MobileShell className="pb-12">
      <header className="px-page-margin py-gutter-lg border-b border-light-outline-variant flex items-center justify-between bg-light-surface sticky top-0 z-10">
        <div className="flex items-center gap-gutter-md">
          <Link
            href="/profile"
            aria-label="Kembali"
            className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-on-surface"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <h1 className="font-headline text-headline-md text-light-on-surface">
            Alamat Tersimpan
          </h1>
        </div>
        {user ? (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1 rounded-full bg-brand-gold text-on-brand-gold px-gutter-md py-1.5 font-label text-label-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Tambah
          </button>
        ) : null}
      </header>

      <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-md">
        {errorMsg ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">
            {errorMsg}
          </div>
        ) : null}

        {authLoading || loading ? (
          <div className="rounded-xl bg-light-surface-container-low p-gutter-xl flex items-center justify-center gap-2 text-body-sm text-light-on-surface-variant">
            <Loader2 className="w-5 h-5 animate-spin text-brand-gold" />
            <span>Memuat alamat...</span>
          </div>
        ) : !user ? (
          <div className="rounded-xl bg-light-surface-container-low p-gutter-xl text-center flex flex-col items-center gap-gutter-md">
            <LogIn className="w-8 h-8 text-brand-gold" />
            <p className="font-label text-label-lg text-light-on-surface">
              Masuk untuk mengelola alamat Anda
            </p>
            <Link
              href="/login"
              className="rounded-full bg-brand-gold text-on-brand-gold px-gutter-xl py-2 font-label text-label-md"
            >
              Masuk Sekarang
            </Link>
          </div>
        ) : addresses.length === 0 ? (
          <div className="rounded-xl bg-light-surface-container-low p-gutter-xl text-center flex flex-col items-center gap-2">
            <MapPin className="w-8 h-8 text-light-on-surface-variant/60" />
            <p className="font-label text-label-md text-light-on-surface">
              Belum ada alamat tersimpan
            </p>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Tambahkan alamat rumah atau kantor untuk checkout lebih cepat.
            </p>
          </div>
        ) : (
          addresses.map((addr) => (
            <div
              key={addr.id}
              className={`rounded-xl p-gutter-lg border flex flex-col gap-gutter-xs ${
                addr.is_default
                  ? "bg-light-secondary-container/40 border-ink"
                  : "bg-light-surface-container-low border-light-outline-variant"
              }`}
            >
              <div className="flex items-center justify-between w-full">
                <button
                  type="button"
                  onClick={() => handleSetDefault(addr.id)}
                  className="inline-flex items-center gap-1.5 font-label text-label-lg text-light-on-surface cursor-pointer"
                >
                  <MapPin className="w-4 h-4 text-light-primary" />
                  {addr.label}
                  {addr.is_default ? (
                    <span className="rounded-full bg-ink text-on-ink px-2 py-0.5 font-label text-label-sm">
                      Utama
                    </span>
                  ) : null}
                </button>
                <div className="flex items-center gap-2">
                  {addr.is_default ? (
                    <CheckCircle2 className="w-5 h-5 text-ink" />
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSetDefault(addr.id)}
                      className="font-label text-label-sm text-light-primary cursor-pointer"
                    >
                      Jadikan Utama
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDelete(addr.id)}
                    aria-label="Hapus alamat"
                    className="p-1.5 rounded-full bg-light-error-container text-light-on-error-container cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <p className="font-label text-label-md text-light-on-surface">
                {profile?.full_name || "Penerima"}
                {profile?.phone ? ` • ${profile.phone}` : ""}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {addr.address_text}
              </p>
              {addr.landmark ? (
                <p className="font-body text-body-sm text-light-primary">
                  Patokan: {addr.landmark}
                </p>
              ) : null}
            </div>
          ))
        )}
      </main>

      {modalOpen ? (
        <div className="fixed inset-0 z-50 bg-ink/50 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-light-surface p-gutter-lg flex flex-col gap-gutter-md shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-md text-light-on-surface">
                Tambah Alamat Baru
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Tutup"
                className="w-8 h-8 rounded-full bg-light-surface-container-low flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="flex flex-col gap-gutter-md">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Label Alamat</span>
                <input
                  type="text"
                  required
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Rumah / Kantor / Kos"
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-3 py-2 font-body text-body-md"
                />
              </label>

              <div className="flex flex-col gap-1">
                <span className="font-label text-label-sm">
                  Cari Lokasi / Geser Pin Peta
                </span>
                <MapPicker
                  lat={lat}
                  lng={lng}
                  address={addressText}
                  onChange={(loc) => {
                    setLat(loc.lat);
                    setLng(loc.lng);
                    setAddressText(loc.address);
                  }}
                />
              </div>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Alamat Lengkap</span>
                <textarea
                  rows={2}
                  required
                  value={addressText}
                  onChange={(e) => setAddressText(e.target.value)}
                  placeholder="Otomatis terisi dari peta, atau ketik detail jalan/nomor rumah..."
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-3 font-body text-body-md"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Patokan (Opsional)</span>
                <input
                  type="text"
                  value={landmark}
                  onChange={(e) => setLandmark(e.target.value)}
                  placeholder="Contoh: Pagar hitam depan masjid"
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-3 py-2 font-body text-body-md"
                />
              </label>

              <label className="flex items-center justify-between rounded-xl bg-light-surface-container-low px-3 py-2 cursor-pointer">
                <span className="font-label text-label-sm">Jadikan Alamat Utama</span>
                <input
                  type="checkbox"
                  checked={isDefault}
                  onChange={(e) => setIsDefault(e.target.checked)}
                  className="w-4 h-4 accent-ink"
                />
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-full bg-brand-gold text-on-brand-gold py-3 font-label text-label-md cursor-pointer disabled:opacity-60"
              >
                {submitting ? "Menyimpan..." : "Simpan Alamat"}
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </MobileShell>
  );
}

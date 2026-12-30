"use client";

import React, { useEffect, useState } from "react";
import {
  Save,
  Utensils,
  Bike,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Banknote,
  QrCode,
  Upload,
  Trash2,
} from "lucide-react";
import { AdminLayout, useAdminReady } from "@/components/admin/AdminLayout";
import {
  getPlatformSettings,
  updatePlatformSettings,
  uploadPlatformQris,
} from "@/lib/supabase/queries/admin";

export default function AdminSettingsPage() {
  const adminReady = useAdminReady();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [baseDistance, setBaseDistance] = useState("2");
  const [baseFee, setBaseFee] = useState("5000");
  const [perKmFee, setPerKmFee] = useState("2500");
  const [driverRadius, setDriverRadius] = useState("5");
  const [commissionPct, setCommissionPct] = useState("10");
  const [appFeePct, setAppFeePct] = useState("10");
  const [minDeposit, setMinDeposit] = useState("20000");
  const [enableCod, setEnableCod] = useState(true);
  const [enableQris, setEnableQris] = useState(true);
  const [qrisImageUrl, setQrisImageUrl] = useState("");
  const [qrisOwnerName, setQrisOwnerName] = useState("");
  const [uploadingQris, setUploadingQris] = useState(false);
  const [foodEnabled, setFoodEnabled] = useState(true);
  const [rideEnabled, setRideEnabled] = useState(false);
  const [requireOnlineDriver, setRequireOnlineDriver] = useState(true);
  const [offerTimeoutSec, setOfferTimeoutSec] = useState("20");
  const [maxConsecutiveRejects, setMaxConsecutiveRejects] = useState("3");
  const [rejectCooldownMin, setRejectCooldownMin] = useState("15");
  const [completeRadiusM, setCompleteRadiusM] = useState("20");

  useEffect(() => {
    if (!adminReady) return;
    let active = true;
    setLoading(true);
    getPlatformSettings()
      .then((data) => {
        if (!active) return;
        setBaseDistance(String(data.base_distance_km));
        setBaseFee(String(data.base_delivery_fee));
        setPerKmFee(String(data.per_km_fee));
        setDriverRadius(String(data.max_driver_radius_km));
        setCommissionPct(String(data.commission_percent));
        setAppFeePct(String(data.app_fee_percent ?? 10));
        setMinDeposit(String(data.driver_min_deposit));
        setEnableCod(data.enable_cod);
        setEnableQris(data.enable_qris);
        setQrisImageUrl(data.qris_image_url ?? "");
        setQrisOwnerName(data.qris_owner_name ?? "");
        setFoodEnabled(data.service_food_active);
        setRideEnabled(data.service_ride_active);
        setRequireOnlineDriver(data.require_online_driver ?? true);
        setOfferTimeoutSec(String(data.offer_timeout_seconds ?? 20));
        setMaxConsecutiveRejects(String(data.max_consecutive_rejects ?? 3));
        setRejectCooldownMin(String(data.reject_cooldown_minutes ?? 15));
        setCompleteRadiusM(String(data.driver_complete_radius_meters ?? 20));
      })
      .catch((err) => {
        if (!active) return;
        setFeedback({
          type: "error",
          text: err instanceof Error ? err.message : "Gagal memuat pengaturan.",
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [adminReady]);

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setFeedback(null);

    const parsedBaseDistance = Number(baseDistance);
    const parsedBaseFee = Number(baseFee);
    const parsedPerKmFee = Number(perKmFee);
    const parsedDriverRadius = Number(driverRadius);
    const parsedCommissionPct = Number(commissionPct);
    const parsedAppFeePct = Number(appFeePct);
    const parsedMinDeposit = Number(minDeposit);
    const parsedOfferTimeout = Number(offerTimeoutSec);
    const parsedMaxRejects = Number(maxConsecutiveRejects);
    const parsedCooldownMin = Number(rejectCooldownMin);
    const parsedCompleteRadiusM = Number(completeRadiusM);

    if (
      !baseDistance.trim() ||
      !baseFee.trim() ||
      !perKmFee.trim() ||
      !driverRadius.trim() ||
      !commissionPct.trim() ||
      !appFeePct.trim() ||
      !minDeposit.trim() ||
      !offerTimeoutSec.trim() ||
      !maxConsecutiveRejects.trim() ||
      !rejectCooldownMin.trim() ||
      !completeRadiusM.trim() ||
      !Number.isFinite(parsedBaseDistance) ||
      !Number.isFinite(parsedBaseFee) ||
      !Number.isFinite(parsedPerKmFee) ||
      !Number.isFinite(parsedDriverRadius) ||
      !Number.isFinite(parsedCommissionPct) ||
      !Number.isFinite(parsedAppFeePct) ||
      !Number.isFinite(parsedMinDeposit) ||
      !Number.isFinite(parsedOfferTimeout) ||
      !Number.isFinite(parsedMaxRejects) ||
      !Number.isFinite(parsedCooldownMin) ||
      !Number.isFinite(parsedCompleteRadiusM)
    ) {
      setFeedback({
        type: "error",
        text: "Seluruh kolom tarif, komisi, dan aturan antrean driver wajib diisi angka yang valid.",
      });
      return;
    }

    if (parsedCompleteRadiusM < 0 || parsedCompleteRadiusM > 5000) {
      setFeedback({
        type: "error",
        text: "Radius selesai pengantaran harus berada di antara 0 sampai 5000 meter (0 = tanpa batas).",
      });
      return;
    }

    if (parsedOfferTimeout < 10 || parsedOfferTimeout > 120) {
      setFeedback({
        type: "error",
        text: "Timer tawaran order harus berada di antara 10 sampai 120 detik.",
      });
      return;
    }

    if (parsedMaxRejects < 1 || parsedMaxRejects > 10) {
      setFeedback({
        type: "error",
        text: "Batas tolak berturut-turut harus berada di antara 1 sampai 10 kali.",
      });
      return;
    }

    if (parsedCooldownMin < 1 || parsedCooldownMin > 180) {
      setFeedback({
        type: "error",
        text: "Durasi cooldown driver harus berada di antara 1 sampai 180 menit.",
      });
      return;
    }

    if (
      parsedBaseDistance < 0 ||
      parsedBaseFee < 0 ||
      parsedPerKmFee < 0 ||
      parsedMinDeposit < 0
    ) {
      setFeedback({
        type: "error",
        text: "Jarak dasar, tarif ongkir, dan deposit minimal tidak boleh bernilai negatif.",
      });
      return;
    }

    if (parsedDriverRadius <= 0) {
      setFeedback({
        type: "error",
        text: "Radius pencarian driver harus lebih dari 0 km.",
      });
      return;
    }

    if (parsedCommissionPct < 0 || parsedCommissionPct > 100) {
      setFeedback({
        type: "error",
        text: "Komisi platform harus berada di antara 0% sampai 100%.",
      });
      return;
    }

    if (parsedAppFeePct < 0 || parsedAppFeePct > 100) {
      setFeedback({
        type: "error",
        text: "Biaya layanan harus berada di antara 0% sampai 100%.",
      });
      return;
    }

    if (!enableCod && !enableQris) {
      setFeedback({
        type: "error",
        text: "Minimal satu metode pembayaran (COD atau QRIS) harus aktif.",
      });
      return;
    }

    setSaving(true);
    try {
      await updatePlatformSettings({
        base_distance_km: parsedBaseDistance,
        base_delivery_fee: parsedBaseFee,
        per_km_fee: parsedPerKmFee,
        max_driver_radius_km: parsedDriverRadius,
        commission_percent: parsedCommissionPct,
        app_fee_percent: parsedAppFeePct,
        driver_min_deposit: parsedMinDeposit,
        enable_cod: enableCod,
        enable_qris: enableQris,
        qris_image_url: qrisImageUrl || null,
        qris_owner_name: qrisOwnerName.trim() || null,
        service_food_active: foodEnabled,
        service_ride_active: rideEnabled,
        require_online_driver: requireOnlineDriver,
        offer_timeout_seconds: Math.round(parsedOfferTimeout),
        max_consecutive_rejects: Math.round(parsedMaxRejects),
        reject_cooldown_minutes: Math.round(parsedCooldownMin),
        driver_complete_radius_meters: Math.round(parsedCompleteRadiusM),
      });
      setFeedback({
        type: "success",
        text: "Pengaturan tarif & layanan berhasil disimpan ke Supabase.",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          err instanceof Error ? err.message : "Gagal menyimpan pengaturan.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleQrisUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploadingQris(true);
    setFeedback(null);
    try {
      const url = await uploadPlatformQris(file);
      setQrisImageUrl(url);
      setFeedback({
        type: "success",
        text: "Gambar QRIS terunggah. Klik Simpan untuk menerapkan.",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          err instanceof Error ? err.message : "Gagal mengunggah gambar QRIS.",
      });
    } finally {
      setUploadingQris(false);
    }
  };

  return (
    <AdminLayout
      title="Pengaturan Tarif & Layanan"
      subtitle="Konfigurasi rumus ongkos kirim lokal, komisi platform, metode bayar, dan ketersediaan layanan"
    >
      {feedback ? (
        <div
          className={`rounded-xl px-4 py-3 text-sm flex items-center gap-2 ${
            feedback.type === "success"
              ? "bg-emerald-50 border border-emerald-200 text-emerald-800"
              : "bg-rose-50 border border-rose-200 text-rose-800"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-12 flex items-center justify-center gap-2 text-slate-500 text-sm">
          <Loader2 className="w-5 h-5 animate-spin text-orange-500" />
          <span>Memuat pengaturan...</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleSave}
            className="rounded-2xl bg-white border border-slate-200 p-6 flex flex-col gap-5"
          >
            <h2 className="text-base font-bold text-slate-900">
              Rumus Ongkos Kirim &amp; Komisi
            </h2>

            <div className="grid grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  Jarak Dasar (km)
                </span>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  required
                  value={baseDistance}
                  onChange={(e) => setBaseDistance(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  Tarif Minimal (Rp)
                </span>
                <input
                  type="number"
                  min="0"
                  required
                  value={baseFee}
                  onChange={(e) => setBaseFee(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  Tarif Tambahan / km (Rp)
                </span>
                <input
                  type="number"
                  min="0"
                  required
                  value={perKmFee}
                  onChange={(e) => setPerKmFee(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  Radius Pencarian Driver (km)
                </span>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  required
                  value={driverRadius}
                  onChange={(e) => setDriverRadius(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  Komisi Platform (%)
                </span>
                <input
                  type="number"
                  min="0"
                  max="100"
                  required
                  value={commissionPct}
                  onChange={(e) => setCommissionPct(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
                <span className="text-[11px] text-slate-500">
                  Dipotong dari ongkir driver.
                </span>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  Biaya Layanan (% Ongkir)
                </span>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  required
                  value={appFeePct}
                  onChange={(e) => setAppFeePct(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
                <span className="text-[11px] text-slate-500">
                  Dibayar pelanggan (% dari ongkos kirim).
                </span>
              </label>
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Deposit Minimal Driver (Rp)
              </span>
              <input
                type="number"
                min="0"
                required
                value={minDeposit}
                onChange={(e) => setMinDeposit(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
              <span className="text-[11px] text-slate-500">
                Driver tidak bisa klaim order bila saldo deposit di bawah nilai ini.
              </span>
            </label>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 text-white py-2.5 text-sm font-semibold hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>{saving ? "Menyimpan..." : "Simpan Pengaturan"}</span>
            </button>
          </form>

          <section className="rounded-2xl bg-white border border-slate-200 p-6 flex flex-col gap-4 h-fit">
            <h2 className="text-base font-bold text-slate-900">
              Status Layanan &amp; Pembayaran
            </h2>

            <div className="rounded-xl border border-slate-200 p-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-orange-50 text-orange-500 flex items-center justify-center">
                  <Utensils className="w-5 h-5" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Pesan Antar Makanan (Food)
                  </p>
                  <p className="text-xs text-slate-500">
                    Layanan utama MVP Fase 1
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFoodEnabled((v) => !v)}
                className={`rounded-full px-3.5 py-1 text-xs font-semibold cursor-pointer ${
                  foodEnabled
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {foodEnabled ? "Aktif" : "Nonaktif"}
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center">
                  <Bike className="w-5 h-5" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Ojek / Antar-Jemput (Ride)
                  </p>
                  <p className="text-xs text-slate-500">
                    Ekspansi layanan Fase 2
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRideEnabled((v) => !v)}
                className={`rounded-full px-3.5 py-1 text-xs font-semibold cursor-pointer ${
                  rideEnabled
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-amber-50 text-amber-700"
                }`}
              >
                {rideEnabled ? "Aktif" : "Coming Soon"}
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                  <Bike className="w-5 h-5" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Wajib Ada Kurir Online
                  </p>
                  <p className="text-xs text-slate-500">
                    Cegah pesanan baru masuk jika belum ada kurir aktif &amp; online
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRequireOnlineDriver((v) => !v)}
                className={`rounded-full px-3.5 py-1 text-xs font-semibold cursor-pointer shrink-0 ${
                  requireOnlineDriver
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {requireOnlineDriver ? "Aktif" : "Nonaktif"}
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <Banknote className="w-5 h-5" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Tunai di Tempat (COD)
                  </p>
                  <p className="text-xs text-slate-500">Pembayaran ke driver</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEnableCod((v) => !v)}
                className={`rounded-full px-3.5 py-1 text-xs font-semibold cursor-pointer ${
                  enableCod
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {enableCod ? "Aktif" : "Nonaktif"}
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
                  <QrCode className="w-5 h-5" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    QRIS Statis
                  </p>
                  <p className="text-xs text-slate-500">Scan QR saat antar</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEnableQris((v) => !v)}
                className={`rounded-full px-3.5 py-1 text-xs font-semibold cursor-pointer ${
                  enableQris
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {enableQris ? "Aktif" : "Nonaktif"}
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 flex flex-col gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Gambar QRIS Statis
                </p>
                <p className="text-xs text-slate-500">
                  Ditampilkan ke pelanggan saat memilih QRIS. Unggah screenshot
                  QRIS milik platform (otomatis dikompres maks 500 KB).
                </p>
              </div>

              {qrisImageUrl ? (
                <img
                  src={qrisImageUrl}
                  alt="QRIS platform"
                  className="w-40 h-40 object-contain rounded-lg border border-slate-200 bg-white"
                />
              ) : (
                <div className="w-40 h-40 rounded-lg border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center">
                  <QrCode className="w-10 h-10 text-slate-400" />
                </div>
              )}

              <div className="flex items-center gap-2">
                <label
                  className={`inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold cursor-pointer ${
                    uploadingQris
                      ? "bg-slate-100 text-slate-400"
                      : "bg-slate-900 text-white hover:bg-slate-800"
                  }`}
                >
                  {uploadingQris ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                  <span>
                    {uploadingQris
                      ? "Mengunggah..."
                      : qrisImageUrl
                      ? "Ganti Gambar"
                      : "Unggah Gambar"}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingQris}
                    onChange={handleQrisUpload}
                  />
                </label>

                {qrisImageUrl ? (
                  <button
                    type="button"
                    onClick={() => setQrisImageUrl("")}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    Hapus
                  </button>
                ) : null}
              </div>

              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  Nama Pemilik QRIS
                </span>
                <input
                  type="text"
                  value={qrisOwnerName}
                  onChange={(e) => setQrisOwnerName(e.target.value)}
                  placeholder="Contoh: Kita Pesan (Warung Bu Sri)"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 flex flex-col gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Antrean Order &amp; Sanksi Penolakan Driver
                </p>
                <p className="text-xs text-slate-500">
                  Order ditawarkan 1 per 1 secara bergiliran. Jika driver
                  menolak berturut-turut atau menolak saat menjadi satu-satunya
                  driver aktif, status otomatis diubah ke Offline (cooldown).
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-slate-700">
                    Timer Tawaran (detik)
                  </span>
                  <input
                    type="number"
                    min={10}
                    max={120}
                    value={offerTimeoutSec}
                    onChange={(e) => setOfferTimeoutSec(e.target.value)}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-slate-700">
                    Batas Tolak Beruntun
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={maxConsecutiveRejects}
                    onChange={(e) => setMaxConsecutiveRejects(e.target.value)}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-slate-700">
                    Cooldown Offline (mnt)
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={rejectCooldownMin}
                    onChange={(e) => setRejectCooldownMin(e.target.value)}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1 pt-2 border-t border-slate-100">
                <span className="text-xs font-semibold text-slate-700">
                  Radius Selesai Pengantaran dari Lokasi Pembeli (meter)
                </span>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={completeRadiusM}
                  onChange={(e) => setCompleteRadiusM(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
                <span className="text-[11px] text-slate-500">
                  Default 20 meter. Driver hanya bisa menekan Selesaikan
                  Pengantaran saat berada dalam radius ini dari titik pembeli
                  (isi 0 untuk menonaktifkan batas jarak).
                </span>
              </label>
            </div>

            <button
              type="button"
              onClick={() => handleSave()}
              disabled={saving}
              className="w-full rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Simpan Status Layanan
            </button>
          </section>
        </div>
      )}
    </AdminLayout>
  );
}

"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Camera,
  Check,
  User,
  Bike,
  FileCheck,
  Loader2,
  LogIn,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { DriverStateGate } from "@/components/driver/DriverStateGate";
import { useDriverContext } from "@/lib/store/use-driver-context";
import {
  registerOrResubmitDriver,
  getMyDriverProfile,
  uploadDriverDocument,
} from "@/lib/supabase/queries/driver";
import type { VehicleType } from "@/types/database";
import { canSubmitDriverApplication } from "@/lib/utils/driver-application";

const STEPS = [
  { id: 1, label: "Data Diri", icon: User },
  { id: 2, label: "Kendaraan", icon: Bike },
  { id: 3, label: "Dokumen", icon: FileCheck },
];

type DocKey = "ktp" | "sim" | "stnk" | "selfie_ktp";

const DOC_FIELDS: { key: DocKey; label: string }[] = [
  { key: "ktp", label: "Foto e-KTP" },
  { key: "sim", label: "Foto SIM C Aktif" },
  { key: "stnk", label: "Foto STNK Motor" },
  { key: "selfie_ktp", label: "Selfie Pegang KTP" },
];

export default function DriverRegisterWizardPage() {
  const router = useRouter();
  const { user, profile, driver, loading: ctxLoading, error: ctxError, reloadDriver } = useDriverContext();

  const [step, setStep] = useState(1);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [addressDomicile, setAddressDomicile] = useState("");
  const [vehicleType, setVehicleType] = useState<VehicleType>("motor");
  const [vehicleBrand, setVehicleBrand] = useState("");
  const [vehicleYear, setVehicleYear] = useState("2022");
  const [plateNumber, setPlateNumber] = useState("");

  const [docFiles, setDocFiles] = useState<Partial<Record<DocKey, File>>>({});
  const [docPreviews, setDocPreviews] = useState<Partial<Record<DocKey, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setFullName((prev) => prev || profile.full_name || "");
      setPhone((prev) => prev || profile.phone || "");
    }
    if (driver) {
      setAddressDomicile((prev) => prev || driver.address_domicile || "");
      setVehicleType(driver.vehicle_type);
      setVehicleBrand((prev) => prev || driver.vehicle_brand || "");
      if (driver.vehicle_year) setVehicleYear(String(driver.vehicle_year));
      setPlateNumber((prev) => prev || driver.plate_number || "");
    }
  }, [profile, driver]);

  useEffect(() => {
    return () => {
      Object.values(docPreviews).forEach((url) => {
        if (url) URL.revokeObjectURL(url);
      });
    };
  }, [docPreviews]);

  const handleFileChange = (key: DocKey, file?: File) => {
    if (!file) return;
    setDocPreviews((prev) => {
      if (prev[key]) URL.revokeObjectURL(prev[key]);
      return { ...prev, [key]: URL.createObjectURL(file) };
    });
    setDocFiles((prev) => ({ ...prev, [key]: file }));
  };

  const handleSubmit = async () => {
    if (!user) return;
    setErrorMsg(null);

    if (!fullName.trim() || !phone.trim() || !addressDomicile.trim()) {
      setErrorMsg("Lengkapi Data Diri terlebih dahulu pada Langkah 1.");
      setStep(1);
      return;
    }

    if (!vehicleBrand.trim() || !plateNumber.trim()) {
      setErrorMsg("Lengkapi Data Kendaraan terlebih dahulu pada Langkah 2.");
      setStep(2);
      return;
    }

    const hasExistingDocs = Boolean(
      driver?.ktp_url &&
        driver?.sim_url &&
        driver?.stnk_url &&
        driver?.selfie_ktp_url
    );
    const allNewDocsSelected = DOC_FIELDS.every((d) => Boolean(docFiles[d.key]));

    if (!hasExistingDocs && !allNewDocsSelected) {
      setErrorMsg("Harap unggah ke-4 foto dokumen yang diminta.");
      return;
    }

    setSubmitting(true);
    try {
      // Periksa ulang sebelum upload: admin dapat mengaktifkan akun saat form terbuka.
      if (!canSubmitDriverApplication(await getMyDriverProfile(user.id))) {
        throw new Error("Driver aktif atau ditangguhkan tidak dapat mendaftar ulang. Hubungi admin.");
      }
      const [ktpUrl, simUrl, stnkUrl, selfieUrl] = await Promise.all([
        docFiles.ktp
          ? uploadDriverDocument(user.id, "ktp", docFiles.ktp)
          : Promise.resolve(driver?.ktp_url ?? null),
        docFiles.sim
          ? uploadDriverDocument(user.id, "sim", docFiles.sim)
          : Promise.resolve(driver?.sim_url ?? null),
        docFiles.stnk
          ? uploadDriverDocument(user.id, "stnk", docFiles.stnk)
          : Promise.resolve(driver?.stnk_url ?? null),
        docFiles.selfie_ktp
          ? uploadDriverDocument(user.id, "selfie_ktp", docFiles.selfie_ktp)
          : Promise.resolve(driver?.selfie_ktp_url ?? null),
      ]);

      await registerOrResubmitDriver({
        user_id: user.id,
        full_name: fullName,
        phone,
        address_domicile: addressDomicile,
        vehicle_type: vehicleType,
        vehicle_brand: vehicleBrand,
        vehicle_year: vehicleYear ? Number(vehicleYear) : null,
        plate_number: plateNumber,
        ktp_url: ktpUrl,
        sim_url: simUrl,
        stnk_url: stnkUrl,
        selfie_ktp_url: selfieUrl,
      });

      router.push("/driver/status");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengirim pendaftaran driver."
      );
      setSubmitting(false);
    }
  };

  if (ctxLoading) {
    return (
      <MobileShell className="items-center justify-center px-page-margin">
        <Loader2 className="w-8 h-8 animate-spin text-brand-gold" />
      </MobileShell>
    );
  }

  if (ctxError) {
    return <DriverStateGate loading={false} isAuthenticated={Boolean(user)} driver={driver}
      requireActive={false} error={ctxError} onRetry={() => reloadDriver()} showNav={false} />;
  }

  if (!user) {
    return (
      <MobileShell className="items-center justify-center px-page-margin">
        <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-xl flex flex-col items-center gap-gutter-md text-center w-full">
          <span className="w-12 h-12 rounded-full bg-brand-gold text-on-brand-gold flex items-center justify-center">
            <LogIn className="w-6 h-6" />
          </span>
          <h1 className="font-headline text-headline-md text-light-on-surface">
            Masuk Terlebih Dahulu
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Anda harus masuk akun sebelum mendaftar sebagai Mitra Driver.
          </p>
          <Link
            href="/login"
            className="rounded-full bg-brand-gold text-on-brand-gold px-gutter-xl py-2.5 font-label text-label-md"
          >
            Masuk Sekarang
          </Link>
        </div>
      </MobileShell>
    );
  }

  if (!canSubmitDriverApplication(driver)) {
    return (
      <MobileShell className="items-center justify-center px-page-margin">
        <div className="rounded-xl border border-light-outline-variant bg-light-surface-container-low p-gutter-xl text-center flex flex-col gap-gutter-md">
          <h1 className="font-headline text-headline-md">Pendaftaran Ulang Tidak Tersedia</h1>
          <p className="font-body text-body-sm">Akun Anda sudah aktif atau sedang ditangguhkan. Hubungi admin untuk perubahan data kendaraan atau dokumen.</p>
          <Link href="/driver/status" className="rounded-full bg-brand-gold px-gutter-lg py-gutter-md font-label text-label-md">Lihat Status Driver</Link>
        </div>
      </MobileShell>
    );
  }

  return (
    <MobileShell className="pb-12">
      <header className="px-page-margin py-gutter-lg border-b border-light-outline-variant bg-light-surface sticky top-0 z-10 flex flex-col gap-gutter-md">
        <div className="flex items-center gap-gutter-md">
          <Link
            href="/driver"
            aria-label="Kembali"
            className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-on-surface"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <h1 className="font-headline text-headline-md text-light-on-surface">
              Pendaftaran Mitra Driver
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Langkah {step} dari 3
            </p>
          </div>
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-3 gap-gutter-sm">
          {STEPS.map((s) => {
            const Icon = s.icon;
            const active = step === s.id;
            const done = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                className={`rounded-xl py-2 px-2 flex items-center justify-center gap-1.5 font-label text-label-sm cursor-pointer ${
                  active
                    ? "bg-brand-gold text-on-brand-gold"
                    : done
                    ? "bg-success/15 text-success"
                    : "bg-light-surface-container-low text-light-on-surface-variant"
                }`}
              >
                {done ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Icon className="w-3.5 h-3.5" />
                )}
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-lg">
        {errorMsg ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">
            {errorMsg}
          </div>
        ) : null}

        {step === 1 ? (
          <div className="flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-light-on-surface">
              1. Informasi Data Diri
            </h2>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">
                Nama Lengkap (sesuai KTP)
              </span>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Contoh: Budi Santoso"
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-gutter-md font-body text-body-md focus:border-ink focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">
                Nomor WhatsApp Aktif
              </span>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="081234567890"
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-gutter-md font-body text-body-md focus:border-ink focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Alamat Domisili</span>
              <textarea
                rows={3}
                required
                value={addressDomicile}
                onChange={(e) => setAddressDomicile(e.target.value)}
                placeholder="Alamat tempat tinggal saat ini..."
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md font-body text-body-md focus:border-ink focus:outline-none"
              />
            </label>
            <button
              type="button"
              onClick={() => setStep(2)}
              className="w-full rounded-full bg-brand-gold text-on-brand-gold py-gutter-md font-label text-label-lg cursor-pointer"
            >
              Lanjut ke Data Kendaraan
            </button>
          </div>
        ) : step === 2 ? (
          <div className="flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-light-on-surface">
              2. Data Kendaraan
            </h2>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Jenis Kendaraan</span>
              <select
                value={vehicleType}
                onChange={(e) => setVehicleType(e.target.value as VehicleType)}
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-gutter-md font-body text-body-md focus:border-ink focus:outline-none"
              >
                <option value="motor">Sepeda Motor</option>
                <option value="mobil">Mobil</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Merek &amp; Tipe</span>
              <input
                type="text"
                required
                value={vehicleBrand}
                onChange={(e) => setVehicleBrand(e.target.value)}
                placeholder="Contoh: Honda Vario 125"
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-gutter-md font-body text-body-md focus:border-ink focus:outline-none"
              />
            </label>
            <div className="grid grid-cols-2 gap-gutter-sm">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Tahun</span>
                <input
                  type="number"
                  value={vehicleYear}
                  onChange={(e) => setVehicleYear(e.target.value)}
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-gutter-md font-body text-body-md tabular-nums focus:border-ink focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Plat Nomor</span>
                <input
                  type="text"
                  required
                  value={plateNumber}
                  onChange={(e) => setPlateNumber(e.target.value)}
                  placeholder="B 4821 KMG"
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-gutter-md font-mono text-mono-sm uppercase focus:border-ink focus:outline-none"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-gutter-sm pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="rounded-full bg-light-surface-container-low border border-light-outline-variant py-gutter-md font-label text-label-md cursor-pointer"
              >
                Kembali
              </button>
              <button
                type="button"
                onClick={() => setStep(3)}
                className="rounded-full bg-brand-gold text-on-brand-gold py-gutter-md font-label text-label-lg cursor-pointer"
              >
                Lanjut Upload Foto
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-light-on-surface">
              3. Unggah 4 Foto Dokumen
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Pastikan foto jelas, tidak buram, dan seluruh teks terbaca. Foto
              otomatis dikompres maks. 500 KB.
            </p>
            <div className="grid grid-cols-2 gap-gutter-md">
              {DOC_FIELDS.map((doc) => {
                const preview = docPreviews[doc.key];
                const existingUrl =
                  doc.key === "ktp"
                    ? driver?.ktp_url
                    : doc.key === "sim"
                    ? driver?.sim_url
                    : doc.key === "stnk"
                    ? driver?.stnk_url
                    : driver?.selfie_ktp_url;
                const hasDoc = Boolean(preview || existingUrl);

                return (
                  <label
                    key={doc.key}
                    className={`rounded-xl border-2 border-dashed p-gutter-md flex flex-col items-center justify-center gap-2 text-center cursor-pointer overflow-hidden ${
                      hasDoc
                        ? "border-success bg-success/5"
                        : "border-light-outline-variant bg-light-surface-container-low hover:border-ink"
                    }`}
                  >
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) =>
                        handleFileChange(doc.key, e.target.files?.[0])
                      }
                      className="sr-only"
                    />
                    {preview ? (
                      <img
                        src={preview}
                        alt={doc.label}
                        className="w-full h-24 object-cover rounded-lg"
                      />
                    ) : (
                      <span
                        className={`w-10 h-10 rounded-full flex items-center justify-center ${
                          hasDoc
                            ? "bg-success text-on-success"
                            : "bg-brand-gold text-on-brand-gold"
                        }`}
                      >
                        {hasDoc ? (
                          <Check className="w-5 h-5" />
                        ) : (
                          <Camera className="w-5 h-5" />
                        )}
                      </span>
                    )}
                    <span className="font-label text-label-sm text-light-on-surface">
                      {doc.label}
                    </span>
                    <span className="font-body text-[11px] text-light-on-surface-variant">
                      {preview
                        ? "Siap diunggah"
                        : existingUrl
                        ? "Sudah ada (ketuk untuk ganti)"
                        : "Pilih foto"}
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-gutter-sm pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setStep(2)}
                className="rounded-full bg-light-surface-container-low border border-light-outline-variant py-gutter-md font-label text-label-md cursor-pointer disabled:opacity-50"
              >
                Kembali
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmit}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-brand-gold text-on-brand-gold py-gutter-md font-label text-label-lg cursor-pointer disabled:opacity-60"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : null}
                {submitting ? "Mengirim..." : "Kirim Pendaftaran"}
              </button>
            </div>
          </div>
        )}
      </main>
    </MobileShell>
  );
}

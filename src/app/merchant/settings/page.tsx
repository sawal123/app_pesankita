"use client";

import Image from "next/image";
import React, { useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Save,
  Store,
  Image as ImageIcon,
  LogOut,
  ShoppingBag,
  Bike,
  Shield,
  ChevronRight,
  MapPin,
  Printer,
  KeyRound,
  Bluetooth,
  Eye,
  EyeOff,
  FileText,
} from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { BottomNav } from "@/components/ui/BottomNav";
import { MerchantStateGate } from "@/components/merchant/MerchantStateGate";
import { useAuth } from "@/lib/store/auth-context";
import { validCoordinates } from "@/lib/utils/location";
import { merchantError } from "@/lib/utils/merchant";
import { useMerchantContext } from "@/lib/store/use-merchant-context";
import { supabase } from "@/lib/supabase/client";
import {
  updateMyBranchProfile,
  updateMyMerchantProfile,
  uploadMerchantAsset,
} from "@/lib/supabase/queries/merchant";
import {
  DEFAULT_PRINTER_SETTINGS,
  isNativePrinterAvailable,
  listNativeBluetoothPrinters,
  loadMerchantPrinterSettings,
  openNativeBluetoothSettings,
  printSampleReceipt,
  saveMerchantPrinterSettings,
  scanBluetoothPrinter,
  type BluetoothPrinterDevice,
  type MerchantPrinterSettings,
  type PrinterConnectionType,
  type PrinterPaperSize,
} from "@/lib/utils/printer";

const MapPicker = dynamic(() => import("@/components/maps/MapPicker").then((m) => m.MapPicker), { ssr: false });

type SettingsSection = "menu" | "profile" | "address" | "printer" | "password";

const SECTION_META: Record<
  Exclude<SettingsSection, "menu">,
  { title: string; subtitle: string }
> = {
  profile: {
    title: "Profil & Banner Warung",
    subtitle: "Logo, banner, nama & deskripsi warung",
  },
  address: {
    title: "Alamat & Jam Operasional",
    subtitle: "Alamat cabang, WhatsApp & jadwal buka-tutup",
  },
  printer: {
    title: "Pengaturan Printer & Struk",
    subtitle: "Pilih printer thermal & ukuran kertas struk",
  },
  password: {
    title: "Ganti Kata Sandi",
    subtitle: "Perbarui kata sandi akun pemilik warung",
  },
};

export default function MerchantSettingsPage() {
  const { profile, signOut } = useAuth();
  const {
    user,
    loading: ctxLoading,
    error: ctxError,
    allBranches,
    activeMerchant,
    activeBranch,
    selectBranch,
    reloadMerchants,
  } = useMerchantContext();

  const [activeSection, setActiveSection] = useState<SettingsSection>("menu");
  const [saving, setSaving] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Merchant profile fields
  const [name, setName] = useState(activeMerchant?.name ?? "");
  const [description, setDescription] = useState(activeMerchant?.description ?? "");
  const [logoUrl, setLogoUrl] = useState(activeMerchant?.logo_url ?? "");
  const [bannerUrl, setBannerUrl] = useState(activeMerchant?.banner_url ?? "");

  // Active branch fields
  const [branchName, setBranchName] = useState(activeBranch?.branch_name ?? "");
  const [phoneWa, setPhoneWa] = useState(activeBranch?.phone_wa ?? "");
  const [addressEditVersion,setAddressEditVersion]=useState(0);
  const [addressText, setAddressText] = useState(activeBranch?.address_text ?? "");
  const [district, setDistrict] = useState(activeBranch?.district ?? "");
  const [openTime, setOpenTime] = useState(activeBranch?.open_time ?? "08:00");
  const [closeTime, setCloseTime] = useState(activeBranch?.close_time ?? "22:00");
  const [isOpen, setIsOpen] = useState(activeBranch?.is_open ?? false);

  const [pinConfirmed,setPinConfirmed]=useState(true);
  const [lat, setLat] = useState(Number(activeBranch?.lat ?? -6.2));
  const [lng, setLng] = useState(Number(activeBranch?.lng ?? 106.8));

  // Printer fields
  const [printerSettings, setPrinterSettings] =
    useState<MerchantPrinterSettings>(() => activeBranch ? loadMerchantPrinterSettings(activeBranch.id) : DEFAULT_PRINTER_SETTINGS);
  const [scanningBt, setScanningBt] = useState(false);
  const [pairedDevices, setPairedDevices] = useState<BluetoothPrinterDevice[]>(
    []
  );
  const [showPairedList, setShowPairedList] = useState(false);
  const [testingPrint, setTestingPrint] = useState(false);
  const [printerSaved, setPrinterSaved] = useState(false);

  // Password fields
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  if (ctxLoading || ctxError || !user || !activeBranch || !activeMerchant) {
    return (
      <MerchantStateGate
        loading={ctxLoading}
        isAuthenticated={Boolean(user)}
        hasBranch={Boolean(activeBranch)}
        error={ctxError}
        onRetry={reloadMerchants}
      />
    );
  }

  const openSection = (section: SettingsSection) => {
    setFeedback(null);
    setActiveSection(section);
  };

  const handleUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: "banner" | "logo"
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFeedback(null);
    if (kind === "banner") setUploadingBanner(true);
    else setUploadingLogo(true);

    try {
      const publicUrl = await uploadMerchantAsset(file, activeMerchant.id, kind);
      if (kind === "banner") {
        setBannerUrl(publicUrl);
        await updateMyMerchantProfile(activeMerchant.id, {
          banner_url: publicUrl,
        });
      } else {
        setLogoUrl(publicUrl);
        await updateMyMerchantProfile(activeMerchant.id, {
          logo_url: publicUrl,
        });
      }
      await reloadMerchants();
      setFeedback({
        type: "success",
        text: `${
          kind === "banner" ? "Banner warung" : "Logo warung"
        } berhasil dikompres & diperbarui.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: merchantError(err, "Gagal mengunggah gambar."),
      });
    } finally {
      if (kind === "banner") setUploadingBanner(false);
      else setUploadingLogo(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      if (!name.trim()) throw new Error("Nama warung wajib diisi.");
      await updateMyMerchantProfile(activeMerchant.id, {
        name: name.trim(),
        description: description.trim() || null,
      });
      await reloadMerchants();
      setFeedback({
        type: "success",
        text: "Profil & deskripsi warung berhasil disimpan.",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          merchantError(err, "Gagal menyimpan profil warung."),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      if(!pinConfirmed || !validCoordinates(lat,lng))throw new Error("Konfirmasikan titik pengambilan yang sesuai alamat.");
      if (!branchName.trim() || !addressText.trim()) throw new Error("Nama dan alamat cabang wajib diisi.");
      if (!/^\+?[0-9]{8,15}$/.test(phoneWa.trim())) throw new Error("Isi nomor WhatsApp yang valid, misalnya 628123456789.");
      await updateMyBranchProfile(activeBranch.id, {
        lat, lng,
        branch_name: branchName.trim(),
        phone_wa: phoneWa.trim(),
        address_text: addressText.trim(),
        district: district.trim() || null,
        open_time: openTime,
        close_time: closeTime,
        is_open: isOpen,
      });
      await reloadMerchants();
      setFeedback({
        type: "success",
        text: "Alamat & jam operasional cabang berhasil disimpan.",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          merchantError(err, "Gagal menyimpan pengaturan cabang."),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleScanBluetooth = async () => {
    setScanningBt(true);
    setFeedback(null);
    try {
      if (isNativePrinterAvailable()) {
        const devices = await listNativeBluetoothPrinters();
        setPairedDevices(devices);
        setShowPairedList(true);
        if (devices.length === 0) {
          setFeedback({
            type: "error",
            text: "Belum ada printer Bluetooth yang dipasangkan (paired) di HP ini. Pasangkan printer lewat Pengaturan Bluetooth HP terlebih dahulu.",
          });
        }
        return;
      }

      const device = await scanBluetoothPrinter();
      if (device) {
        const next: MerchantPrinterSettings = {
          ...printerSettings,
          connectionType: "bluetooth",
          printerName: device.name,
          printerDeviceId: device.id,
        };
        setPrinterSettings(next);
        saveMerchantPrinterSettings(activeBranch.id, next);
        setFeedback({
          type: "success",
          text: `Printer "${device.name}" berhasil dipilih.`,
        });
      }
    } catch (err) {
      // Abaikan jika user membatalkan dialog pilihan perangkat
      const msg =
        merchantError(err, "Gagal memindai printer.");
      if (!msg.toLowerCase().includes("cancel")) {
        setFeedback({ type: "error", text: msg });
      }
    } finally {
      setScanningBt(false);
    }
  };

  const handleSelectPairedDevice = (dev: BluetoothPrinterDevice) => {
    const next: MerchantPrinterSettings = {
      ...printerSettings,
      connectionType: "bluetooth",
      printerName: dev.name,
      printerDeviceId: dev.address,
    };
    setPrinterSettings(next);
    saveMerchantPrinterSettings(activeBranch.id, next);
    setShowPairedList(false);
    setFeedback({
      type: "success",
      text: `Printer "${dev.name}" (${dev.address}) berhasil dihubungkan.`,
    });
  };

  const handleSavePrinter = (e: React.FormEvent) => {
    e.preventDefault();
    saveMerchantPrinterSettings(activeBranch.id, printerSettings);
    setPrinterSaved(true);
    window.setTimeout(() => setPrinterSaved(false), 2800);
    setFeedback({
      type: "success",
      text: `Pengaturan printer (${printerSettings.paperSize}) berhasil disimpan di perangkat ini.`,
    });
  };

  const handleTestPrint = async () => {
    setFeedback(null);
    setTestingPrint(true);
    try {
      const res = await printSampleReceipt({
        merchantName: activeMerchant.name,
        branchName: activeBranch.branch_name,
        address: activeBranch.address_text,
        settings: printerSettings,
      });
      setFeedback({
        type: res.ok ? "success" : "error",
        text: res.message,
      });
    } finally {
      setTestingPrint(false);
    }
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (newPassword.length < 6) {
      setFeedback({
        type: "error",
        text: "Kata sandi baru minimal 6 karakter.",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({
        type: "error",
        text: "Konfirmasi kata sandi baru tidak cocok.",
      });
      return;
    }

    setSavingPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (error) throw error;
      setNewPassword("");
      setConfirmPassword("");
      setFeedback({
        type: "success",
        text: "Kata sandi berhasil diperbarui.",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          merchantError(err, "Gagal mengganti kata sandi."),
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const printerSummary = `${
    printerSettings.printerName
      ? printerSettings.printerName
      : printerSettings.connectionType === "bluetooth"
      ? "Bluetooth Thermal"
      : printerSettings.connectionType === "usb"
      ? "Printer USB"
      : "Cetak Browser"
  } · Kertas ${printerSettings.paperSize}`;

  const headerTitle =
    activeSection === "menu"
      ? "Pengaturan Warung"
      : SECTION_META[activeSection].title;
  const headerSubtitle =
    activeSection === "menu"
      ? `${activeMerchant.name} • ${activeBranch.branch_name}`
      : SECTION_META[activeSection].subtitle;

  return (
    <MobileShell className="pb-24">
      <header className="px-page-margin py-gutter-lg border-b border-light-outline-variant flex items-center justify-between bg-light-surface sticky top-0 z-10">
        <div className="flex items-center gap-gutter-md min-w-0">
          {activeSection === "menu" ? (
            <Link
              href="/merchant"
              aria-label="Kembali ke beranda warung"
              className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-on-surface shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => openSection("menu")}
              aria-label="Kembali ke daftar pengaturan"
              className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-on-surface shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="font-headline text-headline-md text-light-on-surface truncate">
              {headerTitle}
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant truncate">
              {headerSubtitle}
            </p>
          </div>
        </div>
        {activeSection === "menu" ? (
          <button
            type="button"
            onClick={() => signOut()}
            aria-label="Keluar"
            className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-error shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        ) : null}
      </header>

      <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-lg">
        {feedback ? (
          <div
            className={`rounded-xl p-gutter-md flex items-start gap-gutter-sm text-body-sm ${
              feedback.type === "success"
                ? "bg-success/10 text-success"
                : "bg-light-error-container text-light-on-error-container"
            }`}
          >
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        ) : null}

        {/* ================================================================ */}
        {/* HALAMAN UTAMA: LIST MENU PENGATURAN                              */}
        {/* ================================================================ */}
        {activeSection === "menu" ? (
          <>
            {/* Ringkasan Warung */}
            <section className="rounded-2xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex items-center gap-gutter-md">
              {logoUrl ? (
                <Image width={56} height={56}
                  src={logoUrl}
                  alt={activeMerchant.name}
                  className="w-14 h-14 rounded-2xl object-cover border border-light-outline-variant shrink-0"
                />
              ) : (
                <div className="w-14 h-14 rounded-2xl bg-brand-gold text-on-brand-gold flex items-center justify-center shrink-0">
                  <Store className="w-6 h-6" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h2 className="font-headline text-title-md text-light-on-surface truncate">
                    {activeMerchant.name}
                  </h2>
                  <span
                    className={`rounded-full px-2 py-0.5 font-label text-[10px] shrink-0 ${
                      activeBranch.is_open
                        ? "bg-success/15 text-success"
                        : "bg-light-error-container text-light-on-error-container"
                    }`}
                  >
                    {activeBranch.is_open ? "Buka" : "Tutup"}
                  </span>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                  {activeBranch.branch_name} • {activeBranch.address_text}
                </p>
              </div>
            </section>

            {/* Daftar Pengaturan Warung */}
            <section className="flex flex-col gap-gutter-sm">
              <h2 className="font-label text-label-md text-light-on-surface-variant px-1">
                Pengaturan Warung &amp; Perangkat
              </h2>
              <div className="rounded-2xl bg-light-surface-container-low border border-light-outline-variant divide-y divide-light-outline-variant/70 overflow-hidden">
                <button
                  type="button"
                  onClick={() => openSection("printer")}
                  className="w-full p-gutter-md flex items-center justify-between gap-gutter-md text-left hover:bg-light-surface-container transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-gutter-md min-w-0">
                    <span className="w-10 h-10 rounded-xl bg-brand-gold/20 text-light-on-surface flex items-center justify-center shrink-0">
                      <Printer className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="font-label text-label-lg text-light-on-surface">
                        Pengaturan Printer
                      </p>
                      <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                        {printerSummary}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-light-on-surface-variant shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => openSection("profile")}
                  className="w-full p-gutter-md flex items-center justify-between gap-gutter-md text-left hover:bg-light-surface-container transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-gutter-md min-w-0">
                    <span className="w-10 h-10 rounded-xl bg-light-surface border border-light-outline-variant text-light-on-surface flex items-center justify-center shrink-0">
                      <Store className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="font-label text-label-lg text-light-on-surface">
                        Profil &amp; Banner Warung
                      </p>
                      <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                        Ubah logo, banner, nama &amp; deskripsi warung
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-light-on-surface-variant shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => openSection("address")}
                  className="w-full p-gutter-md flex items-center justify-between gap-gutter-md text-left hover:bg-light-surface-container transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-gutter-md min-w-0">
                    <span className="w-10 h-10 rounded-xl bg-light-surface border border-light-outline-variant text-light-on-surface flex items-center justify-center shrink-0">
                      <MapPin className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="font-label text-label-lg text-light-on-surface">
                        Atur Alamat &amp; Jam Buka
                      </p>
                      <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                        {activeBranch.open_time}–{activeBranch.close_time} •{" "}
                        {activeBranch.branch_name}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-light-on-surface-variant shrink-0" />
                </button>
              </div>
            </section>

            {/* Daftar Akun & Keamanan */}
            <section className="flex flex-col gap-gutter-sm">
              <h2 className="font-label text-label-md text-light-on-surface-variant px-1">
                Akun &amp; Keamanan
              </h2>
              <div className="rounded-2xl bg-light-surface-container-low border border-light-outline-variant divide-y divide-light-outline-variant/70 overflow-hidden">
                <button
                  type="button"
                  onClick={() => openSection("password")}
                  className="w-full p-gutter-md flex items-center justify-between gap-gutter-md text-left hover:bg-light-surface-container transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-gutter-md min-w-0">
                    <span className="w-10 h-10 rounded-xl bg-light-surface border border-light-outline-variant text-light-on-surface flex items-center justify-center shrink-0">
                      <KeyRound className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="font-label text-label-lg text-light-on-surface">
                        Ganti Kata Sandi
                      </p>
                      <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                        Perbarui kata sandi untuk keamanan akun warung
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-light-on-surface-variant shrink-0" />
                </button>
              </div>
            </section>

            {/* Pindah Mode Aplikasi */}
            <section className="flex flex-col gap-gutter-sm">
              <h2 className="font-label text-label-md text-light-on-surface-variant px-1">
                Pindah Mode Aplikasi
              </h2>
              <Link
                href="/food"
                className="rounded-xl bg-ink text-on-ink p-gutter-md flex items-center justify-between gap-gutter-md"
              >
                <div className="flex items-center gap-gutter-md">
                  <span className="w-10 h-10 rounded-full bg-brand-gold/20 text-brand-gold flex items-center justify-center shrink-0">
                    <ShoppingBag className="w-5 h-5" />
                  </span>
                  <div>
                    <p className="font-label text-label-lg">Mode Pembeli</p>
                    <p className="font-body text-body-sm text-on-ink/80">
                      Pesan makanan &amp; lihat pesanan pribadi
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-brand-gold shrink-0" />
              </Link>

              {profile?.is_driver ? (
                <Link
                  href="/driver"
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex items-center justify-between gap-gutter-md"
                >
                  <div className="flex items-center gap-gutter-md">
                    <span className="w-10 h-10 rounded-full bg-light-surface border border-light-outline-variant flex items-center justify-center shrink-0">
                      <Bike className="w-5 h-5 text-light-primary" />
                    </span>
                    <div>
                      <p className="font-label text-label-md text-light-on-surface">
                        Mode Mitra Driver
                      </p>
                      <p className="font-body text-body-sm text-light-on-surface-variant">
                        Ambil &amp; antar pesanan pelanggan
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-light-on-surface-variant shrink-0" />
                </Link>
              ) : null}

              {profile?.is_admin ? (
                <Link
                  href="/admin"
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex items-center justify-between"
                >
                  <span className="inline-flex items-center gap-gutter-sm font-label text-label-md text-light-on-surface">
                    <Shield className="w-4 h-4 text-light-primary" />
                    Buka Admin Panel Pusat
                  </span>
                  <ChevronRight className="w-4 h-4 text-light-on-surface-variant shrink-0" />
                </Link>
              ) : null}
            </section>
          </>
        ) : null}

        {/* ================================================================ */}
        {/* SUB-HALAMAN 1: PENGATURAN PRINTER & STRUK                        */}
        {/* ================================================================ */}
        {activeSection === "printer" ? (
          <form
            onSubmit={handleSavePrinter}
            className="flex flex-col gap-gutter-lg"
          >
            {/* Jenis Koneksi Printer */}
            <section className="flex flex-col gap-gutter-sm">
              <span className="font-label text-label-md text-light-on-surface">
                Metode Koneksi Printer
              </span>
              <div className="grid grid-cols-3 gap-gutter-xs">
                {(
                  [
                    { id: "bluetooth", label: "Bluetooth" },
                    { id: "usb", label: "USB / Kabel" },
                    { id: "browser", label: "Cetak Sistem" },
                  ] as { id: PrinterConnectionType; label: string }[]
                ).map((opt) => {
                  const active = printerSettings.connectionType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setPrinterSettings((prev) => ({
                          ...prev,
                          connectionType: opt.id,
                        }))
                      }
                      className={`rounded-xl py-2.5 px-2 font-label text-label-sm border transition-colors cursor-pointer ${
                        active
                          ? "bg-ink text-brand-gold border-ink"
                          : "bg-light-surface-container-low text-light-on-surface border-light-outline-variant"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Pemilihan Perangkat Printer */}
            <section className="rounded-2xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-md">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-label text-label-md text-light-on-surface">
                    Perangkat Printer
                  </p>
                  <p className="font-body text-[12px] text-light-on-surface-variant truncate">
                    {printerSettings.printerName
                      ? `Terpilih: ${printerSettings.printerName}${
                          printerSettings.printerDeviceId
                            ? ` (${printerSettings.printerDeviceId})`
                            : ""
                        }`
                      : "Belum ada printer dipilih"}
                  </p>
                </div>
                {printerSettings.connectionType === "bluetooth" ? (
                  <button
                    type="button"
                    disabled={scanningBt}
                    onClick={handleScanBluetooth}
                    className="inline-flex items-center gap-1.5 rounded-full bg-brand-gold text-on-brand-gold px-3.5 py-2 font-label text-label-sm shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {scanningBt ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Bluetooth className="w-3.5 h-3.5" />
                    )}
                    <span>{scanningBt ? "Memindai..." : "Cari Printer"}</span>
                  </button>
                ) : null}
              </div>

              {showPairedList &&
              printerSettings.connectionType === "bluetooth" ? (
                <div className="flex flex-col gap-1.5 pt-1 border-t border-light-outline-variant/70">
                  <div className="flex items-center justify-between">
                    <span className="font-label text-label-sm text-light-on-surface">
                      Perangkat Bluetooth Terpasang ({pairedDevices.length})
                    </span>
                    <button
                      type="button"
                      onClick={openNativeBluetoothSettings}
                      className="font-label text-[11px] text-light-primary underline cursor-pointer"
                    >
                      Pengaturan Bluetooth HP
                    </button>
                  </div>
                  {pairedDevices.length === 0 ? (
                    <p className="font-body text-[12px] text-light-on-surface-variant py-1">
                      Belum ada perangkat terpasang. Ketuk{" "}
                      <strong>Pengaturan Bluetooth HP</strong> untuk menyambungkan
                      printer thermal Anda, lalu klik <strong>Cari Printer</strong>{" "}
                      lagi.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto">
                      {pairedDevices.map((dev) => {
                        const isSelected =
                          printerSettings.printerDeviceId === dev.address;
                        return (
                          <button
                            key={dev.address}
                            type="button"
                            onClick={() => handleSelectPairedDevice(dev)}
                            className={`w-full rounded-xl px-3 py-2.5 border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              isSelected
                                ? "bg-brand-gold/20 border-ink"
                                : "bg-light-surface border-light-outline-variant hover:border-ink"
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="font-label text-label-md text-light-on-surface truncate">
                                {dev.name}
                              </p>
                              <p className="font-mono text-[11px] text-light-on-surface-variant">
                                {dev.address}
                              </p>
                            </div>
                            {isSelected ? (
                              <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                            ) : (
                              <span className="font-label text-[11px] text-light-primary shrink-0">
                                Pilih
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : null}

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface">
                  Nama / Model Printer
                </span>
                <input
                  type="text"
                  value={printerSettings.printerName}
                  onChange={(e) =>
                    setPrinterSettings((prev) => ({
                      ...prev,
                      printerName: e.target.value,
                    }))
                  }
                  placeholder="Contoh: RPP02N, EPPOS 58, XPrinter XP-58"
                  className="rounded-xl bg-light-surface border border-light-outline-variant px-gutter-md py-2.5 font-body text-body-md focus:border-ink focus:outline-none"
                />
              </label>
            </section>

            {/* Pilih Ukuran Kertas */}
            <section className="flex flex-col gap-gutter-sm">
              <span className="font-label text-label-md text-light-on-surface">
                Ukuran Kertas Struk
              </span>
              <div className="grid grid-cols-2 gap-gutter-sm">
                {(
                  [
                    {
                      size: "58mm",
                      title: "58 mm",
                      desc: "Thermal kecil (paling umum)",
                    },
                    {
                      size: "80mm",
                      title: "80 mm",
                      desc: "Thermal kasir lebar",
                    },
                  ] as { size: PrinterPaperSize; title: string; desc: string }[]
                ).map((item) => {
                  const active = printerSettings.paperSize === item.size;
                  return (
                    <button
                      key={item.size}
                      type="button"
                      onClick={() =>
                        setPrinterSettings((prev) => ({
                          ...prev,
                          paperSize: item.size,
                        }))
                      }
                      className={`rounded-xl p-3.5 border text-left transition-colors cursor-pointer ${
                        active
                          ? "bg-brand-gold/15 border-ink"
                          : "bg-light-surface-container-low border-light-outline-variant"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-headline text-title-md text-light-on-surface">
                          {item.title}
                        </span>
                        <FileText
                          className={`w-4 h-4 ${
                            active
                              ? "text-ink"
                              : "text-light-on-surface-variant"
                          }`}
                        />
                      </div>
                      <p className="font-body text-[11px] text-light-on-surface-variant mt-1">
                        {item.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Rangkap & Auto Print */}
            <section className="rounded-2xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-md">
              <div className="flex items-center justify-between gap-gutter-md">
                <div>
                  <p className="font-label text-label-md text-light-on-surface">
                    Jumlah Rangkap Struk
                  </p>
                  <p className="font-body text-[12px] text-light-on-surface-variant">
                    Untuk kasir &amp; dapur
                  </p>
                </div>
                <div className="inline-flex items-center gap-1">
                  {[1, 2, 3].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() =>
                        setPrinterSettings((prev) => ({ ...prev, copies: n }))
                      }
                      className={`w-9 h-9 rounded-lg font-label text-label-sm border cursor-pointer ${
                        printerSettings.copies === n
                          ? "bg-ink text-brand-gold border-ink"
                          : "bg-light-surface text-light-on-surface border-light-outline-variant"
                      }`}
                    >
                      {n}x
                    </button>
                  ))}
                </div>
              </div>

              <div className="h-px bg-light-outline-variant/60" />

              <div className="flex items-center justify-between gap-gutter-md">
                <div>
                  <p className="font-label text-label-md text-light-on-surface">
                    Cetak Otomatis saat Terima Pesanan
                  </p>
                  <p className="font-body text-[12px] text-light-on-surface-variant">
                    Langsung buka cetak struk setelah klik Terima
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={printerSettings.autoPrint}
                  onClick={() =>
                    setPrinterSettings((prev) => ({
                      ...prev,
                      autoPrint: !prev.autoPrint,
                    }))
                  }
                  className={`w-12 h-7 rounded-full p-1 flex items-center transition-colors shrink-0 cursor-pointer ${
                    printerSettings.autoPrint
                      ? "bg-success justify-end"
                      : "bg-light-outline-variant justify-start"
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                </button>
              </div>
            </section>

            {/* Footer Struk */}
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">
                Catatan Bawah Struk (Footer)
              </span>
              <input
                type="text"
                value={printerSettings.footerNote}
                onChange={(e) =>
                  setPrinterSettings((prev) => ({
                    ...prev,
                    footerNote: e.target.value,
                  }))
                }
                placeholder="Terima Kasih sudah memesan melalui aplikasi Kita Pesan"
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-2.5 font-body text-body-md focus:border-ink focus:outline-none"
              />
            </label>

            {printerSaved ? (
              <div className="rounded-xl bg-success/15 border border-success/30 text-success px-gutter-md py-2.5 flex items-center gap-2 font-label text-label-sm">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Pengaturan printer berhasil disimpan!</span>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-gutter-sm">
              <button
                type="button"
                disabled={testingPrint}
                onClick={handleTestPrint}
                className="inline-flex items-center justify-center gap-1.5 rounded-full bg-light-surface-container-low border border-light-outline-variant text-light-on-surface py-3 font-label text-label-md cursor-pointer disabled:opacity-60"
              >
                {testingPrint ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Printer className="w-4 h-4" />
                )}
                <span>{testingPrint ? "Mencetak..." : "Tes Cetak"}</span>
              </button>
              <button
                type="submit"
                className={`inline-flex items-center justify-center gap-1.5 rounded-full py-3 font-label text-label-md transition-colors active:scale-95 cursor-pointer ${
                  printerSaved
                    ? "bg-success text-on-success"
                    : "bg-brand-gold text-on-brand-gold"
                }`}
              >
                {printerSaved ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>{printerSaved ? "Tersimpan!" : "Simpan"}</span>
              </button>
            </div>
          </form>
        ) : null}

        {/* ================================================================ */}
        {/* SUB-HALAMAN 2: PROFIL & BANNER WARUNG                            */}
        {/* ================================================================ */}
        {activeSection === "profile" ? (
          <form
            onSubmit={handleSaveProfile}
            className="flex flex-col gap-gutter-lg"
          >
            <div className="relative rounded-xl overflow-hidden bg-light-surface-container border border-light-outline-variant h-40">
              {bannerUrl ? (
                <Image width={400} height={160}
                  src={bannerUrl}
                  alt="Banner warung"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-light-on-surface-variant">
                  <ImageIcon className="w-7 h-7" />
                  <span className="font-body text-body-sm">
                    Belum ada banner warung
                  </span>
                </div>
              )}

              <label className="absolute bottom-gutter-sm right-gutter-sm inline-flex items-center gap-1.5 rounded-full bg-ink text-on-ink px-gutter-md py-1.5 font-label text-label-sm cursor-pointer shadow-sm">
                {uploadingBanner ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Camera className="w-3.5 h-3.5 text-brand-gold" />
                )}
                <span>{uploadingBanner ? "Mengompres..." : "Ubah Banner"}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={uploadingBanner}
                  onChange={(e) => handleUpload(e, "banner")}
                />
              </label>
            </div>

            <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex items-center justify-between gap-gutter-md">
              <div className="flex items-center gap-gutter-md">
                {logoUrl ? (
                  <Image width={56} height={56}
                    src={logoUrl}
                    alt="Logo warung"
                    className="w-14 h-14 rounded-full object-cover border border-light-outline-variant"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-full bg-brand-gold text-on-brand-gold flex items-center justify-center">
                    <Store className="w-6 h-6" />
                  </div>
                )}
                <div>
                  <p className="font-label text-label-md text-light-on-surface">
                    Logo Warung
                  </p>
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    Otomatis dikompres maks. 500 KB
                  </p>
                </div>
              </div>
              <label className="inline-flex items-center gap-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant px-gutter-md py-1.5 font-label text-label-sm cursor-pointer">
                {uploadingLogo ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Camera className="w-3.5 h-3.5" />
                )}
                <span>{uploadingLogo ? "Upload..." : "Pilih Logo"}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={uploadingLogo}
                  onChange={(e) => handleUpload(e, "logo")}
                />
              </label>
            </div>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">
                Nama Warung
              </span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-gutter-md font-body text-body-md focus:border-ink focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">
                Deskripsi / Tagline Warung
              </span>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Masakan rumahan hangat setiap hari..."
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md font-body text-body-md focus:border-ink focus:outline-none"
              />
            </label>

            <button
              type="submit"
              disabled={saving}
              className="w-full inline-flex items-center justify-center gap-gutter-sm rounded-full bg-brand-gold text-on-brand-gold py-gutter-md font-label text-label-lg disabled:opacity-60 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>{saving ? "Menyimpan..." : "Simpan Profil Warung"}</span>
            </button>
          </form>
        ) : null}

        {/* ================================================================ */}
        {/* SUB-HALAMAN 3: ALAMAT & JAM OPERASIONAL CABANG                   */}
        {/* ================================================================ */}
        {activeSection === "address" ? (
          <form
            onSubmit={handleSaveAddress}
            className="flex flex-col gap-gutter-md"
          >
            {allBranches.length > 1 ? (
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Pilih Cabang</span>
                <select
                  value={activeBranch.id}
                  onChange={(e) => selectBranch(e.target.value)}
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-2.5 font-body text-body-md"
                >
                  {allBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.branch_name} — {b.address_text}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex items-center justify-between">
              <div>
                <p className="font-label text-label-md text-light-on-surface">
                  Status Buka Cabang
                </p>
                <p className="font-body text-[12px] text-light-on-surface-variant">
                  {isOpen ? "Warung menerima pesanan" : "Warung sedang tutup"}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isOpen}
                onClick={() => setIsOpen((v) => !v)}
                className={`w-12 h-7 rounded-full p-1 flex items-center transition-colors cursor-pointer ${
                  isOpen
                    ? "bg-success justify-end"
                    : "bg-light-outline-variant justify-start"
                }`}
              >
                <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-gutter-sm">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Nama Cabang</span>
                <input
                  type="text"
                  required
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-2.5 font-body text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">No. WhatsApp</span>
                <input
                  type="tel"
                  required
                  value={phoneWa}
                  onChange={(e) => setPhoneWa(e.target.value)}
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-2.5 font-body text-body-md"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Alamat Cabang</span>
              <textarea
                rows={2}
                required
                value={addressText}
                onChange={(e) => {setAddressText(e.target.value);setPinConfirmed(false);setAddressEditVersion(version=>version+1);}}
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-2.5 font-body text-body-md"
              />
            </label>

            <div className="flex flex-col gap-2">
              <span className="font-label text-label-md">Titik pengambilan driver</span>
              <MapPicker editVersion={addressEditVersion} lat={lat} lng={lng} address={addressText} onChange={(location) => {
                setPinConfirmed(true);setLat(location.lat); setLng(location.lng); setAddressText(location.address);
              }} />
              <p className="text-xs text-light-on-surface-variant">Pastikan pin berada di lokasi warung. Alamat dan koordinat disimpan bersamaan.</p>
            </div>
            <div className="grid grid-cols-3 gap-gutter-sm">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Area</span>
                <input
                  type="text"
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-2.5 font-body text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Jam Buka</span>
                <input
                  type="time"
                  required
                  value={openTime}
                  onChange={(e) => setOpenTime(e.target.value)}
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-2.5 font-body text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Jam Tutup</span>
                <input
                  type="time"
                  required
                  value={closeTime}
                  onChange={(e) => setCloseTime(e.target.value)}
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-2.5 font-body text-body-md"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full inline-flex items-center justify-center gap-gutter-sm rounded-full bg-brand-gold text-on-brand-gold py-gutter-md font-label text-label-lg disabled:opacity-60 cursor-pointer mt-2"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>
                {saving ? "Menyimpan..." : "Simpan Alamat & Jam Operasional"}
              </span>
            </button>
          </form>
        ) : null}

        {/* ================================================================ */}
        {/* SUB-HALAMAN 4: GANTI KATA SANDI                                  */}
        {/* ================================================================ */}
        {activeSection === "password" ? (
          <form
            onSubmit={handleSavePassword}
            className="flex flex-col gap-gutter-md"
          >
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Gunakan minimal 6 karakter kombinasi huruf dan angka agar akun
              warung tetap aman.
            </p>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">
                Kata Sandi Baru
              </span>
              <div className="relative">
                <input
                  type={showNewPassword ? "text" : "password"}
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full rounded-xl bg-light-surface-container-low border border-light-outline-variant pl-gutter-md pr-11 py-2.5 font-body text-body-md focus:border-ink focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((v) => !v)}
                  aria-label="Lihat kata sandi"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-light-on-surface-variant cursor-pointer"
                >
                  {showNewPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">
                Konfirmasi Kata Sandi Baru
              </span>
              <input
                type={showNewPassword ? "text" : "password"}
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Ketik ulang kata sandi baru"
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-2.5 font-body text-body-md focus:border-ink focus:outline-none"
              />
            </label>

            <button
              type="submit"
              disabled={savingPassword}
              className="w-full inline-flex items-center justify-center gap-gutter-sm rounded-full bg-brand-gold text-on-brand-gold py-gutter-md font-label text-label-lg disabled:opacity-60 cursor-pointer mt-2"
            >
              {savingPassword ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <KeyRound className="w-4 h-4" />
              )}
              <span>
                {savingPassword ? "Memperbarui..." : "Simpan Kata Sandi Baru"}
              </span>
            </button>
          </form>
        ) : null}
      </main>

      <BottomNav role="merchant" />
    </MobileShell>
  );
}

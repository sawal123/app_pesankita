"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, ArrowDownLeft, Wallet, Loader2, X, ExternalLink } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { MobileShell } from "@/components/ui/MobileShell";
import { BottomNav } from "@/components/ui/BottomNav";
import { DriverStateGate } from "@/components/driver/DriverStateGate";
import { useDriverContext } from "@/lib/store/use-driver-context";
import { useLiveDriverRefresh } from "@/lib/store/use-live-driver-refresh";
import {
  calculatePaymentMethodFee,
  createMidtransDriverTopup,
  getActivePaymentMethods,
  getDriverTopupRequests,
  getDriverWalletLogs,
  getDriverWithdrawRequests,
  requestDriverTopup,
  requestDriverWithdraw,
} from "@/lib/supabase/queries/driver";
import { getPublicPlatformSettings } from "@/lib/supabase/queries/customer";
import { formatIDR } from "@/lib/utils/format";
import type {
  DriverTopupRequest,
  DriverWalletLog,
  DriverWithdrawRequest,
  PaymentMethodMaster,
} from "@/types/database";

const PRESETS = [50000, 100000, 200000];
const PAYOUT_METHODS = [
  "Bank BCA",
  "Bank BRI",
  "Bank BNI",
  "Bank Mandiri",
  "Bank BSI",
  "SeaBank",
  "GoPay",
  "DANA",
  "OVO",
  "ShopeePay",
  "Lainnya",
];
const PAYOUT_STORAGE_KEY = "kitapesan_driver_payout_account";

export default function DriverWalletPage() {
  const {
    user,
    driver,
    loading: ctxLoading,
    error: ctxError,
    reloadDriver,
  } = useDriverContext();

  const [logs, setLogs] = useState<DriverWalletLog[]>([]);
  const [topupRequests, setTopupRequests] = useState<DriverTopupRequest[]>([]);
  const [withdrawRequests, setWithdrawRequests] = useState<
    DriverWithdrawRequest[]
  >([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodMaster[]>(
    []
  );
  const [selectedMethodId, setSelectedMethodId] = useState<string>("");
  const [minDeposit, setMinDeposit] = useState(0);
  const [loadingLogsState, setLoadingLogs] = useState(true);
  const [walletOwnerId, setWalletOwnerId] = useState<string | undefined>();
  const [activeTab, setActiveTab] = useState<
    "transactions" | "withdraw" | "topup"
  >("transactions");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const [modalType, setModalType] = useState<"topup" | "withdraw" | null>(null);
  const [amountInput, setAmountInput] = useState("50000");
  const [noteInput, setNoteInput] = useState("");
  const [payoutMethod, setPayoutMethod] = useState(PAYOUT_METHODS[0]);
  const [customPayoutMethod, setCustomPayoutMethod] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountHolder, setAccountHolder] = useState("");
  const [confirmAccountChecked, setConfirmAccountChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const walletRequestId = useRef(0);
  const driverId = driver?.id;
  const loadingLogs = loadingLogsState || walletOwnerId !== driverId;

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(PAYOUT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as {
          payoutMethod?: string;
          customPayoutMethod?: string;
          accountNumber?: string;
          accountHolder?: string;
        };
        if (parsed.payoutMethod) setPayoutMethod(parsed.payoutMethod);
        if (parsed.customPayoutMethod)
          setCustomPayoutMethod(parsed.customPayoutMethod);
        if (parsed.accountNumber) setAccountNumber(parsed.accountNumber);
        if (parsed.accountHolder) setAccountHolder(parsed.accountHolder);
      }
    } catch {
      // ignore
    }
  }, []);

  const loadLogs = useCallback(
    async (silent = false, signal?: AbortSignal) => {
      if (!driverId) return;
      const version = ++walletRequestId.current;
      if (!silent) setLoadingLogs(true);
      try {
        const [logData, requestData, withdrawData, settings, methods] =
          await Promise.all([
            getDriverWalletLogs(driverId),
            getDriverTopupRequests(driverId),
            getDriverWithdrawRequests(driverId),
            getPublicPlatformSettings(),
            getActivePaymentMethods(),
          ]);
        if (signal?.aborted || version !== walletRequestId.current) return;
        setLoadError(null);
        setLogs(logData);
        setWalletOwnerId(driverId);
        setTopupRequests(requestData);
        setWithdrawRequests(withdrawData);
        setMinDeposit(Number(settings.driver_min_deposit ?? 0));
        setPaymentMethods(methods);
        if (methods.length > 0) {
          setSelectedMethodId((prev) =>
            prev && methods.some((m) => m.id === prev) ? prev : methods[0].id
          );
        }
      } catch (err) {
        if (signal?.aborted || version !== walletRequestId.current) return;
        setLoadError(
          err instanceof Error ? err.message : "Gagal memuat riwayat dompet."
        );
      } finally {
        if (!signal?.aborted && version === walletRequestId.current) setLoadingLogs(false);
      }
    },
    [driverId]
  );

  useLiveDriverRefresh(signal => loadLogs(true, signal), {
    key: driverId ? `wallet-${driverId}` : null,
    privateTopic: user?.id ? `driver-wallet-${user.id}` : undefined,
  });

  const selectedMethod =
    paymentMethods.find((m) => m.id === selectedMethodId) ??
    paymentMethods[0] ??
    null;
  const parsedAmount = Number(amountInput) || 0;
  const estimatedFee =
    modalType === "topup"
      ? calculatePaymentMethodFee(parsedAmount, selectedMethod)
      : 0;
  const totalPayable = parsedAmount + estimatedFee;

  const handleTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalType || !driver) return;

    const amount = Number(amountInput);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      setErrorMsg("Masukkan nominal yang valid.");
      return;
    }

    if (modalType === "topup" && !selectedMethod) {
      setErrorMsg("Belum ada metode top-up yang aktif. Hubungi admin atau coba muat ulang.");
      return;
    }
    if (modalType === "topup" && selectedMethod) {
      if (amount < Number(selectedMethod.min_amount)) {
        setErrorMsg(
          `Minimal top-up untuk ${selectedMethod.name} adalah ${formatIDR(
            Number(selectedMethod.min_amount)
          )}.`
        );
        return;
      }
      if (
        selectedMethod.max_amount != null &&
        amount > Number(selectedMethod.max_amount)
      ) {
        setErrorMsg(
          `Maksimal top-up untuk ${selectedMethod.name} adalah ${formatIDR(
            Number(selectedMethod.max_amount)
          )}.`
        );
        return;
      }
    }

    setSubmitting(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      if (modalType === "topup") {
        // Jika metode menggunakan Midtrans -> panggil Edge Function Snap & buka halaman pembayaran
        if (selectedMethod?.provider === "midtrans") {
          const finishUrl =
            typeof window !== "undefined" &&
            window.location.origin.startsWith("http")
              ? `${window.location.origin}/driver/wallet`
              : undefined;

          const snap = await createMidtransDriverTopup({
            amount,
            paymentMethodId: selectedMethod.id,
            note: noteInput.trim() || undefined,
            finishUrl,
          });

          setModalType(null);
          setNoteInput("");
          setInfoMsg(
            `Transaksi Midtrans (${snap.order_id}) dibuat. Selesaikan pembayaran ${formatIDR(
              snap.total_payable
            )} agar saldo bertambah otomatis.`
          );

          await openPaymentUrl(snap.redirect_url);
          await loadLogs(true);
          return;
        }

        const autoNote = [
          selectedMethod ? selectedMethod.name : null,
          noteInput.trim() || null,
        ]
          .filter(Boolean)
          .join(" • ");
        const request = await requestDriverTopup(
          amount,
          autoNote || undefined,
          selectedMethod
        );
        setInfoMsg(
          selectedMethod
            ? `Top-up via ${selectedMethod.name} (${formatIDR(
                Number(request.total_payable ?? request.amount)
              )}) berhasil dicatat. Menunggu verifikasi admin.`
            : "Top-up berhasil dicatat. Saldo bertambah setelah admin memverifikasi transfer."
        );
        setModalType(null);
        setNoteInput("");
        setActiveTab("topup");
        await loadLogs();
        return;
      }

      const resolvedPayoutMethod =
        payoutMethod === "Lainnya" ? customPayoutMethod.trim() : payoutMethod;
      if (!resolvedPayoutMethod) {
        setErrorMsg("Pilih atau isi nama Bank / E-Wallet tujuan.");
        return;
      }
      if (!accountNumber.trim()) {
        setErrorMsg("Nomor rekening atau nomor HP e-wallet wajib diisi.");
        return;
      }
      if (!accountHolder.trim()) {
        setErrorMsg("Nama pemilik rekening / e-wallet wajib diisi.");
        return;
      }
      if (!confirmAccountChecked) {
        setErrorMsg(
          "Centang konfirmasi untuk memastikan nomor rekening / e-wallet sudah benar."
        );
        return;
      }

      await requestDriverWithdraw({
        amount,
        payoutMethod: resolvedPayoutMethod,
        accountNumber: accountNumber.trim(),
        accountHolder: accountHolder.trim(),
        note: noteInput.trim() || undefined,
      });

      try {
        window.localStorage.setItem(
          PAYOUT_STORAGE_KEY,
          JSON.stringify({
            payoutMethod,
            customPayoutMethod,
            accountNumber: accountNumber.trim(),
            accountHolder: accountHolder.trim(),
          })
        );
      } catch {
        // ignore
      }

      setInfoMsg(
        `Pengajuan tarik dana ${formatIDR(
          amount
        )} ke ${resolvedPayoutMethod} (${accountNumber.trim()}) terkirim. Saldo akan berkurang setelah Admin menyelesaikan transfer.`
      );
      setModalType(null);
      setNoteInput("");
      setConfirmAccountChecked(false);
      setActiveTab("withdraw");
      await loadLogs(true);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Transaksi dompet gagal diproses."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const openPaymentUrl = async (url: string) => {
    if (Capacitor.isNativePlatform()) {
      const handle = await Browser.addListener("browserFinished", async () => {
        handle.remove();
        await Promise.all([reloadDriver(true), loadLogs(true)]);
      });
      await Browser.open({ url, presentationStyle: "popover" });
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };

  if (ctxLoading || ctxError || !user || !driver) {
    return (
      <DriverStateGate
        loading={ctxLoading}
        isAuthenticated={Boolean(user)}
        driver={driver}
        requireActive={false}
        error={ctxError}
        onRetry={reloadDriver}
      />
    );
  }

  return (
    <MobileShell
      className="pb-24"
      onRefresh={async () => {
        await Promise.all([reloadDriver(true), loadLogs(true)]);
      }}
      refreshDisabled={modalType !== null}
    >
      <header className="px-page-margin pt-gutter-xl pb-gutter-md border-b border-light-outline-variant bg-light-surface">
        <h1 className="font-headline text-headline-lg text-light-on-surface">
          Pendapatan &amp; Dompet
        </h1>
      </header>

      <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-xl">
        {errorMsg || loadError ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">
            {errorMsg || loadError}
          </div>
        ) : null}

        {infoMsg ? (
          <div className="rounded-xl bg-success/10 border border-success/30 text-success px-gutter-md py-gutter-sm font-body text-body-sm">
            {infoMsg}
          </div>
        ) : null}

        <section className="rounded-xl bg-ink text-on-ink p-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <span className="font-body text-body-sm text-on-ink/80">
              Saldo Deposit Komisi
            </span>
            <Wallet className="w-5 h-5 text-brand-gold" />
          </div>
          <span className="font-headline text-display-lg-mobile text-on-ink tabular-nums">
            {formatIDR(Number(driver.wallet_balance))}
          </span>
          <p className="font-body text-body-sm text-on-ink/70">
            Deposit minimal {formatIDR(minDeposit)} agar bisa klaim order. Fee
            platform (biaya layanan + komisi) dipotong dari saldo ini.
          </p>
          {Number(driver.wallet_balance) < minDeposit ? (
            <span className="self-start rounded-full bg-light-error text-on-error px-3 py-1 font-label text-label-sm">
              Deposit kurang — ajukan top-up
            </span>
          ) : null}
          <div className="grid grid-cols-2 gap-gutter-sm pt-2">
            <button
              type="button"
              onClick={() => {
                setAmountInput("50000");
                setModalType("topup");
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-full bg-brand-gold text-on-brand-gold py-2.5 font-label text-label-md cursor-pointer active:scale-95 transition-transform"
            >
              <ArrowDownLeft className="w-4 h-4 shrink-0" />
              <span>Top-Up Saldo</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAmountInput("50000");
                setConfirmAccountChecked(false);
                setModalType("withdraw");
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-full bg-dark-surface-container-high text-on-ink py-2.5 font-label text-label-md cursor-pointer active:scale-95 transition-transform"
            >
              <ArrowUpRight className="w-4 h-4 shrink-0" />
              <span>Tarik Dana</span>
            </button>
          </div>
        </section>

        {/* Tab Riwayat: Transaksi, Penarikan Saldo, Top-Up */}
        <section className="flex flex-col gap-gutter-md">
          <div
            role="tablist"
            aria-label="Riwayat Dompet"
            className="grid grid-cols-3 gap-1 rounded-xl bg-light-surface-container-low border border-light-outline-variant p-1"
          >
            {(
              [
                {
                  key: "transactions",
                  label: "Transaksi",
                  badge: 0,
                },
                {
                  key: "withdraw",
                  label: "Penarikan",
                  badge: withdrawRequests.filter((r) => r.status === "pending")
                    .length,
                },
                {
                  key: "topup",
                  label: "Top-Up",
                  badge: topupRequests.filter((r) => r.status === "pending")
                    .length,
                },
              ] as const
            ).map((tab) => {
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  role="tab"
                  type="button"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.key)}
                  className={`inline-flex items-center justify-center gap-1 rounded-lg py-2 px-2 font-label text-label-sm transition-colors cursor-pointer ${
                    isActive
                      ? "bg-ink text-brand-gold shadow-sm"
                      : "text-light-on-surface-variant hover:text-light-on-surface"
                  }`}
                >
                  <span className="truncate">{tab.label}</span>
                  {tab.badge > 0 ? (
                    <span
                      className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold ${
                        isActive
                          ? "bg-brand-gold text-on-brand-gold"
                          : "bg-brand-gold/30 text-light-on-surface"
                      }`}
                    >
                      {tab.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {activeTab === "transactions" ? (
            <div className="flex flex-col gap-gutter-sm">
              <h2 className="font-headline text-title-md text-light-on-surface">
                Riwayat Transaksi
              </h2>

              {loadingLogs ? (
                <div className="rounded-xl bg-light-surface-container-low p-gutter-xl flex items-center justify-center gap-2 text-light-on-surface-variant font-body text-body-sm">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Memuat riwayat transaksi...</span>
                </div>
              ) : logs.length === 0 ? (
                <div className="rounded-xl bg-light-surface-container-low p-gutter-xl text-center font-body text-body-sm text-light-on-surface-variant">
                  Belum ada riwayat transaksi dompet.
                </div>
              ) : (
                <div className="flex flex-col gap-gutter-sm">
                  {logs.map((log) => {
                    const isCredit = Number(log.amount) >= 0;
                    return (
                      <div
                        key={log.id}
                        className="rounded-xl bg-light-surface-container-low p-gutter-md flex items-center justify-between gap-gutter-md"
                      >
                        <div className="flex items-center gap-gutter-sm min-w-0">
                          <span
                            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                              isCredit
                                ? "bg-success/15 text-success"
                                : "bg-light-error-container text-light-on-error-container"
                            }`}
                          >
                            {isCredit ? (
                              <ArrowDownLeft className="w-4 h-4" />
                            ) : (
                              <ArrowUpRight className="w-4 h-4" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="font-label text-label-md text-light-on-surface truncate">
                              {log.description || log.type}
                            </p>
                            <p className="font-body text-body-sm text-light-on-surface-variant">
                              {new Date(log.created_at).toLocaleString("id-ID", {
                                day: "numeric",
                                month: "short",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`font-label text-label-md tabular-nums shrink-0 ${
                            isCredit ? "text-success" : "text-light-error"
                          }`}
                        >
                          {isCredit
                            ? `+${formatIDR(Number(log.amount))}`
                            : formatIDR(Number(log.amount))}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : activeTab === "withdraw" ? (
            <div className="flex flex-col gap-gutter-sm">
              <h2 className="font-headline text-title-md text-light-on-surface">
                Riwayat Penarikan Saldo
              </h2>

              {loadingLogs ? (
                <div className="rounded-xl bg-light-surface-container-low p-gutter-xl flex items-center justify-center gap-2 text-light-on-surface-variant font-body text-body-sm">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Memuat riwayat penarikan...</span>
                </div>
              ) : withdrawRequests.length === 0 ? (
                <div className="rounded-xl bg-light-surface-container-low p-gutter-xl text-center font-body text-body-sm text-light-on-surface-variant">
                  Belum ada pengajuan penarikan saldo.
                </div>
              ) : (
                <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
                  {withdrawRequests.map((req) => (
                    <div
                      key={req.id}
                      className="flex items-start justify-between gap-gutter-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-label text-label-md text-light-on-surface tabular-nums">
                          {formatIDR(Number(req.amount))}
                        </p>
                        <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                          {req.payout_method} · {req.account_number} (
                          {req.account_holder})
                        </p>
                        <p className="font-body text-[11px] text-light-on-surface-variant">
                          {new Date(req.created_at).toLocaleString("id-ID", {
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                          {req.review_note ? ` · ${req.review_note}` : ""}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-1 font-label text-label-sm shrink-0 ${
                          req.status === "pending"
                            ? "bg-brand-gold/25 text-light-on-surface"
                            : req.status === "approved"
                            ? "bg-success/15 text-success"
                            : "bg-light-error-container text-light-on-error-container"
                        }`}
                      >
                        {req.status === "pending"
                          ? "Menunggu Admin"
                          : req.status === "approved"
                          ? "Berhasil"
                          : "Ditolak"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-gutter-sm">
              <h2 className="font-headline text-title-md text-light-on-surface">
                Riwayat Top-Up
              </h2>

              {loadingLogs ? (
                <div className="rounded-xl bg-light-surface-container-low p-gutter-xl flex items-center justify-center gap-2 text-light-on-surface-variant font-body text-body-sm">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Memuat riwayat top-up...</span>
                </div>
              ) : topupRequests.length === 0 ? (
                <div className="rounded-xl bg-light-surface-container-low p-gutter-xl text-center font-body text-body-sm text-light-on-surface-variant">
                  Belum ada riwayat top-up saldo.
                </div>
              ) : (
                <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
                  {topupRequests.map((req) => {
                    const isMidtrans = Boolean(req.provider_order_id);
                    return (
                      <div
                        key={req.id}
                        className="flex items-center justify-between gap-gutter-sm"
                      >
                        <div className="min-w-0">
                          <p className="font-label text-label-md text-light-on-surface tabular-nums">
                            {formatIDR(Number(req.amount))}
                          </p>
                          <p className="font-body text-body-sm text-light-on-surface-variant">
                            {new Date(req.created_at).toLocaleString("id-ID", {
                              day: "numeric",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                            {req.note ? ` · ${req.note}` : ""}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {req.status === "pending" && req.payment_url ? (
                            <button
                              type="button"
                              onClick={() => openPaymentUrl(req.payment_url!)}
                              className="inline-flex items-center gap-1 rounded-full bg-ink text-brand-gold px-2.5 py-1 font-label text-label-sm cursor-pointer"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Bayar
                            </button>
                          ) : null}
                          <span
                            className={`rounded-full px-2.5 py-1 font-label text-label-sm shrink-0 ${
                              req.status === "pending"
                                ? "bg-brand-gold/25 text-light-on-surface"
                                : req.status === "approved"
                                ? "bg-success/15 text-success"
                                : "bg-light-error-container text-light-on-error-container"
                            }`}
                          >
                            {req.status === "pending"
                              ? "Menunggu"
                              : req.status === "approved"
                              ? isMidtrans
                                ? "Berhasil"
                                : "Disetujui"
                              : isMidtrans
                              ? "Gagal"
                              : "Ditolak"}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      </main>

      {modalType ? (
        <div className="fixed inset-0 z-50 bg-ink/50 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-light-surface p-gutter-lg flex flex-col gap-gutter-md shadow-xl max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-md text-light-on-surface">
                {modalType === "topup" ? "Top Up Saldo" : "Tarik Dana"}
              </h2>
              <button
                type="button"
                onClick={() => setModalType(null)}
                aria-label="Tutup"
                className="w-8 h-8 rounded-full bg-light-surface-container-low flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-gutter-xs">
              {PRESETS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setAmountInput(String(amt))}
                  className={`rounded-full py-1.5 font-label text-label-sm border cursor-pointer ${
                    Number(amountInput) === amt
                      ? "bg-ink text-on-ink border-ink"
                      : "bg-light-surface-container-low text-light-on-surface border-light-outline-variant"
                  }`}
                >
                  {formatIDR(amt)}
                </button>
              ))}
            </div>

            <form
              onSubmit={handleTransaction}
              className="flex flex-col gap-gutter-md"
            >
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface">
                  Nominal (Rp)
                </span>
                <input
                  type="number"
                  required
                  min={1000}
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-3 py-2.5 font-body text-body-md tabular-nums focus:border-ink focus:outline-none"
                />
                {modalType === "topup" ? (
                  <span className="font-body text-[11px] text-light-on-surface-variant">
                    {selectedMethod?.provider === "manual"
                      ? "Transfer ke rekening platform terlebih dahulu, lalu lanjutkan top up agar admin memverifikasi saldo."
                      : "Pilih metode pembayaran di bawah untuk melihat rincian biaya & total bayar."}
                  </span>
                ) : null}
              </label>

              {modalType === "topup" && paymentMethods.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  <span className="font-label text-label-sm text-light-on-surface">
                    Metode Pembayaran
                  </span>
                  <div className="grid grid-cols-1 gap-2">
                    {paymentMethods.map((m) => {
                      const active = selectedMethod?.id === m.id;
                      const feeLabel =
                        m.fee_type === "percent"
                          ? `${Number(m.fee_value)}%`
                          : formatIDR(Number(m.fee_value));
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setSelectedMethodId(m.id)}
                          className={`rounded-xl border px-3 py-2.5 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            active
                              ? "border-ink bg-brand-gold/15"
                              : "border-light-outline-variant bg-light-surface-container-low"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="font-label text-label-md text-light-on-surface truncate">
                              {m.name}
                            </p>
                            {m.description ? (
                              <p className="font-body text-[11px] text-light-on-surface-variant truncate">
                                {m.description}
                              </p>
                            ) : null}
                          </div>
                          <span className="font-mono text-[11px] text-light-on-surface-variant shrink-0">
                            Fee {feeLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {modalType === "topup" && parsedAmount > 0 && selectedMethod ? (
                <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-3 flex flex-col gap-1 text-body-sm">
                  <div className="flex justify-between text-light-on-surface-variant">
                    <span>Saldo Masuk</span>
                    <span className="tabular-nums">{formatIDR(parsedAmount)}</span>
                  </div>
                  <div className="flex justify-between text-light-on-surface-variant">
                    <span>
                      Biaya {selectedMethod.provider === "midtrans" ? "Midtrans" : "Admin"} (
                      {selectedMethod.fee_type === "percent"
                        ? `${Number(selectedMethod.fee_value)}%`
                        : "Tetap"}
                      )
                    </span>
                    <span className="tabular-nums">{formatIDR(estimatedFee)}</span>
                  </div>
                  <div className="h-px bg-light-outline-variant my-0.5" />
                  <div className="flex justify-between font-label text-label-md text-light-on-surface">
                    <span>Total Bayar</span>
                    <span className="tabular-nums">{formatIDR(totalPayable)}</span>
                  </div>
                </div>
              ) : null}

              {modalType === "withdraw" ? (
                <div className="flex flex-col gap-gutter-sm rounded-xl bg-light-surface-container-low border border-light-outline-variant p-3">
                  <p className="font-label text-label-sm text-light-on-surface">
                    Rekening / E-Wallet Tujuan
                  </p>
                  <select
                    value={payoutMethod}
                    onChange={(e) => setPayoutMethod(e.target.value)}
                    className="rounded-xl bg-light-surface border border-light-outline-variant px-3 py-2.5 font-body text-body-sm focus:border-ink focus:outline-none"
                  >
                    {PAYOUT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>

                  {payoutMethod === "Lainnya" ? (
                    <input
                      type="text"
                      required
                      value={customPayoutMethod}
                      onChange={(e) => setCustomPayoutMethod(e.target.value)}
                      placeholder="Nama Bank / E-Wallet (mis. Bank Jago)"
                      className="rounded-xl bg-light-surface border border-light-outline-variant px-3 py-2.5 font-body text-body-sm focus:border-ink focus:outline-none"
                    />
                  ) : null}

                  <input
                    type="text"
                    required
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    placeholder="Nomor Rekening / No. HP E-Wallet"
                    className="rounded-xl bg-light-surface border border-light-outline-variant px-3 py-2.5 font-mono text-body-sm focus:border-ink focus:outline-none"
                  />

                  <input
                    type="text"
                    required
                    value={accountHolder}
                    onChange={(e) => setAccountHolder(e.target.value)}
                    placeholder="Nama Pemilik Rekening / E-Wallet"
                    className="rounded-xl bg-light-surface border border-light-outline-variant px-3 py-2.5 font-body text-body-sm focus:border-ink focus:outline-none"
                  />

                  <label className="flex items-start gap-2 pt-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmAccountChecked}
                      onChange={(e) =>
                        setConfirmAccountChecked(e.target.checked)
                      }
                      className="mt-0.5 w-4 h-4 accent-ink shrink-0"
                    />
                    <span className="font-body text-[11px] text-light-on-surface leading-snug">
                      Saya sudah memastikan <strong>nomor rekening / e-wallet</strong>{" "}
                      dan <strong>nama pemilik</strong> di atas sudah benar.
                      Saldo baru dipotong setelah Admin menyelesaikan transfer.
                    </span>
                  </label>
                </div>
              ) : null}

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface">
                  Catatan (Opsional)
                </span>
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder={
                    modalType === "topup"
                      ? "Contoh: Transfer BCA"
                      : "Contoh: Tarik saldo mingguan"
                  }
                  className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-3 py-2.5 font-body text-body-md focus:border-ink focus:outline-none"
                />
              </label>

              <button
                type="submit"
                disabled={
                  submitting ||
                  (modalType === "withdraw" && !confirmAccountChecked)
                }
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-brand-gold text-on-brand-gold py-3 font-label text-label-md cursor-pointer disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : null}
                {submitting
                  ? "Memproses..."
                  : modalType === "topup"
                  ? "Top Up"
                  : "Ajukan Penarikan Saldo"}
              </button>
            </form>
          </div>
        </div>
      ) : null}

      <BottomNav role="driver" />
    </MobileShell>
  );
}

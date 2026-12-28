"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  User,
  Phone,
  AlertCircle,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { MobileShell } from "@/components/ui/MobileShell";
import { NATIVE_AUTH_CALLBACK_URL } from "@/components/capacitor/CapacitorBridge";
import { supabase } from "@/lib/supabase/client";
import { useAuth } from "@/lib/store/auth-context";
import type { Profile } from "@/types/database";

export default function LoginPage() {
  return (
    <Suspense
      fallback={<div className="p-6 text-center text-sm">Memuat halaman...</div>}
    >
      <LoginContent />
    </Suspense>
  );
}

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, profile, loading: authLoading } = useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [showPassword, setShowPassword] = useState(false);

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const redirectByRole = useCallback(
    (p: Profile | null) => {
      const nextPath = searchParams.get("next");
      if (p?.is_admin) {
        router.push("/admin");
      } else if (p?.is_merchant) {
        router.push("/merchant");
      } else if (p?.is_driver) {
        router.push("/driver");
      } else {
        router.push(nextPath && nextPath.startsWith("/") ? nextPath : "/food");
      }
    },
    [router, searchParams]
  );

  useEffect(() => {
    const authErr = searchParams.get("auth_error");
    if (authErr) {
      setErrorMsg(authErr);
      setGoogleLoading(false);
    }
  }, [searchParams]);

  useEffect(() => {
    if (!authLoading && user && profile) {
      redirectByRole(profile);
    }
  }, [authLoading, user, profile, redirectByRole]);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setGoogleLoading(true);
    try {
      if (Capacitor.isNativePlatform()) {
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider: "google",
          options: {
            redirectTo: NATIVE_AUTH_CALLBACK_URL,
            skipBrowserRedirect: true,
          },
        });
        if (error) throw error;
        if (!data?.url) {
          throw new Error("URL login Google tidak tersedia.");
        }

        const finishedHandle = await Browser.addListener("browserFinished", () => {
          setGoogleLoading(false);
          finishedHandle.remove();
        });

        await Browser.open({
          url: data.url,
          presentationStyle: "popover",
        });
        return;
      }

      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/login`,
        },
      });
      if (error) throw error;
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal memulai login dengan Google."
      );
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);

    try {
      if (mode === "login") {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;

        if (data.user) {
          const { data: profileData } = await supabase
            .from("profiles")
            .select("*")
            .eq("id", data.user.id)
            .maybeSingle();

          redirectByRole((profileData as Profile | null) ?? null);
        }
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: fullName.trim(),
              phone: phone.trim(),
            },
          },
        });
        if (error) throw error;

        let profileWarning: string | null = null;

        if (data.user && phone.trim()) {
          const { error: profileErr } = await supabase
            .from("profiles")
            .update({ full_name: fullName.trim(), phone: phone.trim() })
            .eq("id", data.user.id);

          if (profileErr) {
            if ((profileErr as { code?: string }).code === "23505") {
              profileWarning =
                "Pendaftaran berhasil, tetapi nomor HP sudah terdaftar pengguna lain. Ubah nomor di menu Profil setelah masuk.";
            } else {
              profileWarning =
                "Pendaftaran berhasil, tetapi profil belum tersimpan sepenuhnya. Lengkapi di menu Profil.";
            }
          }
        }

        if (profileWarning) {
          setErrorMsg(profileWarning);
          if (data.session) {
            router.push("/profile");
            return;
          }
          setMode("login");
          return;
        }

        if (data.session) {
          router.push("/food");
        } else {
          setSuccessMsg(
            "Pendaftaran berhasil! Cek email Anda untuk verifikasi, lalu masuk kembali."
          );
          setMode("login");
        }
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Terjadi kesalahan saat autentikasi.";
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <MobileShell className="px-page-margin py-gutter-xl justify-between gap-gutter-xl">
      <main className="flex flex-col gap-gutter-xl">
        {/* Brand Header */}
        <header className="flex items-center justify-between pt-gutter-sm">
          <Link href="/" className="flex items-center gap-gutter-sm">
            <img
              src="/brand/kita-pesan-mark.svg"
              alt=""
              className="w-10 h-10 rounded-full"
            />
            <span className="font-headline text-headline-md text-light-on-surface">
              Kita Pesan
            </span>
          </Link>
          <span className="font-label text-label-sm rounded-full bg-light-surface-container-low px-gutter-md py-gutter-xs text-light-on-surface-variant">
            Satu Pintu Login
          </span>
        </header>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1 rounded-full bg-light-surface-container-low p-1 border border-light-outline-variant">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setErrorMsg(null);
            }}
            className={`rounded-full py-2 font-label text-label-md transition-colors cursor-pointer ${
              mode === "login"
                ? "bg-ink text-on-ink"
                : "text-light-on-surface-variant"
            }`}
          >
            Masuk
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setErrorMsg(null);
            }}
            className={`rounded-full py-2 font-label text-label-md transition-colors cursor-pointer ${
              mode === "register"
                ? "bg-ink text-on-ink"
                : "text-light-on-surface-variant"
            }`}
          >
            Daftar Baru
          </button>
        </div>

        {/* Heading */}
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-display-lg-mobile text-light-on-surface text-balance">
            {mode === "login" ? "Selamat Datang Kembali" : "Buat Akun Kita Pesan"}
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            {mode === "login"
              ? "Masuk sebagai Pelanggan, Mitra Warung, Driver, atau Admin."
              : "Daftar gratis untuk mulai memesan atau bergabung sebagai mitra."}
          </p>
        </div>

        {errorMsg ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container p-gutter-md flex items-start gap-gutter-sm text-body-sm">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        {successMsg ? (
          <div className="rounded-xl bg-success/10 text-success p-gutter-md flex items-start gap-gutter-sm text-body-sm">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        ) : null}

        {/* Auth Form */}
        <form className="flex flex-col gap-gutter-md" onSubmit={handleSubmit}>
          {mode === "register" ? (
            <>
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-light-on-surface">
                  Nama Lengkap
                </span>
                <div className="flex items-center gap-gutter-sm rounded-full bg-light-surface-container-low border border-light-outline-variant px-gutter-lg py-gutter-md focus-within:border-ink">
                  <User className="w-4 h-4 text-light-on-surface-variant shrink-0" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Contoh: Raka Pratama"
                    className="w-full bg-transparent border-0 p-0 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none"
                  />
                </div>
              </label>

              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-light-on-surface">
                  Nomor WhatsApp
                </span>
                <div className="flex items-center gap-gutter-sm rounded-full bg-light-surface-container-low border border-light-outline-variant px-gutter-lg py-gutter-md focus-within:border-ink">
                  <Phone className="w-4 h-4 text-light-on-surface-variant shrink-0" />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0812xxxxxxxx"
                    className="w-full bg-transparent border-0 p-0 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none"
                  />
                </div>
              </label>
            </>
          ) : null}

          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface">
              Email
            </span>
            <div className="flex items-center gap-gutter-sm rounded-full bg-light-surface-container-low border border-light-outline-variant px-gutter-lg py-gutter-md focus-within:border-ink">
              <Mail className="w-4 h-4 text-light-on-surface-variant shrink-0" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@contoh.com"
                inputMode="email"
                className="w-full bg-transparent border-0 p-0 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none"
              />
            </div>
          </label>

          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface">
              Kata Sandi
            </span>
            <div className="flex items-center gap-gutter-sm rounded-full bg-light-surface-container-low border border-light-outline-variant px-gutter-lg py-gutter-md focus-within:border-ink">
              <Lock className="w-4 h-4 text-light-on-surface-variant shrink-0" />
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                className="w-full bg-transparent border-0 p-0 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none"
              />
              <button
                type="button"
                aria-label="Tampilkan kata sandi"
                onClick={() => setShowPassword((v) => !v)}
                className="inline-flex items-center justify-center text-light-on-surface-variant hover:text-light-on-surface cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </label>

          <button
            type="submit"
            disabled={submitting || googleLoading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-brand-gold text-on-brand-gold px-gutter-xl py-gutter-lg font-label text-label-lg transition-colors hover:bg-light-secondary-container active:scale-95 disabled:opacity-60 cursor-pointer mt-2"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            <span>
              {submitting
                ? "Memproses..."
                : mode === "login"
                ? "Masuk Sekarang"
                : "Daftar Akun"}
            </span>
          </button>
        </form>

        {/* Divider & Google OAuth */}
        <div className="flex flex-col gap-gutter-md">
          <div className="flex items-center gap-gutter-md">
            <div className="h-px flex-1 bg-light-outline-variant" />
            <span className="font-body text-body-sm text-light-on-surface-variant">
              atau lanjutkan dengan
            </span>
            <div className="h-px flex-1 bg-light-outline-variant" />
          </div>

          <button
            type="button"
            disabled={googleLoading || submitting}
            onClick={handleGoogleSignIn}
            className="w-full inline-flex items-center justify-center gap-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface border border-light-outline-variant px-gutter-lg py-gutter-md font-label text-label-md hover:bg-light-surface-container disabled:opacity-60 cursor-pointer transition-colors"
          >
            {googleLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
            )}
            <span>
              {googleLoading
                ? "Menghubungkan ke Google..."
                : "Masuk / Daftar dengan Google"}
            </span>
          </button>
        </div>
      </main>

      <footer className="text-center pt-gutter-md">
        <p className="font-body text-body-sm text-light-on-surface-variant">
          Ingin bergabung menjadi kurir?{" "}
          <Link
            href="/driver/register"
            className="font-label text-label-md text-light-primary hover:underline"
          >
            Daftar Mitra Driver
          </Link>
        </p>
      </footer>
    </MobileShell>
  );
}

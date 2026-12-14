"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, MessageCircle, Send, Loader2 } from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { useAuth } from "@/lib/store/auth-context";
import {
  createSupportTicket,
  getMySupportTickets,
  type SupportTicketRow,
} from "@/lib/supabase/queries/customer";
import { createWhatsAppLink } from "@/lib/utils/format";

const FAQS = [
  {
    q: "Bagaimana jika pesanan saya terlambat atau salah menu?",
    a: "Anda dapat langsung menghubungi driver atau warung melalui tombol WhatsApp di halaman Lacak Pesanan, atau kirim tiket bantuan di bawah ini.",
  },
  {
    q: "Apakah bisa memesan dari dua warung berbeda sekaligus?",
    a: "Saat ini satu pesanan hanya berlaku untuk satu cabang warung agar pengantaran lebih cepat dan ongkir tetap hemat.",
  },
];

export default function HelpCenterPage() {
  const { user } = useAuth();
  const [message, setMessage] = useState("");
  const [tickets, setTickets] = useState<SupportTicketRow[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    getMySupportTickets(user.id)
      .then(setTickets)
      .catch(() => {});
  }, [user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !message.trim()) return;
    setSubmitting(true);
    setErrorMsg(null);
    setSent(false);
    try {
      const created = await createSupportTicket(user.id, message);
      setTickets((prev) => [created, ...prev]);
      setMessage("");
      setSent(true);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengirim tiket bantuan."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <MobileShell className="pb-12">
      <header className="px-page-margin py-gutter-lg border-b border-light-outline-variant flex items-center gap-gutter-md bg-light-surface sticky top-0 z-10">
        <Link
          href="/profile"
          aria-label="Kembali"
          className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-on-surface"
        >
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <h1 className="font-headline text-headline-md text-light-on-surface">
          Pusat Bantuan
        </h1>
      </header>

      <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-xl">
        <section className="flex flex-col gap-gutter-sm">
          <h2 className="font-headline text-title-md text-light-on-surface">
            Pertanyaan Umum
          </h2>
          {FAQS.map((faq) => (
            <div
              key={faq.q}
              className="rounded-xl bg-light-surface-container-low p-gutter-md flex flex-col gap-1"
            >
              <p className="font-label text-label-md text-light-on-surface">
                {faq.q}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {faq.a}
              </p>
            </div>
          ))}
        </section>

        <section className="rounded-xl bg-light-surface-container-low p-gutter-lg flex flex-col gap-gutter-md border border-light-outline-variant">
          <h2 className="font-headline text-title-md text-light-on-surface">
            Kirim Tiket Komplain
          </h2>
          {errorMsg ? (
            <div className="rounded-xl bg-light-error-container text-light-on-error-container px-3 py-2 font-body text-body-sm">
              {errorMsg}
            </div>
          ) : null}
          {sent ? (
            <div className="rounded-xl bg-success/15 text-success px-3 py-2 font-body text-body-sm">
              Tiket bantuan berhasil dikirim. Tim kami akan segera menindaklanjuti.
            </div>
          ) : null}
          <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-md">
            <textarea
              rows={4}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Ceritakan kendala pesanan atau akun Anda..."
              className="w-full rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-gutter-md font-body text-body-md focus:border-ink focus:outline-none"
            />
            <button
              type="submit"
              disabled={!user || submitting}
              className="inline-flex items-center justify-center gap-gutter-sm rounded-full bg-brand-gold text-on-brand-gold py-gutter-md font-label text-label-lg cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              {user ? "Kirim Laporan" : "Masuk untuk Kirim Laporan"}
            </button>
          </form>
          <a
            href={createWhatsAppLink(
              "081200001111",
              "Halo CS Kita Pesan, saya butuh bantuan terkait pesanan."
            )}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center gap-gutter-sm rounded-full bg-success text-on-success py-gutter-md font-label text-label-md"
          >
            <MessageCircle className="w-4 h-4" />
            Hubungi CS via WhatsApp
          </a>
        </section>

        {tickets.length > 0 ? (
          <section className="flex flex-col gap-gutter-sm">
            <h2 className="font-headline text-title-md text-light-on-surface">
              Tiket Saya
            </h2>
            {tickets.map((t) => (
              <div
                key={t.id}
                className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex flex-col gap-1"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-mono-sm text-light-on-surface-variant">
                    {new Date(t.created_at).toLocaleDateString("id-ID")}
                  </span>
                  <span className="rounded-full bg-brand-gold/20 text-light-on-surface px-2.5 py-0.5 font-label text-label-sm">
                    {t.status === "resolved" ? "Selesai" : "Diproses"}
                  </span>
                </div>
                <p className="font-body text-body-sm text-light-on-surface">
                  {t.message}
                </p>
              </div>
            ))}
          </section>
        ) : null}
      </main>
    </MobileShell>
  );
}

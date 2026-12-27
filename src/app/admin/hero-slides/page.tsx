"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Trash2,
  Upload,
} from "lucide-react";
import { AdminLayout, useAdminReady } from "@/components/admin/AdminLayout";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import {
  createHeroSlide,
  deleteHeroSlide,
  getHeroSlides,
  updateHeroSlide,
  uploadHeroImage,
} from "@/lib/supabase/queries/admin";
import type { HeroSlide } from "@/types/database";

function isValidSlideLink(raw: string): boolean {
  const val = raw.trim();
  if (!val) return true;
  if (val.startsWith("/") && !val.startsWith("//")) return true;
  try {
    const parsed = new URL(val);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export default function AdminHeroSlidesPage() {
  const adminReady = useAdminReady();
  const [slides, setSlides] = useState<HeroSlide[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [file, setFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editLinkUrl, setEditLinkUrl] = useState("");
  const [editSort, setEditSort] = useState("0");

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      setSlides(await getHeroSlides());
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal memuat hero slider."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!adminReady) return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const data = await getHeroSlides();
        if (!cancelled) setSlides(data);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : "Gagal memuat hero slider."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [adminReady]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !file) {
      setErrorMsg("Nama dan gambar wajib diisi.");
      return;
    }
    if (!isValidSlideLink(linkUrl)) {
      setErrorMsg(
        "Link tujuan harus berupa path internal (diawali /) atau URL http(s):// yang valid."
      );
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const imageUrl = await uploadHeroImage(file);
      await createHeroSlide({
        name: name.trim(),
        image_url: imageUrl,
        link_url: linkUrl.trim() || null,
        sort_order: Number(sortOrder) || 0,
        is_active: true,
      });
      setName("");
      setLinkUrl("");
      setSortOrder("0");
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setInfoMsg("Slide berhasil ditambahkan.");
      await load();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal menambahkan slide."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (slide: HeroSlide) => {
    setBusyId(slide.id);
    setErrorMsg(null);
    try {
      await updateHeroSlide(slide.id, { is_active: !slide.is_active });
      await load();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengubah status slide."
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleStartEdit = (slide: HeroSlide) => {
    setEditingId(slide.id);
    setEditName(slide.name);
    setEditLinkUrl(slide.link_url ?? "");
    setEditSort(String(slide.sort_order));
  };

  const handleSaveEdit = async (slide: HeroSlide) => {
    if (!isValidSlideLink(editLinkUrl)) {
      setErrorMsg(
        "Link tujuan harus berupa path internal (diawali /) atau URL http(s):// yang valid."
      );
      return;
    }
    setBusyId(slide.id);
    setErrorMsg(null);
    try {
      await updateHeroSlide(slide.id, {
        name: editName.trim() || slide.name,
        link_url: editLinkUrl.trim() || null,
        sort_order: Number(editSort) || 0,
      });
      setEditingId(null);
      await load();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal menyimpan slide."
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= slides.length) return;

    const current = slides[index];
    setBusyId(current.id);
    setErrorMsg(null);
    try {
      const reordered = [...slides];
      const [moved] = reordered.splice(index, 1);
      reordered.splice(targetIndex, 0, moved);

      await Promise.all(
        reordered.map((item, idx) =>
          item.sort_order !== idx
            ? updateHeroSlide(item.id, { sort_order: idx })
            : Promise.resolve(item)
        )
      );
      await load();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengubah urutan slide."
      );
    } finally {
      setBusyId(null);
    }
  };

  const [deleteTarget, setDeleteTarget] = useState<HeroSlide | null>(null);

  const handleDelete = (slide: HeroSlide) => {
    setDeleteTarget(slide);
  };

  const executeDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    setErrorMsg(null);
    try {
      await deleteHeroSlide(deleteTarget.id, deleteTarget.image_url);
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menghapus slide.");
      setDeleteTarget(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AdminLayout
      title="Hero Beranda"
      subtitle="Kelola slider banner di halaman utama customer. Urutan kecil tampil lebih dulu."
    >
      {errorMsg ? (
        <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 text-sm">
          {errorMsg}
        </div>
      ) : null}

      {infoMsg ? (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          {infoMsg}
        </div>
      ) : null}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <form
          onSubmit={handleCreate}
          className="rounded-2xl bg-white border border-slate-200 p-6 flex flex-col gap-4 h-fit xl:order-2"
        >
          <h2 className="text-base font-bold text-slate-900">Tambah Slide</h2>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-slate-700">Nama</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Promo Akhir Pekan"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-slate-700">
              Link Tujuan (opsional)
            </span>
            <input
              type="text"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="/profile/vouchers atau https://..."
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-slate-700">Urutan</span>
            <input
              type="number"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-slate-700">
              Gambar Banner
            </span>
            <span className="inline-flex items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-600 cursor-pointer hover:bg-slate-50">
              <ImagePlus className="w-4 h-4" />
              {file ? file.name : "Pilih gambar (maks 500 KB setelah kompres)"}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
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
              <Upload className="w-4 h-4" />
            )}
            {saving ? "Mengunggah..." : "Tambah Slide"}
          </button>
        </form>

        <section className="xl:col-span-2 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              Daftar Slide ({slides.length})
            </h2>
            <button
              type="button"
              onClick={load}
              className="text-xs font-semibold text-slate-500 hover:text-slate-700 cursor-pointer"
            >
              Muat ulang
            </button>
          </div>

          {loading ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-12 flex items-center justify-center gap-2 text-slate-500 text-sm">
              <Loader2 className="w-5 h-5 animate-spin text-orange-500" />
              Memuat slide...
            </div>
          ) : slides.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-12 text-center text-sm text-slate-500">
              Belum ada slide. Tambahkan banner pertama untuk ditampilkan di
              beranda.
            </div>
          ) : (
            slides.map((slide, index) => (
              <div
                key={slide.id}
                className="rounded-2xl bg-white border border-slate-200 p-3 flex flex-col sm:flex-row gap-4"
              >
                <img
                  src={slide.image_url}
                  alt={slide.name}
                  className="w-full sm:w-40 h-24 object-cover rounded-xl border border-slate-200 shrink-0"
                />

                <div className="flex-1 flex flex-col gap-2 min-w-0">
                  {editingId === slide.id ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder="Nama slide"
                        className="flex-1 min-w-40 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm"
                      />
                      <input
                        type="text"
                        value={editLinkUrl}
                        onChange={(e) => setEditLinkUrl(e.target.value)}
                        placeholder="/profile/vouchers atau https://..."
                        className="flex-1 min-w-44 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm"
                      />
                      <input
                        type="number"
                        value={editSort}
                        onChange={(e) => setEditSort(e.target.value)}
                        className="w-20 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm tabular-nums"
                      />
                      <button
                        type="button"
                        disabled={busyId === slide.id}
                        onClick={() => handleSaveEdit(slide)}
                        className="rounded-lg bg-slate-900 text-white px-3 py-1.5 text-xs font-semibold disabled:opacity-60 cursor-pointer"
                      >
                        Simpan
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {slide.name}
                      </p>
                      <p className="text-xs text-slate-500">
                        Urutan {slide.sort_order}
                        {slide.link_url ? ` · ${slide.link_url}` : ""}
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 mt-auto">
                    <button
                      type="button"
                      disabled={busyId === slide.id}
                      onClick={() => handleToggle(slide)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold cursor-pointer disabled:opacity-60 ${
                        slide.is_active
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {slide.is_active ? "Aktif" : "Nonaktif"}
                    </button>

                    <button
                      type="button"
                      disabled={index === 0 || busyId === slide.id}
                      onClick={() => handleMove(index, -1)}
                      className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                      Naik
                    </button>

                    <button
                      type="button"
                      disabled={
                        index === slides.length - 1 || busyId === slide.id
                      }
                      onClick={() => handleMove(index, 1)}
                      className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                      Turun
                    </button>

                    {editingId !== slide.id ? (
                      <button
                        type="button"
                        onClick={() => handleStartEdit(slide)}
                        className="rounded-full border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        Edit
                      </button>
                    ) : null}

                    <button
                      type="button"
                      disabled={busyId === slide.id}
                      onClick={() => handleDelete(slide)}
                      className="inline-flex items-center gap-1 rounded-full border border-rose-200 px-3 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-60 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Hapus
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </section>
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Slide Hero?"
        description={
          deleteTarget
            ? `Hapus banner slide "${deleteTarget.name}" dari beranda aplikasi?`
            : ""
        }
        confirmLabel="Ya, Hapus"
        tone="danger"
        loading={Boolean(deleteTarget && busyId === deleteTarget.id)}
        onConfirm={executeDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </AdminLayout>
  );
}

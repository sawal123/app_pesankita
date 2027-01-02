"use client";

import Image from "next/image";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Camera, Loader2, Plus, Save } from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { MerchantStateGate } from "@/components/merchant/MerchantStateGate";
import { validateMenu, merchantError } from "@/lib/utils/merchant";
import { useMountedCheck } from "@/lib/store/use-mounted-check";
import { useMerchantContext } from "@/lib/store/use-merchant-context";
import {
  createMenu,
  createMerchantCategory,
  DEFAULT_MENU_CATEGORIES,
  getMerchantCategories,
  uploadMenuImage,
} from "@/lib/supabase/queries/merchant";

export default function NewMenuPage() {
  const router = useRouter();
  const isMounted = useMountedCheck();
  const {
    user,
    loading: ctxLoading,
    error: ctxError,
    activeMerchant,
    activeBranch,
    reloadMerchants,
  } = useMerchantContext();

  const merchantId = activeMerchant?.id;

  const [categoryOptions, setCategoryOptions] = useState<string[]>(
    DEFAULT_MENU_CATEGORIES
  );
  const [addingCat, setAddingCat] = useState(false);
  const [newCatInput, setNewCatInput] = useState("");
  const [savingCat, setSavingCat] = useState(false);

  const [name, setName] = useState("");
  const [category, setCategory] = useState(DEFAULT_MENU_CATEGORIES[0]);
  const [price, setPrice] = useState("");
  const [description, setDescription] = useState("");
  const [isAvailable, setIsAvailable] = useState(true);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!merchantId) return;
    let active = true;
    getMerchantCategories(merchantId)
      .then((list) => {
        if (!active || list.length === 0) return;
        const names = list.map((c) => c.name);
        setCategoryOptions(names);
        setCategory((prev) => (names.includes(prev) ? prev : names[0]));
      })
      .catch((err) => { if (active) setErrorMsg(merchantError(err, "Gagal memuat kategori.")); });
    return () => {
      active = false;
    };
  }, [merchantId]);

  const handleQuickAddCategory = async () => {
    if (!activeMerchant || !newCatInput.trim()) return;
    setSavingCat(true);
    setErrorMsg(null);
    try {
      const created = await createMerchantCategory(
        activeMerchant.id,
        newCatInput.trim(),
        categoryOptions.length
      );
      setCategoryOptions((prev) =>
        prev.includes(created.name) ? prev : [...prev, created.name]
      );
      setCategory(created.name);
      setNewCatInput("");
      setAddingCat(false);
    } catch (err) {
      setErrorMsg(
        merchantError(err, "Gagal menambah kategori.")
      );
    } finally {
      setSavingCat(false);
    }
  };

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPhotoFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBranch) return;

    const numericPrice = Number(price);
    if (!price.trim() || !Number.isSafeInteger(numericPrice) || numericPrice < 0) {
      setErrorMsg("Isi harga dalam rupiah utuh, minimal Rp0.");
      return;
    }

    try { validateMenu({ name, category, price: numericPrice }); }
    catch (err) { setErrorMsg(merchantError(err, "Data menu tidak valid.")); return; }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      let imageUrl: string | null = null;
      if (photoFile) {
        imageUrl = await uploadMenuImage(activeBranch.id, photoFile);
      }

      if (!isMounted()) return;
      await createMenu({
        branch_id: activeBranch.id,
        name,
        category,
        price: numericPrice,
        description,
        image_url: imageUrl,
        is_available: isAvailable,
      });

      if (isMounted()) router.push("/merchant/menus");
    } catch (err) {
      setErrorMsg(
        merchantError(err, "Gagal menyimpan menu baru.")
      );
      setSubmitting(false);
    }
  };

  if (ctxLoading || ctxError || !user || !activeBranch) {
    return (
      <MerchantStateGate
        loading={ctxLoading}
        isAuthenticated={Boolean(user)}
        hasBranch={Boolean(activeBranch)}
        error={ctxError}
        onRetry={reloadMerchants}
        showNav={false}
      />
    );
  }

  return (
    <MobileShell className="pb-12">
      <header className="px-page-margin py-gutter-lg border-b border-light-outline-variant flex items-center gap-gutter-md bg-light-surface sticky top-0 z-10">
        <Link
          href="/merchant/menus"
          aria-label="Kembali"
          className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-on-surface"
        >
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <h1 className="font-headline text-headline-md text-light-on-surface">
          Tambah Menu Baru
        </h1>
      </header>

      <main className="px-page-margin py-gutter-lg">
        <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-lg">
          {errorMsg ? (
            <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">
              {errorMsg}
            </div>
          ) : null}

          {/* Photo Upload */}
          <label className="rounded-xl border-2 border-dashed border-light-outline-variant bg-light-surface-container-low p-gutter-lg flex flex-col items-center justify-center gap-gutter-sm text-center cursor-pointer overflow-hidden">
            <input
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="sr-only"
            />
            {previewUrl ? (
              <div className="w-full flex flex-col items-center gap-gutter-sm">
                <Image width={400} height={176}
                  src={previewUrl}
                  alt="Preview menu"
                  className="w-full h-44 object-cover rounded-lg"
                />
                <span className="font-label text-label-sm text-light-primary">
                  Ketuk untuk ganti foto
                </span>
              </div>
            ) : (
              <>
                <span className="w-12 h-12 rounded-full bg-brand-gold text-on-brand-gold flex items-center justify-center">
                  <Camera className="w-6 h-6" />
                </span>
                <p className="font-label text-label-md text-light-on-surface">
                  Unggah Foto Menu
                </p>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Otomatis dikompres di browser maks. 500 KB
                </p>
              </>
            )}
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-light-on-surface">
              Nama Menu
            </span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Ayam Geprek Sambal Matah"
              className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-gutter-md font-body text-body-md focus:border-ink focus:outline-none"
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-md text-light-on-surface">
                Kategori
              </span>
              <button
                type="button"
                onClick={() => setAddingCat((v) => !v)}
                className="inline-flex items-center gap-1 font-label text-label-sm text-light-primary cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {addingCat ? "Batal" : "Kategori Baru"}
              </button>
            </div>
            {addingCat ? (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newCatInput}
                  onChange={(e) => setNewCatInput(e.target.value)}
                  placeholder="Contoh: Kopi Susu, Paket Hemat..."
                  className="flex-1 min-w-0 rounded-xl bg-light-surface-container-low border border-ink px-gutter-md py-2.5 font-body text-body-sm focus:outline-none"
                />
                <button
                  type="button"
                  disabled={savingCat || !newCatInput.trim()}
                  onClick={handleQuickAddCategory}
                  className="rounded-xl bg-brand-gold text-on-brand-gold px-3.5 py-2.5 font-label text-label-sm cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {savingCat ? "..." : "Simpan"}
                </button>
              </div>
            ) : null}
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-gutter-md font-body text-body-md focus:border-ink focus:outline-none"
            >
              {categoryOptions.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-light-on-surface">
              Harga (Rp)
            </span>
            <input
              type="number"
              required
              min={0}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="25000"
              className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-gutter-md font-body text-body-md tabular-nums focus:border-ink focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-light-on-surface">
              Deskripsi Menu
            </span>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Jelaskan komposisi atau porsi menu..."
              className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md font-body text-body-md focus:border-ink focus:outline-none"
            />
          </label>

          <label className="flex items-center justify-between rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-gutter-md cursor-pointer">
            <span className="font-label text-label-md text-light-on-surface">
              Langsung Tersedia (Stok Ada)
            </span>
            <input
              type="checkbox"
              checked={isAvailable}
              onChange={(e) => setIsAvailable(e.target.checked)}
              className="w-5 h-5 accent-ink"
            />
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-gutter-sm rounded-full bg-brand-gold text-on-brand-gold py-gutter-md font-label text-label-lg cursor-pointer disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            {submitting ? "Menyimpan..." : "Simpan Menu"}
          </button>
        </form>
      </main>
    </MobileShell>
  );
}

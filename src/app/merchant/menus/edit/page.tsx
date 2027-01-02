"use client";

import Image from "next/image";
import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Camera, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { MobileShell } from "@/components/ui/MobileShell";
import { MerchantStateGate } from "@/components/merchant/MerchantStateGate";
import { validateMenu, merchantError } from "@/lib/utils/merchant";
import { useMountedCheck } from "@/lib/store/use-mounted-check";
import { useMerchantContext } from "@/lib/store/use-merchant-context";
import {
  createMerchantCategory,
  DEFAULT_MENU_CATEGORIES,
  deleteMenu,
  getMenuById,
  getMerchantCategories,
  updateMenu,
  uploadMenuImage,
} from "@/lib/supabase/queries/merchant";

function EditMenuContent({ menuId }: { menuId: string }) {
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
  const branchId = activeBranch?.id;

  const [categoryOptions, setCategoryOptions] = useState<string[]>(
    DEFAULT_MENU_CATEGORIES
  );
  const [addingCat, setAddingCat] = useState(false);
  const [newCatInput, setNewCatInput] = useState("");
  const [savingCat, setSavingCat] = useState(false);

  const [loadingMenu, setLoadingMenu] = useState(true);
  const [loadedMenu, setLoadedMenu] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [notFound, setNotFound] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState(DEFAULT_MENU_CATEGORIES[0]);
  const [price, setPrice] = useState("");
  const [description, setDescription] = useState("");
  const [isAvailable, setIsAvailable] = useState(true);
  const [currentImageUrl, setCurrentImageUrl] = useState<string | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!merchantId) return;
    let active = true;
    getMerchantCategories(merchantId)
      .then((list) => {
        if (!active || list.length === 0) return;
        setCategoryOptions(list.map((c) => c.name));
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

  useEffect(() => {
    if (!menuId || !branchId) return;
    let active = true;

    async function load() {
      try {
        const menu = await getMenuById(menuId, branchId!);
        if (!active) return;
        if (!menu) {
          setNotFound(true);
          return;
        }
        setName(menu.name);
        setCategory(menu.category);
        setPrice(String(menu.price));
        setDescription(menu.description ?? "");
        setIsAvailable(menu.is_available);
        setCurrentImageUrl(menu.image_url);
        setLoadedMenu(true);
      } catch (err) {
        if (!active) return;
        setErrorMsg(
          merchantError(err, "Gagal memuat detail menu.")
        );
      } finally {
        if (active) setLoadingMenu(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [menuId, branchId, loadAttempt]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPhotoFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!menuId || !activeBranch || !loadedMenu || submitting) return;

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
      let imageUrl = currentImageUrl;
      if (photoFile) {
        imageUrl = await uploadMenuImage(activeBranch.id, photoFile);
      }

      if (!isMounted()) return;
      await updateMenu(menuId, activeBranch.id, {
        name: name.trim(),
        category,
        price: numericPrice,
        description: description.trim() || null,
        image_url: imageUrl,
        is_available: isAvailable,
      });

      if (isMounted()) router.push("/merchant/menus");
    } catch (err) {
      setErrorMsg(
        merchantError(err, "Gagal menyimpan perubahan menu.")
      );
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!menuId) return;
    setDeleting(true);
    setErrorMsg(null);
    try {
      await deleteMenu(menuId, activeBranch!.id);
      if (isMounted()) router.push("/merchant/menus");
    } catch (err) {
      setErrorMsg(
        merchantError(err, "Gagal menghapus menu.")
      );
      setDeleting(false);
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

  if (loadingMenu && menuId) {
    return (
      <MobileShell className="items-center justify-center px-page-margin">
        <div className="flex items-center gap-2 text-light-on-surface-variant font-body text-body-sm">
          <Loader2 className="w-5 h-5 animate-spin text-brand-gold" />
          <span>Memuat detail menu...</span>
        </div>
      </MobileShell>
    );
  }

  if (notFound || !menuId) {
    return (
      <MobileShell className="items-center justify-center px-page-margin gap-gutter-md text-center">
        <p className="font-headline text-headline-md text-light-on-surface">
          Menu Tidak Ditemukan
        </p>
        <Link
          href="/merchant/menus"
          className="rounded-full bg-ink text-on-ink px-gutter-lg py-2 font-label text-label-md"
        >
          Kembali ke Daftar Menu
        </Link>
      </MobileShell>
    );
  }

  if (!loadedMenu) {
    return <MerchantStateGate
      loading={false} isAuthenticated={Boolean(user)} hasBranch={true}
      error={errorMsg ?? "Detail menu belum dapat dimuat."} showNav={false}
      onRetry={() => {
        setLoadingMenu(true);
        setErrorMsg(null);
        setLoadAttempt((attempt) => attempt + 1);
      }}
    />;
  }

  const displayImage = previewUrl || currentImageUrl;

  return (
    <MobileShell className="pb-12">
      <header className="px-page-margin py-gutter-lg border-b border-light-outline-variant flex items-center justify-between bg-light-surface sticky top-0 z-10">
        <div className="flex items-center gap-gutter-md">
          <Link
            href="/merchant/menus"
            aria-label="Kembali"
            className="w-10 h-10 rounded-full bg-light-surface-container-low flex items-center justify-center text-light-on-surface"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <h1 className="font-headline text-headline-md text-light-on-surface">
            Edit Menu
          </h1>
        </div>
        <button
          type="button"
          disabled={deleting}
          onClick={() => setConfirmDelete((v) => !v)}
          aria-label="Hapus menu"
          className="w-10 h-10 rounded-full bg-light-error-container text-light-on-error-container flex items-center justify-center cursor-pointer disabled:opacity-50"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </header>

      <main className="px-page-margin py-gutter-lg flex flex-col gap-gutter-lg">
        {confirmDelete ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container p-gutter-md flex flex-col gap-gutter-sm">
            <p className="font-label text-label-md">
              Yakin ingin menghapus menu &ldquo;{name}&rdquo;?
            </p>
            <div className="flex items-center gap-gutter-sm">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-full bg-light-surface px-4 py-1.5 font-label text-label-sm text-light-on-surface cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDelete}
                className="rounded-full bg-ink text-on-ink px-4 py-1.5 font-label text-label-sm cursor-pointer disabled:opacity-60"
              >
                {deleting ? "Menghapus..." : "Ya, Hapus"}
              </button>
            </div>
          </div>
        ) : null}

        {errorMsg ? (
          <div className="rounded-xl bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">
            {errorMsg}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-lg">
          <label className="relative rounded-xl overflow-hidden border border-light-outline-variant bg-light-surface-container-low cursor-pointer block">
            <input
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="sr-only"
            />
            {displayImage ? (
              <div className="relative">
                <Image width={400} height={176}
                  src={displayImage}
                  alt={name}
                  className="w-full h-44 object-cover"
                />
                <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-ink/85 text-on-ink px-3 py-1.5 font-label text-label-sm">
                  <Camera className="w-3.5 h-3.5" />
                  Ganti Foto
                </span>
              </div>
            ) : (
              <div className="p-gutter-xl flex flex-col items-center justify-center gap-2 text-center">
                <Camera className="w-6 h-6 text-light-on-surface-variant" />
                <span className="font-label text-label-sm text-light-on-surface">
                  Unggah Foto Menu
                </span>
              </div>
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
              {!categoryOptions.includes(category) ? (
                <option value={category}>{category}</option>
              ) : null}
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
              className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-gutter-md font-body text-body-md tabular-nums focus:border-ink focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-light-on-surface">
              Deskripsi
            </span>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="rounded-xl bg-light-surface-container-low border border-light-outline-variant p-gutter-md font-body text-body-md focus:border-ink focus:outline-none"
            />
          </label>

          <label className="flex items-center justify-between rounded-xl bg-light-surface-container-low border border-light-outline-variant px-gutter-md py-gutter-md cursor-pointer">
            <span className="font-label text-label-md text-light-on-surface">
              Menu Tersedia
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
            {submitting ? "Menyimpan..." : "Simpan Perubahan"}
          </button>
        </form>
      </main>
    </MobileShell>
  );
}

function MenuEditorRoute() {
  const menuId = useSearchParams().get("id") ?? "";
  return <EditMenuContent key={menuId} menuId={menuId} />;
}

export default function EditMenuPage() {
  return (
    <Suspense
      fallback={<div className="p-6 text-center text-sm">Memuat...</div>}
    >
      <MenuEditorRoute />
    </Suspense>
  );
}

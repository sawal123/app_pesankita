import type { Menu, MerchantPromo, OrderItem } from "@/types/database";

export function merchantItemChoice(item: Pick<OrderItem, "selected_options">): string {
  const choice = item.selected_options?.spice_level;
  return typeof choice === "string" ? choice.trim() : "";
}

export function merchantReceiptItemName(item: Pick<OrderItem, "menu_name_snapshot" | "selected_options" | "item_note">) {
  const choice = merchantItemChoice(item);
  return `${item.menu_name_snapshot}${choice ? ` (${choice})` : ""}${item.item_note ? ` · ${item.item_note}` : ""}`;
}

export function merchantError(error: unknown, fallback: string): string {
  return typeof error === "object" && error !== null && "message" in error &&
    typeof error.message === "string" ? error.message : fallback;
}

export function validateMenu(input: Partial<Pick<Menu, "name" | "category" | "price">>) {
  if (input.name !== undefined && !input.name.trim()) throw new Error("Nama menu wajib diisi.");
  if (input.category !== undefined && !input.category.trim()) throw new Error("Kategori wajib diisi.");
  if (input.price !== undefined && (!Number.isSafeInteger(input.price) || input.price < 0)) {
    throw new Error("Harga harus berupa rupiah utuh, minimal Rp0.");
  }
}

export function validatePromo(input: Partial<MerchantPromo>) {
  if (input.title !== undefined && !input.title.trim()) throw new Error("Judul promo wajib diisi.");
  if (input.min_order_amount !== undefined && (!Number.isSafeInteger(input.min_order_amount) || input.min_order_amount < 0)) {
    throw new Error("Minimum belanja harus berupa rupiah utuh, minimal Rp0.");
  }
  if (input.discount_value !== undefined && (!Number.isFinite(input.discount_value) || input.discount_value < 0)) {
    throw new Error("Nilai diskon tidak valid.");
  }
  if (input.discount_type === "percent" && (input.discount_value ?? 0) > 100) {
    throw new Error("Diskon persentase maksimal 100%.");
  }
  if (input.discount_type === "fixed" && input.discount_value !== undefined && !Number.isSafeInteger(input.discount_value)) {
    throw new Error("Nominal diskon harus berupa rupiah utuh.");
  }
}

export function imageExtension(type: string) {
  const extensions: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
  if (!extensions[type]) throw new Error("Gunakan gambar JPG, PNG, atau WebP.");
  return extensions[type];
}

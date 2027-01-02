import { supabase } from "@/lib/supabase/client";
import { imageExtension, validateMenu, validatePromo } from "@/lib/utils/merchant";
import { compressImage } from "@/lib/utils/image";
import type {
  Menu,
  Merchant,
  MerchantBranch,
  MerchantCategory,
  MerchantPromo,
  Order,
  OrderItem,
  PromoDiscountType,
} from "@/types/database";

export const DEFAULT_MENU_CATEGORIES = [
  "Nasi & Ayam",
  "Bakmi",
  "Minuman",
  "Camilan",
  "Aneka Sambal",
  "Lainnya",
];

export interface MerchantWithBranches extends Merchant {
  merchant_branches: MerchantBranch[];
}

export interface MerchantOrderRow extends Order {
  order_items: OrderItem[];
  customer: { full_name: string; phone: string | null } | null;
  driver: {
    id: string;
    plate_number: string;
    vehicle_brand?: string | null;
    profiles: { full_name: string; phone: string | null } | null;
  } | null;
}

export interface MerchantTodayStats {
  todaySales: number;
  yesterdaySales: number;
  growthPercent: number | null;
  todayOrderCount: number;
  activeOrderCount: number;
  completedTodayCount: number;
}

export interface MerchantReportData {
  totalRevenue: number;
  prevRevenue: number;
  growthPercent: number | null;
  completedCount: number;
  topMenus: { name: string; sold: number; revenue: number }[];
}

export async function getOwnerMerchants(): Promise<MerchantWithBranches[]> {
  const { data, error } = await supabase.rpc("merchant_get_context");
  if (error) throw error;
  return (data ?? []) as MerchantWithBranches[];
}

export async function toggleBranchOpen(branchId: string, isOpen: boolean) {
  const { error } = await supabase
    .from("merchant_branches")
    .update({ is_open: isOpen })
    .eq("id", branchId).select("id").single();

  if (error) throw error;
}

export async function updateMyMerchantProfile(
  merchantId: string,
  payload: Partial<
    Pick<Merchant, "name" | "description" | "logo_url" | "banner_url">
  >
): Promise<Merchant> {
  const { data, error } = await supabase
    .from("merchants")
    .update(payload)
    .eq("id", merchantId)
    .select("*")
    .single();

  if (error) throw error;
  return data as Merchant;
}

export async function updateMyBranchProfile(
  branchId: string,
  payload: Partial<
    Pick<
      MerchantBranch,
      | "branch_name"
      | "phone_wa"
      | "lat"
      | "lng"
      | "address_text"
      | "district"
      | "open_time"
      | "close_time"
      | "is_open"
    >
  >
): Promise<MerchantBranch> {
  const { data, error } = await supabase
    .from("merchant_branches")
    .update(payload)
    .eq("id", branchId)
    .select("*")
    .single();

  if (error) throw error;
  return data as MerchantBranch;
}

export async function uploadMerchantAsset(
  file: File,
  merchantId: string,
  kind: "banner" | "logo"
): Promise<string> {
  imageExtension(file.type);
  const compressed = await compressImage(file, 500, 1440);
  const path = `merchants/${merchantId}/${kind}-${crypto.randomUUID()}.${imageExtension(compressed.type)}`;

  const { error: uploadError } = await supabase.storage
    .from("menu-images")
    .upload(path, compressed, {
      contentType: compressed.type,
      upsert: false,
    });

  if (uploadError) throw uploadError;

  const { data } = supabase.storage.from("menu-images").getPublicUrl(path);
  return data.publicUrl;
}

export async function getMerchantOrders(branchId: string): Promise<MerchantOrderRow[]> {
  const { data, error } = await supabase.rpc("merchant_get_orders", { p_branch_id: branchId, p_history_limit: 50 });
  if (error) throw error;
  return (data ?? []) as MerchantOrderRow[];
}

export async function updateMerchantOrderStatus(
  orderId: string,
  status: "cooking" | "ready" | "cancelled",
  cancelReason?: string
) {
  const { error } = await supabase.rpc("update_merchant_order_status", {
    p_order_id: orderId,
    p_status: status,
    p_cancel_reason: cancelReason ?? null,
  });

  if (error) throw error;
}

export async function getMerchantTodayStats(branchId: string): Promise<MerchantTodayStats> {
  const { data, error } = await supabase.rpc("merchant_get_dashboard_stats", { p_branch_id: branchId });
  if (error) throw error;
  return data as MerchantTodayStats;
}

export async function getBranchMenus(branchId: string): Promise<Menu[]> {
  const { data, error } = await supabase
    .from("menus")
    .select("*")
    .eq("branch_id", branchId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as Menu[];
}

export async function getMenuById(menuId: string, branchId: string): Promise<Menu | null> {
  const { data, error } = await supabase
    .from("menus")
    .select("*")
    .eq("id", menuId)
    .eq("branch_id", branchId)
    .maybeSingle();

  if (error) throw error;
  return (data as Menu | null) ?? null;
}

export async function getBranchMenuSoldCounts(branchId: string): Promise<Record<string, number>> {
  const { data, error } = await supabase.rpc("merchant_get_menu_sold_counts", { p_branch_id: branchId });
  if (error) throw error;
  return (data ?? {}) as Record<string, number>;
}

export async function createMenu(input: {
  branch_id: string;
  category: string;
  name: string;
  description?: string | null;
  price: number;
  image_url?: string | null;
  is_available?: boolean;
}): Promise<Menu> {
  validateMenu(input);
  const { data, error } = await supabase
    .from("menus")
    .insert({
      branch_id: input.branch_id,
      category: input.category,
      name: input.name,
      description: input.description ?? null,
      price: input.price,
      image_url: input.image_url ?? null,
      is_available: input.is_available ?? true,
    })
    .select("*")
    .single();

  if (error) throw error;
  return data as Menu;
}

export async function updateMenu(
  menuId: string,
  branchId: string,
  payload: Partial<
    Pick<
      Menu,
      "category" | "name" | "description" | "price" | "image_url" | "is_available"
    >
  >
): Promise<Menu> {
  validateMenu(payload);
  const { data, error } = await supabase
    .from("menus")
    .update(payload)
    .eq("id", menuId)
    .eq("branch_id", branchId)
    .select("*")
    .single();

  if (error) throw error;
  return data as Menu;
}

export async function deleteMenu(menuId: string, branchId: string) {
  const { error } = await supabase.from("menus").delete().eq("id", menuId)
    .eq("branch_id", branchId).select("id").single();
  if (error) throw error;
}

export async function uploadMenuImage(
  branchId: string,
  file: File
): Promise<string> {
  imageExtension(file.type);
  const compressed = await compressImage(file, 500, 1280);
  const path = `branches/${branchId}/menu-${crypto.randomUUID()}.${imageExtension(compressed.type)}`;

  const { error: uploadError } = await supabase.storage
    .from("menu-images")
    .upload(path, compressed, {
      contentType: compressed.type,
      upsert: false,
    });

  if (uploadError) throw uploadError;

  const { data } = supabase.storage.from("menu-images").getPublicUrl(path);
  return data.publicUrl;
}

export async function getBranchPromos(
  branchId: string
): Promise<MerchantPromo[]> {
  const { data, error } = await supabase
    .from("merchant_promos")
    .select("*")
    .eq("branch_id", branchId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as MerchantPromo[];
}

export async function createMerchantPromo(input: {
  branch_id: string;
  title: string;
  description?: string | null;
  discount_type: PromoDiscountType;
  discount_value: number;
  min_order_amount: number;
  is_active?: boolean;
}): Promise<MerchantPromo> {
  validatePromo(input);
  const { data, error } = await supabase
    .from("merchant_promos")
    .insert({
      branch_id: input.branch_id,
      title: input.title,
      description: input.description ?? null,
      discount_type: input.discount_type,
      discount_value: input.discount_value,
      min_order_amount: input.min_order_amount,
      is_active: input.is_active ?? true,
    })
    .select("*")
    .single();

  if (error) throw error;
  return data as MerchantPromo;
}

export async function updateMerchantPromo(
  promoId: string,
  payload: Partial<
    Pick<
      MerchantPromo,
      | "title"
      | "description"
      | "discount_type"
      | "discount_value"
      | "min_order_amount"
      | "is_active"
    >
  >
): Promise<MerchantPromo> {
  validatePromo(payload);
  const { data, error } = await supabase
    .from("merchant_promos")
    .update(payload)
    .eq("id", promoId)
    .select("*")
    .single();

  if (error) throw error;
  return data as MerchantPromo;
}

export async function deleteMerchantPromo(promoId: string) {
  const { error } = await supabase
    .from("merchant_promos")
    .delete()
    .eq("id", promoId).select("id").single();

  if (error) throw error;
}

export async function getMerchantReport(branchId: string, period: "hari" | "minggu" | "bulan"): Promise<MerchantReportData> {
  const { data, error } = await supabase.rpc("merchant_get_report", { p_branch_id: branchId, p_period: period });
  if (error) throw error;
  return data as MerchantReportData;
}

// ============================================================================
// MASTER KATEGORI MENU MERCHANT
// ============================================================================
export async function getMerchantCategories(
  merchantId: string
): Promise<MerchantCategory[]> {
  const { data, error } = await supabase
    .from("merchant_categories")
    .select("*")
    .eq("merchant_id", merchantId)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) throw error;
  return (data ?? []) as MerchantCategory[];
}

export async function createMerchantCategory(
  merchantId: string,
  name: string,
  sortOrder = 0
): Promise<MerchantCategory> {
  const cleanName = name.trim();
  if (!cleanName) {
    throw new Error("Nama kategori tidak boleh kosong.");
  }

  const { data, error } = await supabase
    .from("merchant_categories")
    .insert({
      merchant_id: merchantId,
      name: cleanName,
      sort_order: sortOrder,
    })
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      throw new Error(`Kategori "${cleanName}" sudah ada.`);
    }
    throw error;
  }
  return data as MerchantCategory;
}

export async function updateMerchantCategory(categoryId: string, newName: string): Promise<MerchantCategory> {
  const cleanName = newName.trim();
  if (!cleanName) throw new Error("Nama kategori tidak boleh kosong.");
  const { data, error } = await supabase.rpc("rename_merchant_category", { p_category_id: categoryId, p_name: cleanName });
  if (error) {
    if (error.code === "23505") throw new Error(`Kategori "${cleanName}" sudah ada.`);
    throw error;
  }
  return data as MerchantCategory;
}

export async function deleteMerchantCategory(categoryId: string): Promise<void> {
  const { error } = await supabase
    .from("merchant_categories")
    .delete()
    .eq("id", categoryId).select("id").single();
  if (error) throw error;
}

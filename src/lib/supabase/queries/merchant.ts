import { supabase } from "@/lib/supabase/client";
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

export async function getOwnerMerchants(
  ownerId: string
): Promise<MerchantWithBranches[]> {
  const { data, error } = await supabase
    .from("merchants")
    .select("*, merchant_branches(*)")
    .eq("owner_id", ownerId)
    .order("created_at", { ascending: true });

  if (error) throw error;
  return (data ?? []) as MerchantWithBranches[];
}

export async function toggleBranchOpen(branchId: string, isOpen: boolean) {
  const { error } = await supabase
    .from("merchant_branches")
    .update({ is_open: isOpen })
    .eq("id", branchId);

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
  const compressed = await compressImage(file, 500, 1440);
  const path = `merchants/${merchantId}/${kind}-${Date.now()}.jpg`;

  const { error: uploadError } = await supabase.storage
    .from("menu-images")
    .upload(path, compressed, {
      contentType: "image/jpeg",
      upsert: true,
    });

  if (uploadError) throw uploadError;

  const { data } = supabase.storage.from("menu-images").getPublicUrl(path);
  return data.publicUrl;
}

export async function getMerchantOrders(
  branchId: string
): Promise<MerchantOrderRow[]> {
  const { data, error } = await supabase
    .from("orders")
    .select(
      `
      *,
      order_items(*),
      customer:profiles!orders_customer_id_fkey(full_name, phone),
      driver:drivers(id, plate_number, vehicle_brand, profiles(full_name, phone))
    `
    )
    .eq("branch_id", branchId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) throw error;
  return (data ?? []) as MerchantOrderRow[];
}

export async function updateMerchantOrderStatus(
  orderId: string,
  status: "cooking" | "ready" | "cancelled",
  cancelReason?: string
) {
  const payload: Record<string, unknown> = { status };
  if (status === "cancelled") {
    payload.cancel_reason = cancelReason || "Dibatalkan oleh warung";
  }

  const { error } = await supabase
    .from("orders")
    .update(payload)
    .eq("id", orderId);

  if (error) throw error;
}

export async function getMerchantTodayStats(
  branchId: string
): Promise<MerchantTodayStats> {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const yesterdayStart = new Date(todayStart);
  yesterdayStart.setDate(yesterdayStart.getDate() - 1);

  const { data, error } = await supabase
    .from("orders")
    .select("id, subtotal_amount, status, created_at")
    .eq("branch_id", branchId)
    .gte("created_at", yesterdayStart.toISOString());

  if (error) throw error;
  const rows = data ?? [];

  const todayRows = rows.filter(
    (r) => new Date(r.created_at) >= todayStart
  );
  const yesterdayRows = rows.filter(
    (r) => new Date(r.created_at) < todayStart
  );

  const todaySales = todayRows
    .filter((r) => r.status !== "cancelled")
    .reduce((sum, r) => sum + Number(r.subtotal_amount ?? 0), 0);

  const yesterdaySales = yesterdayRows
    .filter((r) => r.status !== "cancelled")
    .reduce((sum, r) => sum + Number(r.subtotal_amount ?? 0), 0);

  const growthPercent =
    yesterdaySales > 0
      ? Math.round(((todaySales - yesterdaySales) / yesterdaySales) * 100)
      : null;

  return {
    todaySales,
    yesterdaySales,
    growthPercent,
    todayOrderCount: todayRows.length,
    activeOrderCount: todayRows.filter((r) =>
      ["pending", "cooking", "ready"].includes(r.status)
    ).length,
    completedTodayCount: todayRows.filter((r) => r.status === "completed")
      .length,
  };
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

export async function getMenuById(menuId: string): Promise<Menu | null> {
  const { data, error } = await supabase
    .from("menus")
    .select("*")
    .eq("id", menuId)
    .maybeSingle();

  if (error) throw error;
  return (data as Menu | null) ?? null;
}

export async function getBranchMenuSoldCounts(
  branchId: string
): Promise<Record<string, number>> {
  const { data, error } = await supabase
    .from("orders")
    .select("order_items(menu_id, quantity)")
    .eq("branch_id", branchId)
    .eq("status", "completed");

  if (error) throw error;

  const counts: Record<string, number> = {};
  for (const order of data ?? []) {
    const items =
      (order as {
        order_items?: { menu_id: string | null; quantity: number }[];
      }).order_items ?? [];
    for (const item of items) {
      if (!item.menu_id) continue;
      counts[item.menu_id] =
        (counts[item.menu_id] ?? 0) + Number(item.quantity ?? 0);
    }
  }
  return counts;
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
  payload: Partial<
    Pick<
      Menu,
      "category" | "name" | "description" | "price" | "image_url" | "is_available"
    >
  >
): Promise<Menu> {
  const { data, error } = await supabase
    .from("menus")
    .update(payload)
    .eq("id", menuId)
    .select("*")
    .single();

  if (error) throw error;
  return data as Menu;
}

export async function deleteMenu(menuId: string) {
  const { error } = await supabase.from("menus").delete().eq("id", menuId);
  if (error) throw error;
}

export async function uploadMenuImage(
  branchId: string,
  file: File
): Promise<string> {
  const compressed = await compressImage(file, 500, 1280);
  const path = `branches/${branchId}/menu-${Date.now()}.jpg`;

  const { error: uploadError } = await supabase.storage
    .from("menu-images")
    .upload(path, compressed, {
      contentType: "image/jpeg",
      upsert: true,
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
    .eq("id", promoId);

  if (error) throw error;
}

export async function getMerchantReport(
  branchId: string,
  period: "hari" | "minggu" | "bulan"
): Promise<MerchantReportData> {
  const now = new Date();
  const days = period === "hari" ? 1 : period === "minggu" ? 7 : 30;
  const currentStart = new Date(now);
  currentStart.setHours(0, 0, 0, 0);
  if (days > 1) {
    currentStart.setDate(currentStart.getDate() - (days - 1));
  }
  const prevStart = new Date(currentStart);
  prevStart.setDate(prevStart.getDate() - days);

  const { data, error } = await supabase
    .from("orders")
    .select("id, subtotal_amount, status, created_at, order_items(*)")
    .eq("branch_id", branchId)
    .gte("created_at", prevStart.toISOString());

  if (error) throw error;
  const rows = (data ?? []) as (Order & { order_items: OrderItem[] })[];

  const currentRows = rows.filter(
    (r) =>
      new Date(r.created_at) >= currentStart && r.status !== "cancelled"
  );
  const prevRows = rows.filter(
    (r) =>
      new Date(r.created_at) < currentStart && r.status !== "cancelled"
  );

  const totalRevenue = currentRows.reduce(
    (sum, r) => sum + Number(r.subtotal_amount ?? 0),
    0
  );
  const prevRevenue = prevRows.reduce(
    (sum, r) => sum + Number(r.subtotal_amount ?? 0),
    0
  );
  const growthPercent =
    prevRevenue > 0
      ? Math.round(((totalRevenue - prevRevenue) / prevRevenue) * 100)
      : null;

  const menuMap = new Map<
    string,
    { name: string; sold: number; revenue: number }
  >();

  for (const row of currentRows) {
    for (const item of row.order_items ?? []) {
      const existing = menuMap.get(item.menu_name_snapshot) ?? {
        name: item.menu_name_snapshot,
        sold: 0,
        revenue: 0,
      };
      existing.sold += item.quantity;
      existing.revenue += item.quantity * Number(item.unit_price_snapshot);
      menuMap.set(item.menu_name_snapshot, existing);
    }
  }

  const topMenus = Array.from(menuMap.values())
    .sort((a, b) => b.sold - a.sold)
    .slice(0, 5);

  return {
    totalRevenue,
    prevRevenue,
    growthPercent,
    completedCount: currentRows.filter((r) => r.status === "completed").length,
    topMenus,
  };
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

export async function updateMerchantCategory(
  categoryId: string,
  newName: string,
  options?: { oldName?: string; branchIds?: string[] }
): Promise<MerchantCategory> {
  const cleanName = newName.trim();
  if (!cleanName) {
    throw new Error("Nama kategori tidak boleh kosong.");
  }

  const { data, error } = await supabase
    .from("merchant_categories")
    .update({ name: cleanName })
    .eq("id", categoryId)
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      throw new Error(`Kategori "${cleanName}" sudah ada.`);
    }
    throw error;
  }

  // Sinkronkan nama kategori pada menu yang sudah ada jika berubah
  if (
    options?.oldName &&
    options.oldName !== cleanName &&
    options.branchIds &&
    options.branchIds.length > 0
  ) {
    await supabase
      .from("menus")
      .update({ category: cleanName })
      .in("branch_id", options.branchIds)
      .eq("category", options.oldName);
  }

  return data as MerchantCategory;
}

export async function deleteMerchantCategory(categoryId: string): Promise<void> {
  const { error } = await supabase
    .from("merchant_categories")
    .delete()
    .eq("id", categoryId);
  if (error) throw error;
}

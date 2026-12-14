import { supabase } from "@/lib/supabase/client";
import { compressImage } from "@/lib/utils/image";
import type {
  Driver,
  DriverStatus,
  DriverTopupRequest,
  HeroSlide,
  Merchant,
  MerchantBranch,
  Order,
  PlatformSettings,
  VehicleType,
} from "@/types/database";

export interface MerchantWithBranches extends Merchant {
  merchant_branches: MerchantBranch[];
}

export interface DriverWithProfile extends Driver {
  profiles: {
    full_name: string;
    phone: string | null;
  } | null;
}

export interface AdminOrderRow extends Order {
  customer: { full_name: string; phone: string | null } | null;
  branch: {
    branch_name: string;
    merchants: { name: string } | null;
  } | null;
  driver: {
    id: string;
    plate_number: string;
    profiles: { full_name: string; phone: string | null } | null;
  } | null;
}

// ============================================================================
// PLATFORM SETTINGS
// ============================================================================
export async function getPlatformSettings(): Promise<PlatformSettings> {
  const { data, error } = await supabase
    .from("platform_settings")
    .select("*")
    .eq("id", 1)
    .single();

  if (error) throw error;
  return data as PlatformSettings;
}

export async function uploadPlatformQris(file: File): Promise<string> {
  const compressed = await compressImage(file, 500, 1200);
  const path = `qris/qris-${Date.now()}.jpg`;

  const { error } = await supabase.storage
    .from("platform-assets")
    .upload(path, compressed, {
      contentType: "image/jpeg",
      upsert: true,
    });

  if (error) throw error;

  const { data } = supabase.storage.from("platform-assets").getPublicUrl(path);
  return data.publicUrl;
}

export async function updatePlatformSettings(
  payload: Partial<Omit<PlatformSettings, "id">>
): Promise<PlatformSettings> {
  const { data, error } = await supabase
    .from("platform_settings")
    .update(payload)
    .eq("id", 1)
    .select("*")
    .single();

  if (error) throw error;
  return data as PlatformSettings;
}

export interface TopupRequestWithDriver extends DriverTopupRequest {
  drivers: {
    id: string;
    plate_number: string;
    wallet_balance: number;
    profiles: { full_name: string; phone: string | null } | null;
  } | null;
}

export async function getPendingTopupRequests(): Promise<
  TopupRequestWithDriver[]
> {
  const { data, error } = await supabase
    .from("driver_topup_requests")
    .select(
      "*, drivers(id, plate_number, wallet_balance, profiles(full_name, phone))"
    )
    .eq("status", "pending")
    .order("created_at", { ascending: true });

  if (error) throw error;
  return (data ?? []) as TopupRequestWithDriver[];
}

export async function reviewDriverTopup(
  requestId: string,
  approve: boolean,
  note?: string
): Promise<number> {
  const { data, error } = await supabase.rpc("review_driver_topup", {
    p_request_id: requestId,
    p_approve: approve,
    p_review_note: note ?? null,
  });

  if (error) throw error;
  return Number(data ?? 0);
}

// ============================================================================
// HERO SLIDER BERANDA
// ============================================================================
export async function getHeroSlides(): Promise<HeroSlide[]> {
  const { data, error } = await supabase
    .from("hero_slides")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) throw error;
  return (data ?? []) as HeroSlide[];
}

export async function uploadHeroImage(file: File): Promise<string> {
  const compressed = await compressImage(file, 500, 1600);
  const path = `hero/hero-${Date.now()}.jpg`;

  const { error } = await supabase.storage
    .from("platform-assets")
    .upload(path, compressed, {
      contentType: "image/jpeg",
      upsert: true,
    });

  if (error) throw error;

  const { data } = supabase.storage.from("platform-assets").getPublicUrl(path);
  return data.publicUrl;
}

export async function createHeroSlide(input: {
  name: string;
  image_url: string;
  link_url?: string | null;
  sort_order?: number;
  is_active?: boolean;
}): Promise<HeroSlide> {
  const { data, error } = await supabase
    .from("hero_slides")
    .insert({
      name: input.name,
      image_url: input.image_url,
      link_url: input.link_url?.trim() || null,
      sort_order: input.sort_order ?? 0,
      is_active: input.is_active ?? true,
    })
    .select("*")
    .single();

  if (error) throw error;
  return data as HeroSlide;
}

export async function updateHeroSlide(
  id: string,
  payload: Partial<
    Pick<HeroSlide, "name" | "image_url" | "link_url" | "sort_order" | "is_active">
  >
): Promise<HeroSlide> {
  const { data, error } = await supabase
    .from("hero_slides")
    .update(payload)
    .eq("id", id)
    .select("*")
    .single();

  if (error) throw error;
  return data as HeroSlide;
}

export async function deleteHeroSlide(id: string): Promise<void> {
  const { error } = await supabase.from("hero_slides").delete().eq("id", id);

  if (error) throw error;
}

// ============================================================================
// MERCHANTS & BRANCHES CRUD
// ============================================================================
export async function getMerchantsWithBranches(): Promise<
  MerchantWithBranches[]
> {
  const { data, error } = await supabase
    .from("merchants")
    .select("*, merchant_branches(*)")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as MerchantWithBranches[];
}

export async function createMerchantWithBranch(input: {
  owner_id: string;
  name: string;
  slug: string;
  description?: string;
  branch_name: string;
  phone_wa: string;
  address_text: string;
  district?: string;
  lat: number;
  lng: number;
  open_time: string;
  close_time: string;
}) {
  const { data: merchant, error: mErr } = await supabase
    .from("merchants")
    .insert({
      owner_id: input.owner_id,
      name: input.name,
      slug: input.slug,
      description: input.description || null,
      is_active: true,
    })
    .select("*")
    .single();

  if (mErr) throw mErr;

  const { error: bErr } = await supabase.from("merchant_branches").insert({
    merchant_id: merchant.id,
    branch_name: input.branch_name,
    phone_wa: input.phone_wa,
    address_text: input.address_text,
    district: input.district || null,
    lat: input.lat,
    lng: input.lng,
    open_time: input.open_time,
    close_time: input.close_time,
    is_open: true,
    is_active: true,
  });

  if (bErr) throw bErr;
  return merchant as Merchant;
}

export async function createBranch(input: {
  merchant_id: string;
  branch_name: string;
  phone_wa: string;
  address_text: string;
  district?: string;
  lat: number;
  lng: number;
  open_time: string;
  close_time: string;
}) {
  const { data, error } = await supabase
    .from("merchant_branches")
    .insert({
      merchant_id: input.merchant_id,
      branch_name: input.branch_name,
      phone_wa: input.phone_wa,
      address_text: input.address_text,
      district: input.district || null,
      lat: input.lat,
      lng: input.lng,
      open_time: input.open_time,
      close_time: input.close_time,
      is_open: true,
      is_active: true,
    })
    .select("*")
    .single();

  if (error) throw error;
  return data as MerchantBranch;
}

export async function updateMerchant(
  id: string,
  payload: Partial<Pick<Merchant, "name" | "slug" | "description" | "is_active">>
) {
  const { error } = await supabase
    .from("merchants")
    .update(payload)
    .eq("id", id);

  if (error) throw error;
}

export async function deleteMerchant(id: string) {
  const { error } = await supabase.from("merchants").delete().eq("id", id);
  if (error) throw error;
}

export async function updateBranch(
  id: string,
  payload: Partial<
    Pick<
      MerchantBranch,
      | "branch_name"
      | "phone_wa"
      | "address_text"
      | "district"
      | "lat"
      | "lng"
      | "open_time"
      | "close_time"
      | "is_open"
      | "is_active"
    >
  >
) {
  const { error } = await supabase
    .from("merchant_branches")
    .update(payload)
    .eq("id", id);

  if (error) throw error;
}

export async function deleteBranch(id: string) {
  const { error } = await supabase
    .from("merchant_branches")
    .delete()
    .eq("id", id);
  if (error) throw error;
}

// ============================================================================
// DRIVERS CRUD & VERIFICATION
// ============================================================================
export async function getAdminDrivers(): Promise<DriverWithProfile[]> {
  const { data, error } = await supabase
    .from("drivers")
    .select("*, profiles(full_name, phone)")
    .order("verified_at", { ascending: true, nullsFirst: true });

  if (error) throw error;
  return (data ?? []) as DriverWithProfile[];
}

export async function verifyDriverStatus(input: {
  driverId: string;
  userId: string;
  status: DriverStatus;
  rejectionReason?: string;
}) {
  const updatePayload: Record<string, unknown> = {
    status: input.status,
    rejection_reason:
      input.status === "rejected" ? input.rejectionReason || null : null,
  };
  if (input.status === "active") {
    updatePayload.verified_at = new Date().toISOString();
  }

  const { error: dErr } = await supabase
    .from("drivers")
    .update(updatePayload)
    .eq("id", input.driverId);

  if (dErr) throw dErr;

  if (input.status === "active") {
    const { error: pErr } = await supabase
      .from("profiles")
      .update({ is_driver: true })
      .eq("id", input.userId);
    if (pErr) throw pErr;
  }
}

export async function createDriverManual(input: {
  user_id: string;
  vehicle_type: VehicleType;
  vehicle_brand: string;
  vehicle_year?: number;
  plate_number: string;
  address_domicile?: string;
}) {
  const { data, error } = await supabase
    .from("drivers")
    .insert({
      user_id: input.user_id,
      status: "active",
      vehicle_type: input.vehicle_type,
      vehicle_brand: input.vehicle_brand,
      vehicle_year: input.vehicle_year || null,
      plate_number: input.plate_number.toUpperCase(),
      address_domicile: input.address_domicile || null,
      verified_at: new Date().toISOString(),
    })
    .select("*")
    .single();

  if (error) throw error;

  await supabase
    .from("profiles")
    .update({ is_driver: true })
    .eq("id", input.user_id);

  return data as Driver;
}

export async function getSignedDriverDocUrl(path: string | null) {
  if (!path) return null;
  if (path.startsWith("http")) return path;
  const { data } = await supabase.storage
    .from("driver-documents")
    .createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}

// ============================================================================
// ORDERS & DASHBOARD SUMMARY
// ============================================================================
export async function getAdminOrders(): Promise<AdminOrderRow[]> {
  const { data, error } = await supabase
    .from("orders")
    .select(
      `
      *,
      customer:profiles!orders_customer_id_fkey(full_name, phone),
      branch:merchant_branches(branch_name, merchants(name)),
      driver:drivers(id, plate_number, profiles(full_name, phone))
    `
    )
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as AdminOrderRow[];
}

export async function assignOrderDriver(orderId: string, driverId: string) {
  const { error } = await supabase
    .from("orders")
    .update({ driver_id: driverId })
    .eq("id", orderId);

  if (error) throw error;
}

export async function updateAdminOrderStatus(
  orderId: string,
  status: string,
  cancelReason?: string
) {
  const payload: Record<string, unknown> = { status };
  if (status === "cancelled") {
    payload.cancel_reason = cancelReason || "Dibatalkan oleh Admin";
  }
  if (status === "completed") {
    payload.completed_at = new Date().toISOString();
  }

  const { error } = await supabase
    .from("orders")
    .update(payload)
    .eq("id", orderId);

  if (error) throw error;
}

export async function getAdminDashboardStats() {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const [ordersRes, driversRes] = await Promise.all([
    supabase
      .from("orders")
      .select("id, total_amount, status, created_at")
      .gte("created_at", todayStart.toISOString()),
    supabase.from("drivers").select("id, status, is_online"),
  ]);

  if (ordersRes.error) throw ordersRes.error;
  if (driversRes.error) throw driversRes.error;

  const todayOrders = ordersRes.data ?? [];
  const allDrivers = driversRes.data ?? [];

  const ordersToday = todayOrders.length;
  const revenueToday = todayOrders
    .filter((o) => o.status !== "cancelled")
    .reduce((sum, o) => sum + Number(o.total_amount ?? 0), 0);

  const activeDrivers = allDrivers.filter((d) => d.status === "active");
  const onlineDrivers = activeDrivers.filter((d) => d.is_online).length;
  const pendingDrivers = allDrivers.filter((d) => d.status === "pending").length;

  return {
    ordersToday,
    revenueToday,
    onlineDrivers,
    totalActiveDrivers: activeDrivers.length,
    pendingDrivers,
  };
}

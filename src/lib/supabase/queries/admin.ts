import { supabase } from "@/lib/supabase/client";
import { compressImage } from "@/lib/utils/image";
import type {
  Driver,
  DriverStatus,
  DriverTopupRequest,
  DriverWithdrawRequest,
  HeroSlide,
  Merchant,
  MerchantBranch,
  Order,
  OrderItem,
  PaymentFeeType,
  PaymentMethodMaster,
  PaymentProvider,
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
    address_text?: string | null;
    phone_wa?: string | null;
    merchants: { name: string } | null;
  } | null;
  driver: {
    id: string;
    plate_number: string;
    profiles: { full_name: string; phone: string | null } | null;
  } | null;
  order_items?: OrderItem[];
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
  const { data, error } = await supabase.rpc("admin_get_pending_topups");

  if (error) throw error;
  return (data ?? []) as TopupRequestWithDriver[];
}

export interface AdminTopupRow extends DriverTopupRequest {
  drivers: {
    id: string;
    plate_number: string;
    profiles: { full_name: string; phone: string | null } | null;
  } | null;
  payment_method?: {
    id: string;
    code: string;
    name: string;
    provider: PaymentProvider;
    fee_type: PaymentFeeType;
    fee_value: number;
  } | null;
}

export async function getAdminAllTopupRequests(): Promise<AdminTopupRow[]> {
  const { data, error } = await supabase
    .from("driver_topup_requests")
    .select(
      `
      *,
      drivers(id, plate_number, profiles(full_name, phone)),
      payment_method:payment_methods(id, code, name, provider, fee_type, fee_value)
    `
    )
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as AdminTopupRow[];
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

export async function createAdminManualTopup(input: {
  driverId: string;
  amount: number;
  sourceType: string;
  note?: string;
}): Promise<number> {
  const { data, error } = await supabase.rpc("admin_create_manual_topup", {
    p_driver_id: input.driverId,
    p_amount: input.amount,
    p_source_type: input.sourceType.trim(),
    p_note: input.note?.trim() || null,
  });

  if (error) {
    throw new Error(error.message || "Gagal menambahkan saldo driver.");
  }
  return Number(data ?? 0);
}

export interface AdminWithdrawRow extends DriverWithdrawRequest {
  drivers: {
    id: string;
    plate_number: string;
    profiles: { full_name: string; phone: string | null } | null;
  } | null;
}

export async function getAdminAllWithdrawRequests(): Promise<
  AdminWithdrawRow[]
> {
  const { data, error } = await supabase
    .from("driver_withdraw_requests")
    .select(
      `
      *,
      drivers(id, plate_number, profiles(full_name, phone))
    `
    )
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as AdminWithdrawRow[];
}

export async function reviewDriverWithdraw(
  requestId: string,
  approve: boolean,
  note?: string
): Promise<number> {
  const { data, error } = await supabase.rpc("review_driver_withdraw", {
    p_request_id: requestId,
    p_approve: approve,
    p_review_note: note ?? null,
  });

  if (error) {
    throw new Error(error.message || "Gagal memproses penarikan saldo.");
  }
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

export async function deleteHeroSlide(
  id: string,
  imageUrl?: string | null
): Promise<void> {
  const { error } = await supabase.from("hero_slides").delete().eq("id", id);

  if (error) throw error;

  if (imageUrl) {
    const marker = "/storage/v1/object/public/platform-assets/";
    const idx = imageUrl.indexOf(marker);
    if (idx !== -1) {
      const storagePath = decodeURIComponent(
        imageUrl.slice(idx + marker.length).split("?")[0]
      );
      if (storagePath) {
        await supabase.storage.from("platform-assets").remove([storagePath]);
      }
    }
  }
}

export interface MerchantOwnerCandidate {
  id: string;
  full_name: string;
  phone: string | null;
  is_merchant: boolean;
}

export async function getMerchantOwnerCandidates(): Promise<
  MerchantOwnerCandidate[]
> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, phone, is_merchant")
    .is("deleted_at", null)
    .eq("is_blocked", false)
    .order("full_name", { ascending: true });

  if (error) throw error;
  return (data ?? []) as MerchantOwnerCandidate[];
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
  const { data, error } = await supabase.rpc(
    "admin_create_merchant_with_branch",
    {
      p_owner_id: input.owner_id,
      p_name: input.name,
      p_slug: input.slug,
      p_description: input.description || null,
      p_branch_name: input.branch_name,
      p_phone_wa: input.phone_wa,
      p_address_text: input.address_text,
      p_district: input.district || null,
      p_lat: input.lat,
      p_lng: input.lng,
      p_open_time: input.open_time,
      p_close_time: input.close_time,
    }
  );

  if (error) throw error;
  return data as Merchant;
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
  payload: Partial<
    Pick<
      Merchant,
      "name" | "slug" | "description" | "is_active" | "logo_url" | "banner_url"
    >
  >
) {
  const { error } = await supabase
    .from("merchants")
    .update(payload)
    .eq("id", id);

  if (error) throw error;
}

export async function uploadAdminMerchantAsset(
  file: File,
  merchantId: string,
  kind: "logo" | "banner"
): Promise<string> {
  const maxWidth = kind === "banner" ? 1280 : 512;
  const compressed = await compressImage(file, 450, maxWidth);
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
  const { data, error } = await supabase.rpc("admin_get_drivers");

  if (error) throw error;
  return (data ?? []) as DriverWithProfile[];
}

export async function verifyDriverStatus(input: {
  driverId: string;
  userId?: string;
  status: DriverStatus;
  rejectionReason?: string;
}) {
  const { error } = await supabase.rpc("admin_verify_driver", {
    p_driver_id: input.driverId,
    p_status: input.status,
    p_rejection_reason:
      input.status === "rejected" ? input.rejectionReason?.trim() || null : null,
  });

  if (error) throw error;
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
    .select(
      "id, user_id, status, rejection_reason, vehicle_type, vehicle_brand, vehicle_year, plate_number, is_online, verified_at"
    )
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

export async function clearDriverCooldown(driverId: string): Promise<void> {
  const { error } = await supabase.rpc("admin_clear_driver_cooldown", {
    p_driver_id: driverId,
  });
  if (error) throw error;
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
      branch:merchant_branches(branch_name, address_text, phone_wa, merchants(name)),
      driver:drivers(id, plate_number, profiles(full_name, phone)),
      order_items(*)
    `
    )
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as AdminOrderRow[];
}

export async function assignOrderDriver(orderId: string, driverId: string) {
  const { error } = await supabase.rpc("admin_assign_order_driver", {
    p_order_id: orderId,
    p_driver_id: driverId,
  });

  if (error) throw error;
}

export async function markAdminOrderPaid(orderId: string) {
  const { error } = await supabase.rpc("mark_order_paid", {
    p_order_id: orderId,
  });

  if (error) throw error;
}

export async function updateAdminOrderStatus(
  orderId: string,
  status: string,
  cancelReason?: string
) {
  const { error } = await supabase.rpc("admin_update_order_status", {
    p_order_id: orderId,
    p_status: status,
    p_cancel_reason: cancelReason ?? null,
  });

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

// ============================================================================
// CREATE MERCHANT OWNER ACCOUNT (EDGE FUNCTION)
// ============================================================================
export async function createMerchantOwnerAccount(input: {
  email: string;
  password: string;
  full_name: string;
  phone?: string;
  role?: "merchant" | "driver";
}): Promise<{ user_id: string; email: string; full_name: string }> {
  const { data, error } = await supabase.functions.invoke(
    "admin-create-merchant-owner",
    {
      body: {
        email: input.email.trim().toLowerCase(),
        password: input.password,
        full_name: input.full_name.trim(),
        phone: input.phone?.trim() || undefined,
        role: input.role ?? "merchant",
      },
    }
  );

  if (error) {
    // Ekstrak pesan error JSON dari Response Edge Function jika tersedia
    let message = error.message || "Gagal membuat akun pemilik warung.";
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      try {
        const body = (await ctx.json()) as { error?: string };
        if (body?.error) message = body.error;
      } catch {
        // abaikan jika body bukan JSON
      }
    }
    throw new Error(message);
  }

  const result = data as {
    user_id?: string;
    email?: string;
    full_name?: string;
    error?: string;
  } | null;

  if (!result?.user_id) {
    throw new Error(result?.error || "Gagal membuat akun pemilik warung.");
  }

  return {
    user_id: result.user_id,
    email: result.email ?? input.email.trim().toLowerCase(),
    full_name: result.full_name ?? input.full_name.trim(),
  };
}

// ============================================================================
// USERS MANAGEMENT (/admin/users)
// ============================================================================
export interface AdminUserRow {
  id: string;
  email: string | null;
  full_name: string;
  phone: string | null;
  is_customer: boolean;
  is_merchant: boolean;
  is_driver: boolean;
  is_admin: boolean;
  is_blocked: boolean;
  deleted_at: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  driver_status: string | null;
  merchant_count: number;
  order_count: number;
}

export async function getAdminUsers(): Promise<{
  users: AdminUserRow[];
  rpcAvailable: boolean;
}> {
  const { data, error } = await supabase.rpc("admin_get_users");

  if (!error) {
    const rows = (data ?? []) as Array<
      Omit<AdminUserRow, "merchant_count" | "order_count"> & {
        merchant_count: number | string;
        order_count: number | string;
      }
    >;
    return {
      users: rows.map((r) => ({
        ...r,
        merchant_count: Number(r.merchant_count ?? 0),
        order_count: Number(r.order_count ?? 0),
      })),
      rpcAvailable: true,
    };
  }

  // Fallback jika migrasi 0017 belum dijalankan di Supabase
  if (
    error.code === "PGRST202" ||
    error.message?.toLowerCase().includes("admin_get_users")
  ) {
    const { data: profiles, error: pErr } = await supabase
      .from("profiles")
      .select(
        "id, full_name, phone, is_customer, is_merchant, is_driver, is_admin, is_blocked, deleted_at, created_at"
      )
      .order("created_at", { ascending: false });

    if (pErr) throw pErr;

    return {
      users: (profiles ?? []).map((p) => ({
        id: p.id,
        email: null,
        full_name: p.full_name,
        phone: p.phone,
        is_customer: p.is_customer,
        is_merchant: p.is_merchant,
        is_driver: p.is_driver,
        is_admin: p.is_admin,
        is_blocked: p.is_blocked,
        deleted_at: p.deleted_at,
        created_at: p.created_at,
        last_sign_in_at: null,
        driver_status: null,
        merchant_count: 0,
        order_count: 0,
      })),
      rpcAvailable: false,
    };
  }

  throw error;
}

export async function toggleAdminUserBlock(
  userId: string,
  isBlocked: boolean
) {
  const { error } = await supabase.rpc("admin_toggle_user_block", {
    p_user_id: userId,
    p_is_blocked: isBlocked,
  });

  if (error) {
    if (
      error.code === "PGRST202" ||
      error.message?.toLowerCase().includes("admin_toggle_user_block")
    ) {
      const { error: uErr } = await supabase
        .from("profiles")
        .update({ is_blocked: isBlocked })
        .eq("id", userId);
      if (uErr) throw uErr;
      return;
    }
    throw error;
  }
}

// ============================================================================
// MASTER METODE PEMBAYARAN (/admin/payments)
// ============================================================================
export async function getAdminPaymentMethods(): Promise<PaymentMethodMaster[]> {
  const { data, error } = await supabase
    .from("payment_methods")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) throw error;
  return (data ?? []) as PaymentMethodMaster[];
}

export async function createAdminPaymentMethod(input: {
  code: string;
  name: string;
  provider: PaymentProvider;
  midtrans_payment_type?: string | null;
  fee_type: PaymentFeeType;
  fee_value: number;
  min_amount: number;
  max_amount?: number | null;
  description?: string | null;
  sort_order?: number;
  is_active?: boolean;
}): Promise<PaymentMethodMaster> {
  const { data, error } = await supabase
    .from("payment_methods")
    .insert({
      code: input.code.trim().toLowerCase(),
      name: input.name.trim(),
      provider: input.provider,
      midtrans_payment_type:
        input.provider === "midtrans"
          ? input.midtrans_payment_type?.trim().toLowerCase() || null
          : null,
      fee_type: input.fee_type,
      fee_value: input.fee_value,
      min_amount: input.min_amount,
      max_amount: input.max_amount ?? null,
      description: input.description?.trim() || null,
      sort_order: input.sort_order ?? 0,
      is_active: input.is_active ?? true,
    })
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      throw new Error(`Kode metode "${input.code}" sudah digunakan.`);
    }
    throw new Error(error.message || "Gagal menambah metode pembayaran.");
  }
  return data as PaymentMethodMaster;
}

export async function updateAdminPaymentMethod(
  id: string,
  payload: Partial<
    Pick<
      PaymentMethodMaster,
      | "code"
      | "name"
      | "provider"
      | "midtrans_payment_type"
      | "fee_type"
      | "fee_value"
      | "min_amount"
      | "max_amount"
      | "description"
      | "sort_order"
      | "is_active"
    >
  >
): Promise<PaymentMethodMaster> {
  const { data, error } = await supabase
    .from("payment_methods")
    .update({
      ...payload,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      throw new Error(`Kode metode "${payload.code}" sudah digunakan.`);
    }
    throw new Error(error.message || "Gagal memperbarui metode pembayaran.");
  }
  return data as PaymentMethodMaster;
}

export async function deleteAdminPaymentMethod(id: string): Promise<void> {
  const { error } = await supabase
    .from("payment_methods")
    .delete()
    .eq("id", id);
  if (error) throw new Error(error.message || "Gagal menghapus metode pembayaran.");
}

import { freshLocation, type LocationFix } from "@/lib/utils/location";
import { supabase } from "@/lib/supabase/client";
import { haversineKm } from "@/lib/utils/distance";
import { compressImageFile } from "@/lib/utils/image";
import type {
  Driver,
  DriverTopupRequest,
  DriverWalletLog,
  DriverWithdrawRequest,
  MerchantBranch,
  Order,
  OrderItem,
  PaymentMethodMaster,
  VehicleType,
} from "@/types/database";

export interface DriverOrderRow extends Order {
  order_items: OrderItem[];
  customer: {
    full_name: string;
    phone: string | null;
  } | null;
  branch: {
    branch_name: string;
    address_text: string;
    lat: number;
    lng: number;
    phone_wa: string;
    merchants: {
      name: string;
    } | null;
  } | null;
}

export interface NearbyBranchRow extends MerchantBranch {
  merchants: {
    name: string;
  } | null;
  distance_km?: number;
}

export interface DriverOrderOfferRow {
  offer_id: string;
  order_id: string;
  driver_id: string;
  offer_status: "offered" | "accepted" | "rejected" | "expired";
  offered_at: string;
  expires_at: string;
  server_now: string;
  order: {
    id: string;
    order_code: string;
    status: string;
    pickup_address: string;
    dropoff_address: string;
    delivery_fee: number;
    distance_km: number;
    total_amount: number;
    payment_method: string;
    created_at: string;
    branch: {
      branch_name: string;
      address_text: string;
      lat: number;
      lng: number;
      phone_wa: string;
      merchants: {
        name: string;
      } | null;
    } | null;
  };
}

export interface OfferResponseResult {
  accepted: boolean;
  already_handled?: boolean;
  order_id?: string;
  auto_offline: boolean;
  cooldown_until: string | null;
  consecutive_rejects?: number;
  daily_reject_count?: number;
  reason?: string | null;
}

// ============================================================================
// DRIVER PROFILE & REGISTRATION
// ============================================================================
// Kolom yang tetap bisa dibaca langsung via REST (kolom sensitif diakses
// lewat RPC security definer — lihat migrasi 0013).
const DRIVER_PUBLIC_COLUMNS =
  "id, user_id, status, rejection_reason, vehicle_type, vehicle_brand, vehicle_year, plate_number, is_online, verified_at";

export async function getMyDriverProfile(
  _userId: string
): Promise<Driver | null> {
  void _userId; // Ownership is derived from the authenticated session.
  const { data, error } = await supabase.rpc("get_my_driver_state");

  if (error) throw error;
  return data?.id ? data as Driver : null;
}

export async function uploadDriverDocument(
  userId: string,
  docType: "ktp" | "sim" | "stnk" | "selfie_ktp",
  file: File
): Promise<string> {
  const compressed = await compressImageFile(file, 500 * 1024, 1400);
  const ext = compressed.name.split(".").pop() || "webp";
  const path = `${userId}/${docType}-${Date.now()}.${ext}`;

  const { error } = await supabase.storage
    .from("driver-documents")
    .upload(path, compressed, {
      cacheControl: "3600",
      upsert: true,
    });

  if (error) throw error;
  return path;
}

export async function registerOrResubmitDriver(input: {
  user_id: string;
  full_name: string;
  phone: string;
  address_domicile: string;
  vehicle_type: VehicleType;
  vehicle_brand: string;
  vehicle_year: number | null;
  plate_number: string;
  ktp_url?: string | null;
  sim_url?: string | null;
  stnk_url?: string | null;
  selfie_ktp_url?: string | null;
}): Promise<Driver> {
  const { data, error } = await supabase.rpc("submit_driver_application", {
    p_full_name: input.full_name.trim(), p_phone: input.phone.trim(),
    p_address_domicile: input.address_domicile.trim(), p_vehicle_type: input.vehicle_type,
    p_vehicle_brand: input.vehicle_brand.trim(), p_vehicle_year: input.vehicle_year,
    p_plate_number: input.plate_number.trim().toUpperCase(), p_ktp_url: input.ktp_url ?? null,
    p_sim_url: input.sim_url ?? null, p_stnk_url: input.stnk_url ?? null, p_selfie_ktp_url: input.selfie_ktp_url ?? null,
  });
  if (error) throw new Error(error.message || "Pendaftaran belum dapat disimpan.");
  return data as Driver;
}

export async function toggleDriverOnline(
  driverId: string,
  isOnline: boolean,
  coords?: LocationFix
): Promise<Driver> {
  const payload: Record<string, unknown> = { is_online: isOnline };
  if (coords) {
    await updateMyDriverLocation(coords);
  }

  const { data, error } = await supabase
    .from("drivers")
    .update(payload)
    .eq("id", driverId)
    .select(DRIVER_PUBLIC_COLUMNS)
    .single();

  if (error) throw error;
  return {...data,...(coords?{current_lat:coords.lat,current_lng:coords.lng,location_updated_at:new Date(coords.timestamp).toISOString(),location_accuracy_m:coords.accuracy}:{})} as Driver;
}

export async function updateMyDriverLocation(fix:LocationFix,tracking=false):Promise<void> {
  if(!freshLocation(fix,120000))throw new Error("GPS belum akurat atau sudah kedaluwarsa.");
  const {error}=await supabase.rpc("update_driver_location",{p_lat:fix.lat,p_lng:fix.lng,p_accuracy_m:fix.accuracy,p_observed_at:new Date(fix.timestamp).toISOString(),p_tracking:tracking});
  if(error)throw new Error(error.message || "GPS belum dapat dikirim.");
}

// ============================================================================
// DRIVER METRICS, AVAILABLE ORDERS & ACTIVE DELIVERY
// ============================================================================
export async function getDriverTodayMetrics(driverId: string) {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const { data, error } = await supabase
    .from("orders")
    .select("id, delivery_fee, status")
    .eq("driver_id", driverId)
    .eq("status", "completed")
    .gte("completed_at", todayStart.toISOString());

  if (error) throw error;

  const rows = data ?? [];
  const todayEarnings = rows.reduce(
    (sum, o) => sum + Number(o.delivery_fee ?? 0),
    0
  );

  return {
    todayEarnings,
    tripCount: rows.length,
  };
}

export async function getAvailableOrdersForDriver(): Promise<DriverOrderRow[]> {
  const { data, error } = await supabase
    .from("orders")
    .select(
      `
      *,
      order_items(*),
      customer:profiles!orders_customer_id_fkey(full_name, phone),
      branch:merchant_branches(branch_name, address_text, lat, lng, phone_wa, merchants(name))
    `
    )
    .is("driver_id", null)
    .in("status", ["cooking", "ready"])
    .order("created_at", { ascending: true });

  if (error) throw error;
  return (data ?? []) as DriverOrderRow[];
}

export async function getDriverActiveOrder(
  driverId: string
): Promise<DriverOrderRow | null> {
  const { data, error } = await supabase
    .from("orders")
    .select(
      `
      *,
      order_items(*),
      customer:profiles!orders_customer_id_fkey(full_name, phone),
      branch:merchant_branches(branch_name, address_text, lat, lng, phone_wa, merchants(name))
    `
    )
    .eq("driver_id", driverId)
    .in("status", ["pending", "cooking", "ready", "delivering"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data as DriverOrderRow | null;
}

export async function getNearbyActiveBranches(
  coords?: { lat: number; lng: number } | null,
  radiusKm = 5
): Promise<NearbyBranchRow[]> {
  if (!coords) {
    return [];
  }

  // Pre-filter dengan bounding box di DB supaya hemat bandwidth, lalu filter akurat via Haversine
  const latDelta = radiusKm / 111;
  const cosLat = Math.max(0.01, Math.cos((coords.lat * Math.PI) / 180));
  const lngDelta = radiusKm / (111 * cosLat);

  const { data, error } = await supabase
    .from("merchant_branches")
    .select("*, merchants(name)")
    .eq("is_active", true)
    .eq("is_open", true)
    .gte("lat", coords.lat - latDelta)
    .lte("lat", coords.lat + latDelta)
    .gte("lng", coords.lng - lngDelta)
    .lte("lng", coords.lng + lngDelta);

  if (error) throw error;

  const branches = ((data ?? []) as NearbyBranchRow[])
    .map((branch) => ({
      ...branch,
      distance_km: haversineKm(coords.lat, coords.lng, branch.lat, branch.lng),
    }))
    .filter((branch) => branch.distance_km <= radiusKm)
    .sort((a, b) => a.distance_km - b.distance_km);

  return branches;
}

export async function claimDriverOrder(orderId: string): Promise<Order> {
  const { data, error } = await supabase.rpc("claim_driver_order", {
    p_order_id: orderId,
  });

  if (error) throw error;
  return data as Order;
}

export async function getMyActiveOrderOffers(): Promise<DriverOrderOfferRow[]> {
  const { data, error } = await supabase.rpc("get_my_active_order_offers");
  if (error) throw error;
  return ((data ?? []) as DriverOrderOfferRow[]);
}

export async function respondDriverOffer(
  offerId: string,
  action: "accept" | "reject" | "expire"
): Promise<OfferResponseResult> {
  const { data, error } = await supabase.rpc("respond_driver_offer", {
    p_offer_id: offerId,
    p_action: action,
  });
  if (error) throw error;
  return data as OfferResponseResult;
}

export async function startOrderDelivery(orderId: string): Promise<Order> {
  const { data, error } = await supabase.rpc("start_driver_delivery", {
    p_order_id: orderId,
  });

  if (error) throw error;
  return data as Order;
}

export async function confirmOrderPayment(orderId: string): Promise<Order> {
  const { data, error } = await supabase.rpc("mark_order_paid", {
    p_order_id: orderId,
  });

  if (error) throw error;
  return data as Order;
}

export async function completeDriverDelivery(
  orderId: string,
  coords?: LocationFix | null
): Promise<Order> {
  if(coords)await updateMyDriverLocation(coords,true);
  const { data, error } = await supabase.rpc("complete_driver_delivery", {
    p_order_id: orderId,
    p_driver_lat: coords?.lat ?? null,
    p_driver_lng: coords?.lng ?? null,
  });

  if (error) throw error;
  return data as Order;
}

// ============================================================================
// DRIVER WALLET & LOGS
// ============================================================================
export async function getDriverWalletLogs(
  driverId: string
): Promise<DriverWalletLog[]> {
  const { data, error } = await supabase
    .from("driver_wallet_logs")
    .select("*")
    .eq("driver_id", driverId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as DriverWalletLog[];
}

export async function getDriverTopupRequests(
  driverId: string
): Promise<DriverTopupRequest[]> {
  const { data, error } = await supabase
    .from("driver_topup_requests")
    .select("*")
    .eq("driver_id", driverId)
    .order("created_at", { ascending: false })
    .limit(10);

  if (error) throw error;
  return (data ?? []) as DriverTopupRequest[];
}

export async function getActivePaymentMethods(): Promise<
  PaymentMethodMaster[]
> {
  const { data, error } = await supabase
    .from("payment_methods")
    .select("*")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) throw new Error(error.message || "Metode pembayaran belum dapat dimuat.");
  return (data ?? []) as PaymentMethodMaster[];
}

export function calculatePaymentMethodFee(
  amount: number,
  method: Pick<PaymentMethodMaster, "fee_type" | "fee_value"> | null
): number {
  if (!method || !Number.isFinite(amount) || amount <= 0) return 0;
  const val = Number(method.fee_value ?? 0);
  if (method.fee_type === "percent") {
    return Math.round((amount * val) / 100);
  }
  return Math.round(val);
}

export async function requestDriverTopup(
  amount: number,
  note?: string,
  paymentMethod?: PaymentMethodMaster | null
): Promise<DriverTopupRequest> {
  const { data, error } = await supabase.rpc("request_driver_manual_topup", {
    p_amount: amount, p_payment_method_id: paymentMethod?.id ?? null, p_note: note?.trim() || null,
  });

  if (error) throw new Error(error.message || "Gagal mengirim pengajuan top-up.");
  return data as DriverTopupRequest;
}

export interface MidtransTopupResponse {
  request_id: string | null;
  order_id: string;
  token: string | null;
  redirect_url: string;
  amount: number;
  fee_amount: number;
  total_payable: number;
  is_production: boolean;
}

export async function createMidtransDriverTopup(input: {
  amount: number;
  paymentMethodId: string;
  note?: string;
  finishUrl?: string;
}): Promise<MidtransTopupResponse> {
  const storageKey = "kitapesan_pending_topup";
  const fingerprint = JSON.stringify([input.amount, input.paymentMethodId, input.note ?? ""]);
  let requestKey: string = crypto.randomUUID();
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "null") as { fingerprint: string; key: string } | null;
    if (saved?.fingerprint === fingerprint) requestKey = saved.key;
    else sessionStorage.setItem(storageKey, JSON.stringify({ fingerprint, key: requestKey }));
  } catch { /* Browser storage dapat dinonaktifkan; kunci tetap berlaku untuk request ini. */ }
  const { data, error } = await supabase.functions.invoke(
    "midtrans-create-topup",
    {
      body: {
        amount: input.amount,
        payment_method_id: input.paymentMethodId,
        request_key: requestKey,
        note: input.note?.trim() || undefined,
        finish_url: input.finishUrl,
      },
    }
  );

  if (error) {
    let message = error.message || "Gagal membuat pembayaran Midtrans.";
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      try {
        const body = (await ctx.json()) as { error?: string; retry_with_new_key?: boolean };
        if (body.retry_with_new_key) sessionStorage.removeItem(storageKey);
        if (body?.error) message = body.error;
      } catch {
        // abaikan
      }
    }
    throw new Error(message);
  }

  const res = data as (MidtransTopupResponse & { error?: string }) | null;
  if (!res?.redirect_url) {
    throw new Error(res?.error || "URL pembayaran Midtrans tidak tersedia.");
  }
  try { sessionStorage.removeItem(storageKey); } catch { /* abaikan */ }
  return res;
}

export async function getDriverWithdrawRequests(
  driverId: string
): Promise<DriverWithdrawRequest[]> {
  const { data, error } = await supabase
    .from("driver_withdraw_requests")
    .select("*")
    .eq("driver_id", driverId)
    .order("created_at", { ascending: false })
    .limit(10);

  if (error) throw new Error(error.message || "Riwayat penarikan belum dapat dimuat.");
  return (data ?? []) as DriverWithdrawRequest[];
}

export async function requestDriverWithdraw(input: {
  amount: number;
  payoutMethod: string;
  accountNumber: string;
  accountHolder: string;
  note?: string;
}): Promise<DriverWithdrawRequest> {
  const { data, error } = await supabase.rpc("request_driver_withdraw", {
    p_amount: input.amount,
    p_payout_method: input.payoutMethod.trim(),
    p_account_number: input.accountNumber.trim(),
    p_account_holder: input.accountHolder.trim(),
    p_note: input.note?.trim() || null,
  });

  if (error) {
    throw new Error(error.message || "Gagal mengajukan penarikan saldo.");
  }
  return data as DriverWithdrawRequest;
}

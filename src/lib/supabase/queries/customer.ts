import { supabase } from "@/lib/supabase/client";
import type {
  HeroSlide,
  Menu,
  Merchant,
  MerchantBranch,
  MerchantPromo,
  Order,
  OrderItem,
  PaymentMethod,
  PlatformSettings,
  SavedAddress,
} from "@/types/database";

export interface PublicBranchWithMenus extends MerchantBranch {
  menus: Menu[];
}

export interface PublicMerchant extends Merchant {
  merchant_branches: PublicBranchWithMenus[];
}

export interface PublicMenuWithBranch extends Menu {
  branch: (MerchantBranch & {
    merchants: Merchant | null;
  }) | null;
}

export interface PublicPromoWithBranch extends MerchantPromo {
  branch: {
    id: string;
    branch_name: string;
    merchants: {
      name: string;
      slug: string;
    } | null;
  } | null;
}

export interface CustomerOrderRow extends Order {
  order_items: OrderItem[];
  branch: {
    id: string;
    branch_name: string;
    address_text: string;
    phone_wa: string;
    merchants: {
      name: string;
      slug: string;
    } | null;
  } | null;
  driver: {
    id: string;
    vehicle_brand: string;
    plate_number: string;
    profiles: {
      full_name: string;
      phone: string | null;
    } | null;
  } | null;
}

export interface SupportTicketRow {
  id: string;
  user_id: string;
  message: string;
  status: "open" | "resolved";
  created_at: string;
}

// ============================================================================
// PUBLIC CATALOG
// ============================================================================
export async function getPublicMerchants(): Promise<PublicMerchant[]> {
  const { data, error } = await supabase
    .from("merchants")
    .select(
      `
      *,
      merchant_branches(
        *,
        menus(*)
      )
    `
    )
    .eq("is_active", true)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as PublicMerchant[];
}

export async function getPublicMerchantBySlug(
  slug: string
): Promise<PublicMerchant | null> {
  const { data, error } = await supabase
    .from("merchants")
    .select(
      `
      *,
      merchant_branches(
        *,
        menus(*)
      )
    `
    )
    .eq("slug", slug)
    .eq("is_active", true)
    .maybeSingle();

  if (error) throw error;
  return data as PublicMerchant | null;
}

export async function getPublicMenuById(
  menuId: string
): Promise<PublicMenuWithBranch | null> {
  const { data, error } = await supabase
    .from("menus")
    .select(
      `
      *,
      branch:merchant_branches(
        *,
        merchants(*)
      )
    `
    )
    .eq("id", menuId)
    .maybeSingle();

  if (error) throw error;
  return data as PublicMenuWithBranch | null;
}

export async function getPublicPlatformSettings(): Promise<PlatformSettings> {
  const { data, error } = await supabase
    .from("platform_settings")
    .select("*")
    .eq("id", 1)
    .single();

  if (error) throw error;
  return data as PlatformSettings;
}

export async function getActiveHeroSlides(): Promise<HeroSlide[]> {
  const { data, error } = await supabase
    .from("hero_slides")
    .select("*")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(10);

  if (error) throw error;
  return (data ?? []) as HeroSlide[];
}

export async function getActivePromos(
  branchId?: string
): Promise<PublicPromoWithBranch[]> {
  let query = supabase
    .from("merchant_promos")
    .select(
      `
      *,
      branch:merchant_branches(
        id,
        branch_name,
        merchants(name, slug)
      )
    `
    )
    .eq("is_active", true)
    .order("created_at", { ascending: false });

  if (branchId) {
    query = query.eq("branch_id", branchId);
  }

  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as PublicPromoWithBranch[];
}

// ============================================================================
// SAVED ADDRESSES CRUD
// ============================================================================
export async function getSavedAddresses(
  userId: string
): Promise<SavedAddress[]> {
  const { data, error } = await supabase
    .from("saved_addresses")
    .select("*")
    .eq("user_id", userId)
    .order("is_default", { ascending: false });

  if (error) throw error;
  return (data ?? []) as SavedAddress[];
}

export async function createSavedAddress(input: {
  user_id: string;
  label: string;
  address_text: string;
  landmark?: string;
  lat: number;
  lng: number;
  is_default?: boolean;
}): Promise<SavedAddress> {
  if (input.is_default) {
    await supabase
      .from("saved_addresses")
      .update({ is_default: false })
      .eq("user_id", input.user_id);
  }

  const { data, error } = await supabase
    .from("saved_addresses")
    .insert({
      user_id: input.user_id,
      label: input.label.trim(),
      address_text: input.address_text.trim(),
      landmark: input.landmark?.trim() || null,
      lat: input.lat,
      lng: input.lng,
      is_default: input.is_default ?? false,
    })
    .select("*")
    .single();

  if (error) throw error;
  return data as SavedAddress;
}

export async function setDefaultSavedAddress(
  userId: string,
  addressId: string
): Promise<void> {
  await supabase
    .from("saved_addresses")
    .update({ is_default: false })
    .eq("user_id", userId);

  const { error } = await supabase
    .from("saved_addresses")
    .update({ is_default: true })
    .eq("id", addressId)
    .eq("user_id", userId);

  if (error) throw error;
}

export async function updateSavedAddress(
  userId: string,
  addressId: string,
  input: {
    label: string;
    address_text: string;
    landmark?: string | null;
    lat: number;
    lng: number;
    is_default?: boolean;
  }
): Promise<SavedAddress> {
  if (input.is_default) {
    await supabase
      .from("saved_addresses")
      .update({ is_default: false })
      .eq("user_id", userId);
  }

  const { data, error } = await supabase
    .from("saved_addresses")
    .update({
      label: input.label.trim(),
      address_text: input.address_text.trim(),
      landmark: input.landmark?.trim() || null,
      lat: input.lat,
      lng: input.lng,
      ...(input.is_default !== undefined ? { is_default: input.is_default } : {}),
    })
    .eq("id", addressId)
    .eq("user_id", userId)
    .select("*")
    .single();

  if (error) throw error;
  return data as SavedAddress;
}

export async function deleteSavedAddress(addressId: string): Promise<void> {
  const { error } = await supabase
    .from("saved_addresses")
    .delete()
    .eq("id", addressId);

  if (error) throw error;
}

// ============================================================================
// ORDERS & CHECKOUT
// ============================================================================
export async function createCustomerOrder(input: {
  branch_id: string;
  dropoff_address: string;
  dropoff_lat: number;
  dropoff_lng: number;
  customer_note?: string;
  payment_method: PaymentMethod;
  promo_id?: string | null;
  items: {
    menu_id: string;
    quantity: number;
    item_note?: string;
    selected_options?: Record<string, unknown>;
  }[];
}): Promise<Order> {
  const { data, error } = await supabase.rpc("create_customer_order", {
    p_branch_id: input.branch_id,
    p_dropoff_address: input.dropoff_address,
    p_dropoff_lat: input.dropoff_lat,
    p_dropoff_lng: input.dropoff_lng,
    p_customer_note: input.customer_note ?? null,
    p_payment_method: input.payment_method,
    p_promo_id: input.promo_id ?? null,
    p_items: input.items,
  });

  if (error) throw error;
  return data as Order;
}

export async function getCustomerOrders(
  userId: string
): Promise<CustomerOrderRow[]> {
  const { data, error } = await supabase
    .from("orders")
    .select(
      `
      *,
      order_items(*),
      branch:merchant_branches(
        id,
        branch_name,
        address_text,
        phone_wa,
        merchants(name, slug)
      ),
      driver:drivers(
        id,
        vehicle_brand,
        plate_number,
        profiles(full_name, phone)
      )
    `
    )
    .eq("customer_id", userId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as CustomerOrderRow[];
}

export async function getCustomerOrderById(
  orderId: string
): Promise<CustomerOrderRow | null> {
  const { data, error } = await supabase
    .from("orders")
    .select(
      `
      *,
      order_items(*),
      branch:merchant_branches(
        id,
        branch_name,
        address_text,
        phone_wa,
        merchants(name, slug)
      ),
      driver:drivers(
        id,
        vehicle_brand,
        plate_number,
        profiles(full_name, phone)
      )
    `
    )
    .eq("id", orderId)
    .maybeSingle();

  if (error) throw error;
  return data as CustomerOrderRow | null;
}

export async function cancelCustomerOrder(
  orderId: string,
  reason?: string
): Promise<void> {
  const { error } = await supabase
    .from("orders")
    .update({
      status: "cancelled",
      cancel_reason: reason || "Dibatalkan oleh Pelanggan",
    })
    .eq("id", orderId)
    .eq("status", "pending");

  if (error) throw error;
}

// ============================================================================
// PROFILE & SUPPORT
// ============================================================================
export async function updateCustomerProfile(
  userId: string,
  payload: { full_name: string; phone: string }
): Promise<void> {
  const { error } = await supabase
    .from("profiles")
    .update({
      full_name: payload.full_name.trim(),
      phone: payload.phone.trim() || null,
    })
    .eq("id", userId);

  if (error) throw error;
}

export async function getMySupportTickets(
  userId: string
): Promise<SupportTicketRow[]> {
  const { data, error } = await supabase
    .from("support_tickets")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as SupportTicketRow[];
}

export async function createSupportTicket(
  userId: string,
  message: string
): Promise<SupportTicketRow> {
  const { data, error } = await supabase
    .from("support_tickets")
    .insert({
      user_id: userId,
      message: message.trim(),
    })
    .select("*")
    .single();

  if (error) throw error;
  return data as SupportTicketRow;
}

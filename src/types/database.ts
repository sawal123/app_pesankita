export type ServiceType = "food" | "ride";
export type PaymentMethod = "cod" | "qris";
export type PaymentStatus = "unpaid" | "paid";
export type DriverStatus = "pending" | "active" | "rejected" | "suspended";
export type VehicleType = "motor" | "mobil";
export type WalletLogType =
  | "topup"
  | "commission_cut"
  | "app_fee_cut"
  | "bonus"
  | "withdraw";

export interface Profile {
  id: string;
  full_name: string;
  phone: string | null;
  avatar_url: string | null;
  is_customer: boolean;
  is_merchant: boolean;
  is_driver: boolean;
  is_admin: boolean;
  is_blocked: boolean;
  deleted_at: string | null;
  created_at: string;
}

export interface SavedAddress {
  id: string;
  user_id: string;
  label: string;
  address_text: string;
  landmark: string | null;
  lat: number;
  lng: number;
  is_default: boolean;
}

export interface Driver {
  id: string;
  user_id: string;
  status: DriverStatus;
  rejection_reason: string | null;
  address_domicile: string | null;
  vehicle_type: VehicleType;
  vehicle_brand: string;
  vehicle_year: number | null;
  plate_number: string;
  ktp_url: string | null;
  sim_url: string | null;
  stnk_url: string | null;
  selfie_ktp_url: string | null;
  is_online: boolean;
  has_active_order?: boolean;
  location_updated_at?: string | null;
  location_accuracy_m?: number | null;
  current_lat: number | null;
  current_lng: number | null;
  wallet_balance: number;
  verified_at: string | null;
  last_order_at?: string | null;
  consecutive_rejects?: number;
  daily_reject_count?: number;
  daily_reject_date?: string | null;
  cooldown_until?: string | null;
}

export interface Merchant {
  id: string;
  owner_id: string;
  name: string;
  slug: string;
  description: string | null;
  logo_url: string | null;
  banner_url: string | null;
  is_active: boolean;
  created_at: string;
}

export interface MerchantBranch {
  id: string;
  merchant_id: string;
  branch_name: string;
  phone_wa: string;
  address_text: string;
  district: string | null;
  lat: number;
  lng: number;
  open_time: string;
  close_time: string;
  is_open: boolean;
  is_active: boolean;
}

export interface Menu {
  id: string;
  branch_id: string;
  category: string;
  name: string;
  description: string | null;
  price: number;
  image_url: string | null;
  options: Record<string, unknown> | null;
  is_available: boolean;
  created_at: string;
}

export interface MerchantCategory {
  id: string;
  merchant_id: string;
  name: string;
  sort_order: number;
  created_at: string;
}

export interface Order {
  id: string;
  order_code: string;
  service_type: ServiceType;
  customer_id: string;
  branch_id: string | null;
  driver_id: string | null;
  status: string;
  pickup_address: string;
  pickup_lat: number;
  pickup_lng: number;
  dropoff_address: string;
  dropoff_lat: number;
  dropoff_lng: number;
  recipient_name?: string | null;
  recipient_phone?: string | null;
  customer_note: string | null;
  distance_km: number;
  subtotal_amount: number;
  delivery_fee: number;
  app_fee: number;
  discount_amount: number;
  total_amount: number;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  paid_at: string | null;
  cancel_reason: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface OrderItem {
  id: string;
  order_id: string;
  menu_id: string | null;
  menu_name_snapshot: string;
  unit_price_snapshot: number;
  quantity: number;
  selected_options: Record<string, unknown> | null;
  item_note: string | null;
}

export interface PlatformSettings {
  id: number;
  base_distance_km: number;
  base_delivery_fee: number;
  per_km_fee: number;
  max_driver_radius_km: number;
  commission_percent: number;
  app_fee_percent?: number;
  driver_min_deposit: number;
  enable_cod: boolean;
  enable_qris: boolean;
  qris_image_url: string | null;
  qris_owner_name: string | null;
  service_food_active: boolean;
  service_ride_active: boolean;
  require_online_driver?: boolean;
  offer_timeout_seconds?: number;
  max_consecutive_rejects?: number;
  reject_cooldown_minutes?: number;
  driver_complete_radius_meters?: number;
}

export interface DriverWalletLog {
  id: string;
  driver_id: string;
  order_id: string | null;
  type: WalletLogType;
  amount: number;
  description: string | null;
  created_at: string;
}

export type TopupRequestStatus = "pending" | "approved" | "rejected";

export interface DriverTopupRequest {
  id: string;
  driver_id: string;
  amount: number;
  note: string | null;
  status: TopupRequestStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  payment_method_id?: string | null;
  fee_amount?: number;
  total_payable?: number | null;
  provider_order_id?: string | null;
  payment_url?: string | null;
  created_at: string;
}

export type WithdrawRequestStatus = "pending" | "approved" | "rejected";

export interface DriverWithdrawRequest {
  id: string;
  driver_id: string;
  amount: number;
  payout_method: string;
  account_number: string;
  account_holder: string;
  note: string | null;
  status: WithdrawRequestStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
}

export type PaymentProvider = "midtrans" | "manual";
export type PaymentFeeType = "percent" | "fixed";

export interface PaymentMethodMaster {
  id: string;
  code: string;
  name: string;
  provider: PaymentProvider;
  midtrans_payment_type: string | null;
  fee_type: PaymentFeeType;
  fee_value: number;
  min_amount: number;
  max_amount: number | null;
  description: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface HeroSlide {
  id: string;
  name: string;
  image_url: string;
  link_url: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
}

export type PromoDiscountType = "percent" | "fixed";

export interface MerchantPromo {
  id: string;
  branch_id: string;
  title: string;
  description: string | null;
  discount_type: PromoDiscountType;
  discount_value: number;
  min_order_amount: number;
  is_active: boolean;
  created_at: string;
}

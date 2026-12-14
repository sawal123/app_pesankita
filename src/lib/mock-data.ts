export interface MenuOption {
  name: string;
  choices: { label: string; extraPrice: number }[];
}

export interface MenuItem {
  id: string;
  warungSlug: string;
  warungName: string;
  branchName: string;
  category: string;
  name: string;
  description: string;
  price: number;
  originalPrice?: number;
  rating: number;
  image: string;
  isAvailable: boolean;
  isPopular?: boolean;
  options?: MenuOption[];
}

export interface WarungBranch {
  id: string;
  name: string;
  district: string;
  address: string;
  distanceKm: number;
  etaMinutes: string;
  isOpen: boolean;
  openTime: string;
  closeTime: string;
  deliveryFee: number;
}

export interface Warung {
  id: string;
  slug: string;
  name: string;
  category: string;
  rating: number;
  ratingCount: string;
  promoText?: string;
  promoType?: "success" | "discount" | "neutral";
  startingPrice: number;
  image: string;
  branches: WarungBranch[];
}

export const WARUNGS: Warung[] = [
  {
    id: "w-1",
    slug: "warung-nusantara",
    name: "Warung Nusantara",
    category: "Nasi & Ayam",
    rating: 4.9,
    ratingCount: "435+",
    promoText: "Gratis Ongkir min. Rp50.000",
    promoType: "success",
    startingPrice: 28000,
    image:
      "https://images.unsplash.com/photo-1604908176997-125f25cc6f3d?auto=format&fit=crop&w=800&q=80",
    branches: [
      {
        id: "b-1",
        name: "Kemang",
        district: "Jakarta Selatan",
        address: "Jl. Kemang Raya No. 45, Jakarta Selatan",
        distanceKm: 1.2,
        etaMinutes: "15–25 mnt",
        isOpen: true,
        openTime: "08:00",
        closeTime: "22:00",
        deliveryFee: 5000,
      },
      {
        id: "b-2",
        name: "Senopati",
        district: "Jakarta Selatan",
        address: "Jl. Senopati No. 18, Jakarta Selatan",
        distanceKm: 2.8,
        etaMinutes: "20–30 mnt",
        isOpen: true,
        openTime: "09:00",
        closeTime: "22:00",
        deliveryFee: 8000,
      },
    ],
  },
  {
    id: "w-2",
    slug: "bakmi-sedap",
    name: "Bakmi Sedap",
    category: "Bakmi",
    rating: 4.8,
    ratingCount: "610+",
    promoText: "Diskon 20% Menu Bakmi",
    promoType: "discount",
    startingPrice: 25000,
    image:
      "https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=800&q=80",
    branches: [
      {
        id: "b-3",
        name: "Cipete",
        district: "Jakarta Selatan",
        address: "Jl. Cipete Raya No. 12, Jakarta Selatan",
        distanceKm: 1.8,
        etaMinutes: "20–30 mnt",
        isOpen: true,
        openTime: "07:30",
        closeTime: "21:30",
        deliveryFee: 6000,
      },
    ],
  },
  {
    id: "w-3",
    slug: "dapur-sunda-asli",
    name: "Dapur Sunda Asli",
    category: "Nasi & Ayam",
    rating: 4.7,
    ratingCount: "290+",
    promoText: "Ongkir Rp8.000",
    promoType: "neutral",
    startingPrice: 30000,
    image:
      "https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=800&q=80",
    branches: [
      {
        id: "b-4",
        name: "Tebet",
        district: "Jakarta Selatan",
        address: "Jl. Tebet Barat Dalam No. 9, Jakarta Selatan",
        distanceKm: 3.1,
        etaMinutes: "25–35 mnt",
        isOpen: true,
        openTime: "10:00",
        closeTime: "21:00",
        deliveryFee: 8000,
      },
    ],
  },
];

export const MENUS: MenuItem[] = [
  {
    id: "m-1",
    warungSlug: "warung-nusantara",
    warungName: "Warung Nusantara",
    branchName: "Kemang",
    category: "Nasi & Ayam",
    name: "Ayam Bakar Madu",
    description:
      "Ayam kampung bakar olesan madu hutan asli, disajikan dengan nasi hangat, lalapan segar, dan sambal terasi.",
    price: 38000,
    rating: 4.9,
    image:
      "https://images.unsplash.com/photo-1604908176997-125f25cc6f3d?auto=format&fit=crop&w=800&q=80",
    isAvailable: true,
    isPopular: true,
    options: [
      {
        name: "Level Pedas",
        choices: [
          { label: "Tidak Pedas", extraPrice: 0 },
          { label: "Sedang", extraPrice: 0 },
          { label: "Pedas Nampol", extraPrice: 2000 },
        ],
      },
      {
        name: "Tambahan",
        choices: [
          { label: "Tanpa Tambahan", extraPrice: 0 },
          { label: "Tahu & Tempe Goreng", extraPrice: 6000 },
          { label: "Ekstra Nasi Putih", extraPrice: 5000 },
        ],
      },
    ],
  },
  {
    id: "m-2",
    warungSlug: "bakmi-sedap",
    warungName: "Bakmi Sedap",
    branchName: "Cipete",
    category: "Bakmi",
    name: "Bakmi Ayam Jamur",
    description:
      "Mie kenyal buatan sendiri dengan topping ayam kecap jamur shiitake, pangsit rebus, dan kuah kaldu gurih.",
    price: 28000,
    originalPrice: 35000,
    rating: 4.8,
    image:
      "https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=800&q=80",
    isAvailable: true,
    isPopular: true,
  },
  {
    id: "m-3",
    warungSlug: "dapur-sunda-asli",
    warungName: "Dapur Sunda Asli",
    branchName: "Tebet",
    category: "Nasi & Ayam",
    name: "Nasi Goreng Kampung",
    description:
      "Nasi goreng bumbu terasi khas kampung dengan telur mata sapi, suwiran ayam goreng, dan kerupuk udang.",
    price: 32000,
    rating: 4.7,
    image:
      "https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=800&q=80",
    isAvailable: true,
    isPopular: true,
  },
  {
    id: "m-4",
    warungSlug: "warung-nusantara",
    warungName: "Warung Nusantara",
    branchName: "Senopati",
    category: "Minuman",
    name: "Es Jeruk Peras",
    description:
      "Perasan jeruk Pontianak segar dengan es batu kristal dan sedikit gula aren cair.",
    price: 12000,
    rating: 4.9,
    image:
      "https://images.unsplash.com/photo-1621506289937-a8e4df240d0b?auto=format&fit=crop&w=800&q=80",
    isAvailable: true,
    isPopular: false,
  },
];

export const CUSTOMER_ORDERS = [
  {
    id: "ORD-2408",
    warungName: "Warung Nusantara",
    branchName: "Kemang",
    status: "delivering",
    statusLabel: "Sedang Diantar",
    itemsSummary: "2x Ayam Bakar Madu, 1x Es Jeruk Peras",
    total: 93000,
    createdAt: "Hari ini, 12:18",
    driverName: "Budi Santoso",
    driverPlate: "B 4821 KTP",
    driverPhone: "081234567890",
  },
  {
    id: "ORD-2391",
    warungName: "Bakmi Sedap",
    branchName: "Cipete",
    status: "completed",
    statusLabel: "Selesai",
    itemsSummary: "1x Bakmi Ayam Jamur, 1x Es Teh Manis",
    total: 39000,
    createdAt: "Kemarin, 19:05",
    driverName: "Agus Pratama",
    driverPlate: "B 3102 SXY",
    driverPhone: "081298765432",
  },
  {
    id: "ORD-2344",
    warungName: "Dapur Sunda Asli",
    branchName: "Tebet",
    status: "cancelled",
    statusLabel: "Dibatalkan",
    itemsSummary: "2x Nasi Goreng Kampung",
    total: 72000,
    createdAt: "8 Des 2026, 13:40",
    driverName: "-",
    driverPlate: "-",
    driverPhone: "",
  },
];

export const SAVED_ADDRESSES = [
  {
    id: "addr-1",
    label: "Rumah",
    recipient: "Raka Pratama",
    phone: "0812-8890-1122",
    address: "Jl. Kemang Selatan VIII No. 14, Bangka, Mampang Prapatan",
    landmark: "Pager hitam sebelah minimarket",
    isDefault: true,
  },
  {
    id: "addr-2",
    label: "Kantor",
    recipient: "Raka Pratama",
    phone: "0812-8890-1122",
    address: "Gedung Graha Raya Lt. 3, Jl. Cipete Raya No. 88",
    landmark: "Titip di resepsionis lobi utama",
    isDefault: false,
  },
];

export const VOUCHERS = [
  {
    id: "v-1",
    code: "HEMATONGKIR",
    title: "Gratis Ongkir s/d Rp10.000",
    minSpend: 40000,
    expiresAt: "31 Des 2026",
    description: "Berlaku untuk semua warung jarak maksimal 4 km.",
  },
  {
    id: "v-2",
    code: "KITAPESAN20",
    title: "Diskon 20% Menu Pilihan",
    minSpend: 50000,
    expiresAt: "25 Des 2026",
    description: "Maksimal potongan Rp15.000 di Warung Nusantara & Bakmi Sedap.",
  },
];

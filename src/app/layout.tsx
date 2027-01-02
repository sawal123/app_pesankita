import { DriverProvider } from "@/lib/store/driver-context";
import type { Metadata } from "next";
import { Fira_Code, Plus_Jakarta_Sans, Radio_Canada_Big } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/lib/store/auth-context";
import { CartProvider } from "@/lib/store/cart-context";
import { CapacitorBridge } from "@/components/capacitor/CapacitorBridge";
import { WebPushPrompt } from "@/components/ui/WebPushPrompt";

const radioCanadaBig = Radio_Canada_Big({
  variable: "--font-radio-canada",
  subsets: ["latin"],
  weight: ["600", "700"],
});

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const firaCode = Fira_Code({
  variable: "--font-fira-code",
  subsets: ["latin"],
  weight: ["500"],
});

export const metadata: Metadata = {
  title: "Kita Pesan — Pesan Antar Makanan Lokal",
  description:
    "Kita Pesan adalah layanan pesan-antar makanan lokal berbasis web dan PWA untuk area pinggiran kota.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="id"
      className={`${radioCanadaBig.variable} ${plusJakartaSans.variable} ${firaCode.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-light-background text-light-on-background font-body">
        <AuthProvider>
          <DriverProvider>
          <CapacitorBridge />
          <WebPushPrompt />
          <CartProvider>{children}</CartProvider>
          </DriverProvider>
        </AuthProvider>
      </body>
    </html>
  );
}

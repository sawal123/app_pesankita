import { MerchantProvider } from "@/lib/store/merchant-context";

export default function MerchantLayout({ children }: { children: React.ReactNode }) {
  return <MerchantProvider>{children}</MerchantProvider>;
}

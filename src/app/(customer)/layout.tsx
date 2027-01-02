"use client";
import { useAuth } from "@/lib/store/auth-context";
export default function CustomerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  return (
    <div key={user?.id ?? "guest"} className="contents">
      {children}
    </div>
  );
}

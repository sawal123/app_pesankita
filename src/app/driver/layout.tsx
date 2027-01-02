"use client";
import { useAuth } from "@/lib/store/auth-context";
import { useDriverContext } from "@/lib/store/use-driver-context";
import { merchantError } from "@/lib/utils/merchant";
import { useState } from "react";
export default function DriverLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  const { location } = useDriverContext();
  const [error, setError] = useState("");
  return (
    <div key={user?.id ?? "guest"} className="contents">
      {location.enabled && location.error ? (
        <aside
          className="max-w-md mx-auto bg-light-error-container p-3 text-sm"
          role="status"
        >
          <p>{error || location.error}</p>
          <button
            type="button"
            className="mt-2 rounded-full border px-3 py-1"
            onClick={() =>
              void location
                .refresh()
                .then(() => setError(""))
                .catch((reason) =>
                  setError(merchantError(reason, "GPS belum tersedia.")),
                )
            }
          >
            Perbarui GPS
          </button>
        </aside>
      ) : null}
      {children}
    </div>
  );
}

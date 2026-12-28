"use client";

import React from "react";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="id">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#fdfbf7",
          color: "#1c1917",
          fontFamily: "system-ui, -apple-system, sans-serif",
          padding: "24px",
        }}
      >
        <div
          style={{
            maxWidth: "360px",
            width: "100%",
            borderRadius: "16px",
            border: "1px solid #e7e5e4",
            backgroundColor: "#ffffff",
            padding: "24px",
            textAlign: "center",
          }}
        >
          <h1 style={{ fontSize: "18px", fontWeight: 700, margin: "0 0 8px" }}>
            Terjadi Gangguan Tampilan
          </h1>
          <p style={{ fontSize: "13px", color: "#57534e", margin: "0 0 20px" }}>
            Aplikasi mengalami gangguan sementara saat berpindah halaman.
          </p>
          <button
            type="button"
            onClick={() => {
              reset();
              if (typeof window !== "undefined") {
                window.location.reload();
              }
            }}
            style={{
              width: "100%",
              padding: "11px 16px",
              borderRadius: "9999px",
              border: "none",
              backgroundColor: "#f5c518",
              color: "#1c1917",
              fontWeight: 700,
              fontSize: "14px",
              cursor: "pointer",
            }}
          >
            Muat Ulang Aplikasi
          </button>
        </div>
      </body>
    </html>
  );
}

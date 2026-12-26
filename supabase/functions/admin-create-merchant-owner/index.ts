// ============================================================================
// Edge Function: admin-create-merchant-owner
// Membuat akun pemilik warung baru (auth.users + public.profiles) oleh Admin
// tanpa mengganggu sesi login Admin di browser.
// ============================================================================

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

function adminHeaders(): Record<string, string> {
  return {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
    "Content-Type": "application/json",
  };
}

async function getCallerFromRequest(
  req: Request
): Promise<{ id: string } | null> {
  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return null;

  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SERVICE_KEY, Authorization: authorization },
    });
    if (!res.ok) return null;
    const user = (await res.json()) as { id?: string };
    return user.id ? { id: user.id } : null;
  } catch {
    return null;
  }
}

async function isCallerAdmin(userId: string): Promise<boolean> {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/profiles?id=eq.${userId}&select=is_admin,is_blocked,deleted_at&limit=1`,
    { headers: adminHeaders() }
  );
  if (!res.ok) return false;
  const rows = (await res.json()) as Array<{
    is_admin: boolean;
    is_blocked: boolean;
    deleted_at: string | null;
  }>;
  const p = rows[0];
  return Boolean(p && p.is_admin && !p.is_blocked && !p.deleted_at);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  if (req.method !== "POST") {
    return json({ error: "Method tidak diizinkan." }, 405);
  }

  if (!SUPABASE_URL || !SERVICE_KEY) {
    return json(
      { error: "Konfigurasi server Supabase belum lengkap." },
      500
    );
  }

  try {
    const caller = await getCallerFromRequest(req);
    if (!caller) {
      return json({ error: "Sesi tidak valid. Silakan login ulang." }, 401);
    }

    const adminOk = await isCallerAdmin(caller.id);
    if (!adminOk) {
      return json(
        { error: "Hanya Admin Pusat yang berhak membuat akun pemilik warung." },
        403
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      email?: string;
      password?: string;
      full_name?: string;
      phone?: string;
      role?: "merchant" | "driver";
    };

    const email = (body.email ?? "").trim().toLowerCase();
    const password = body.password ?? "";
    const fullName = (body.full_name ?? "").trim();
    const phone = (body.phone ?? "").trim() || null;
    const role = body.role === "driver" ? "driver" : "merchant";

    if (!fullName) {
      return json({ error: "Nama pemilik warung wajib diisi." }, 400);
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json({ error: "Format email tidak valid." }, 400);
    }
    if (password.length < 6) {
      return json({ error: "Kata sandi minimal 6 karakter." }, 400);
    }

    // 1. Buat akun di Supabase Auth (langsung terkonfirmasi agar siap login)
    const createRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
        },
      }),
    });

    const createPayload = (await createRes.json().catch(() => ({}))) as {
      id?: string;
      email?: string;
      msg?: string;
      error_description?: string;
      message?: string;
    };

    if (!createRes.ok || !createPayload.id) {
      const rawMsg =
        createPayload.msg ||
        createPayload.message ||
        createPayload.error_description ||
        "Gagal membuat akun pemilik warung.";

      if (
        rawMsg.toLowerCase().includes("already been registered") ||
        rawMsg.toLowerCase().includes("already exists") ||
        rawMsg.toLowerCase().includes("duplicate")
      ) {
        return json(
          {
            error:
              "Email sudah terdaftar. Gunakan email lain atau pilih tab 'Pilih Akun yang Ada'.",
          },
          409
        );
      }

      return json({ error: rawMsg }, 400);
    }

    const newUserId = createPayload.id;

    // 2. Pastikan baris public.profiles terisi lengkap & flag peran aktif
    const profilePayload: Record<string, unknown> = {
      id: newUserId,
      full_name: fullName,
      phone,
      is_customer: true,
    };
    if (role === "driver") {
      profilePayload.is_driver = true;
    } else {
      profilePayload.is_merchant = true;
    }

    const upsertRes = await fetch(
      `${SUPABASE_URL}/rest/v1/profiles?on_conflict=id`,
      {
        method: "POST",
        headers: {
          ...adminHeaders(),
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: JSON.stringify(profilePayload),
      }
    );

    if (!upsertRes.ok) {
      const errText = await upsertRes.text().catch(() => "");
      console.error("Gagal upsert profile merchant owner:", errText);
      return json(
        {
          error:
            "Akun berhasil dibuat, namun gagal menyimpan profil pemilik warung.",
        },
        500
      );
    }

    return json({
      user_id: newUserId,
      email: createPayload.email ?? email,
      full_name: fullName,
    });
  } catch (err) {
    console.error("admin-create-merchant-owner error:", err);
    return json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Terjadi kesalahan saat membuat akun pemilik warung.",
      },
      500
    );
  }
});

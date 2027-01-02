/**
 * Kompres gambar di sisi browser menggunakan Canvas hingga ukuran <= maxSizeKB (default 500 KB).
 */
export async function compressImage(
  file: File,
  maxSizeKB = 500,
  maxDimension = 1440,
): Promise<File> {
  if (!file.type.startsWith("image/")) {
    throw new Error("File harus berupa gambar.");
  }

  const maxBytes = maxSizeKB * 1024;
  if (
    !Number.isFinite(maxBytes) || maxBytes <= 0 ||
    !Number.isFinite(maxDimension) || maxDimension < 1
  ) {
    throw new Error("Batas ukuran gambar tidak valid.");
  }
  if (file.size <= maxBytes) {
    return file;
  }

  const bitmap = await createImageBitmap(file);
  let { width, height } = bitmap;

  if (width > maxDimension || height > maxDimension) {
    const ratio = Math.min(maxDimension / width, maxDimension / height);
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }

  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Gagal memproses gambar di browser.");
    for (let attempt = 0; attempt < 8; attempt++) {
      canvas.width = width;
      canvas.height = height;
      ctx.drawImage(bitmap, 0, 0, width, height);
      for (const quality of [0.85, 0.73, 0.61, 0.49, 0.37]) {
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/jpeg", quality)
        );
        if (!blob) throw new Error("Gagal mengompres gambar.");
        if (blob.size <= maxBytes) {
          const baseName = file.name.replace(/\.[^.]+$/, "");
          return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
        }
      }
      const longestEdge = Math.max(width, height);
      if (longestEdge <= 640) break;
      const ratio = Math.max(0.8, 640 / longestEdge);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }
    throw new Error(
      "Foto masih terlalu besar. Pilih foto lain agar dokumen tetap terbaca.",
    );
  } finally {
    bitmap.close();
  }
}

/** Varian yang menerima batas dalam BYTE, dipakai pengunggah dokumen driver. */
export function compressImageFile(
  file: File,
  maxSizeBytes = 500 * 1024,
  maxDimension = 1440,
): Promise<File> {
  return compressImage(file, maxSizeBytes / 1024, maxDimension);
}

export type PrinterConnectionType = "bluetooth" | "usb" | "browser";
export type PrinterPaperSize = "58mm" | "80mm";

export interface BluetoothPrinterDevice {
  name: string;
  address: string;
}

export interface MerchantPrinterSettings {
  connectionType: PrinterConnectionType;
  printerName: string;
  printerDeviceId: string | null;
  paperSize: PrinterPaperSize;
  autoPrint: boolean;
  copies: number;
  showLogo: boolean;
  footerNote: string;
}

export interface ReceiptPrintPayload {
  merchantName: string;
  branchName: string;
  address: string;
  orderCode: string;
  dateTime: string;
  customerName?: string;
  paymentMethod?: string;
  items: { name: string; qty: number; priceText: string }[];
  totalText: string;
  settings: MerchantPrinterSettings;
}

interface NativePrinterBridge {
  hasPermission: () => boolean;
  requestPermission: () => void;
  getPairedPrinters: () => string;
  openBluetoothSettings: () => void;
  printReceipt: (macAddress: string, payloadJson: string) => void;
}

declare global {
  interface Window {
    KitaPesanPrinter?: NativePrinterBridge;
  }
}

export const DEFAULT_PRINTER_SETTINGS: MerchantPrinterSettings = {
  connectionType: "bluetooth",
  printerName: "",
  printerDeviceId: null,
  paperSize: "58mm",
  autoPrint: false,
  copies: 1,
  showLogo: true,
  footerNote: "Terima Kasih sudah memesan melalui aplikasi Kita Pesan",
};

function getStorageKey(branchId: string): string {
  return `kitapesan_merchant_printer_${branchId}`;
}

export function isNativePrinterAvailable(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.KitaPesanPrinter !== "undefined"
  );
}

export function openNativeBluetoothSettings(): void {
  if (isNativePrinterAvailable()) {
    window.KitaPesanPrinter!.openBluetoothSettings();
  }
}

export function loadMerchantPrinterSettings(
  branchId: string
): MerchantPrinterSettings {
  if (typeof window === "undefined") return { ...DEFAULT_PRINTER_SETTINGS };
  try {
    const raw = window.localStorage.getItem(getStorageKey(branchId));
    if (!raw) return { ...DEFAULT_PRINTER_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<MerchantPrinterSettings>;
    return {
      ...DEFAULT_PRINTER_SETTINGS,
      ...parsed,
      paperSize: parsed.paperSize === "80mm" ? "80mm" : "58mm",
      connectionType:
        parsed.connectionType === "usb" || parsed.connectionType === "browser"
          ? parsed.connectionType
          : "bluetooth",
      copies:
        typeof parsed.copies === "number" &&
        parsed.copies >= 1 &&
        parsed.copies <= 3
          ? parsed.copies
          : 1,
      footerNote:
        !parsed.footerNote ||
        parsed.footerNote === "Terima kasih sudah memesan!"
          ? DEFAULT_PRINTER_SETTINGS.footerNote
          : parsed.footerNote,
    };
  } catch {
    return { ...DEFAULT_PRINTER_SETTINGS };
  }
}

export function saveMerchantPrinterSettings(
  branchId: string,
  settings: MerchantPrinterSettings
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      getStorageKey(branchId),
      JSON.stringify(settings)
    );
  } catch {
    // Abaikan jika storage penuh
  }
}

function requestNativeBluetoothPermission(): Promise<boolean> {
  return new Promise((resolve) => {
    if (!isNativePrinterAvailable()) {
      resolve(false);
      return;
    }
    if (window.KitaPesanPrinter!.hasPermission()) {
      resolve(true);
      return;
    }

    let settled = false;
    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener("kp:bluetoothPermission", handler);
      resolve(window.KitaPesanPrinter?.hasPermission() ?? false);
    }, 20000);

    const handler = (e: Event) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      window.removeEventListener("kp:bluetoothPermission", handler);
      const detail = (e as CustomEvent<{ granted?: boolean }>).detail;
      resolve(Boolean(detail?.granted));
    };

    window.addEventListener("kp:bluetoothPermission", handler);
    window.KitaPesanPrinter!.requestPermission();
  });
}

export async function listNativeBluetoothPrinters(): Promise<
  BluetoothPrinterDevice[]
> {
  if (!isNativePrinterAvailable()) {
    throw new Error("Bridge Bluetooth native hanya tersedia di aplikasi Android (APK).");
  }

  const granted = await requestNativeBluetoothPermission();
  if (!granted) {
    throw new Error(
      "Izin Bluetooth ditolak. Aktifkan izin Perangkat Terdekat di Pengaturan HP lalu coba lagi."
    );
  }

  const raw = window.KitaPesanPrinter!.getPairedPrinters();
  const parsed = JSON.parse(raw) as {
    ok?: boolean;
    devices?: BluetoothPrinterDevice[];
    error?: string;
  };

  if (!parsed.ok) {
    throw new Error(
      parsed.error || "Gagal membaca daftar perangkat Bluetooth."
    );
  }

  return parsed.devices ?? [];
}

export async function scanBluetoothPrinter(): Promise<{
  id: string;
  name: string;
} | null> {
  if (typeof navigator === "undefined") return null;
  const nav = navigator as Navigator & {
    bluetooth?: {
      requestDevice: (options: {
        acceptAllDevices: boolean;
        optionalServices?: string[];
      }) => Promise<{ id: string; name?: string }>;
    };
  };

  if (!nav.bluetooth || typeof nav.bluetooth.requestDevice !== "function") {
    throw new Error(
      "Browser ini belum mendukung scan Bluetooth langsung. Gunakan aplikasi Android (APK) Kita Pesan untuk koneksi Bluetooth printer thermal."
    );
  }

  const device = await nav.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: ["000018f0-0000-1000-8000-00805f9b34fb"],
  });

  return {
    id: device.id,
    name: device.name || "Printer Thermal Bluetooth",
  };
}

export function printReceiptNativeBluetooth(
  payload: ReceiptPrintPayload
): Promise<{ ok: boolean; message: string }> {
  return new Promise((resolve) => {
    if (!isNativePrinterAvailable()) {
      resolve({
        ok: false,
        message: "Printer Bluetooth native hanya tersedia di aplikasi Android (APK).",
      });
      return;
    }

    const mac = payload.settings.printerDeviceId;
    if (!mac) {
      resolve({
        ok: false,
        message:
          "Pilih perangkat printer Bluetooth terlebih dahulu dengan tombol Cari Printer.",
      });
      return;
    }

    let settled = false;
    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener("kp:printerResult", handler);
      resolve({
        ok: false,
        message: "Waktu tunggu koneksi printer habis. Pastikan printer menyala.",
      });
    }, 15000);

    const handler = (e: Event) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      window.removeEventListener("kp:printerResult", handler);
      const detail = (e as CustomEvent<{ ok?: boolean; message?: string }>)
        .detail;
      resolve({
        ok: Boolean(detail?.ok),
        message:
          detail?.message ||
          (detail?.ok ? "Struk berhasil dicetak." : "Gagal mencetak struk."),
      });
    };

    window.addEventListener("kp:printerResult", handler);

    const body = JSON.stringify({
      merchantName: payload.merchantName,
      branchName: payload.branchName,
      address: payload.address,
      orderCode: payload.orderCode,
      dateTime: payload.dateTime,
      customerName: payload.customerName ?? "",
      paymentMethod: payload.paymentMethod ?? "",
      items: payload.items,
      totalText: payload.totalText,
      paperSize: payload.settings.paperSize,
      copies: payload.settings.copies,
      footerNote: payload.settings.footerNote,
    });

    window.KitaPesanPrinter!.printReceipt(mac, body);
  });
}

export async function printReceiptSmart(
  payload: ReceiptPrintPayload
): Promise<{ ok: boolean; message: string }> {
  if (
    isNativePrinterAvailable() &&
    payload.settings.connectionType === "bluetooth"
  ) {
    return printReceiptNativeBluetooth(payload);
  }

  const ok = printReceiptBrowser(payload);
  return ok
    ? { ok: true, message: "Dialog cetak browser dibuka." }
    : {
        ok: false,
        message:
          "Popup cetak diblokir browser. Izinkan popup untuk mencetak struk.",
      };
}

export function printReceiptBrowser(payload: ReceiptPrintPayload): boolean {
  if (typeof window === "undefined") return false;
  const widthMm = payload.settings.paperSize === "80mm" ? 80 : 58;
  const win = window.open("", "_blank", "width=380,height=600");
  if (!win) return false;

  const escape = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]!);
  const itemsHtml = payload.items
    .map(
      (item) =>
        `<div class="row"><span>${escape(item.qty)}x ${escape(item.name)}</span><span>${escape(item.priceText)}</span></div>`
    )
    .join("");

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Struk ${escape(payload.orderCode)} - ${escape(payload.merchantName)}</title>
  <style>
    @page { size: ${widthMm}mm auto; margin: 2mm; }
    * { box-sizing: border-box; }
    body {
      width: ${widthMm - 4}mm;
      margin: 0 auto;
      font-family: 'Courier New', monospace;
      font-size: ${widthMm === 80 ? "12px" : "11px"};
      color: #000;
      line-height: 1.35;
    }
    .center { text-align: center; }
    .bold { font-weight: bold; }
    .divider { border-top: 1px dashed #000; margin: 6px 0; }
    .row { display: flex; justify-content: space-between; gap: 6px; }
  </style>
</head>
<body>
  <div class="center bold" style="font-size: 13px;">${escape(payload.merchantName)}</div>
  <div class="center">${escape(payload.branchName)}</div>
  <div class="center" style="font-size: 10px;">${escape(payload.address)}</div>
  <div class="divider"></div>
  <div class="row"><span>No. Order</span><span class="bold">${escape(payload.orderCode)}</span></div>
  <div class="row"><span>Waktu</span><span>${escape(payload.dateTime)}</span></div>
  ${payload.customerName ? `<div class="row"><span>Pembeli</span><span>${escape(payload.customerName)}</span></div>` : ""}
  ${payload.paymentMethod ? `<div class="row"><span>Bayar</span><span>${escape(payload.paymentMethod.toUpperCase())}</span></div>` : ""}
  <div class="divider"></div>
  ${itemsHtml}
  <div class="divider"></div>
  <div class="row bold"><span>TOTAL</span><span>${escape(payload.totalText)}</span></div>
  <div class="divider"></div>
  <div class="center" style="margin-top: 6px;">${escape(payload.settings.footerNote || "Terima Kasih sudah memesan melalui aplikasi Kita Pesan")}</div>
  <script>
    window.onload = function() {
      window.print();
      setTimeout(function() { window.close(); }, 400);
    };
  </script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}

export function printSampleReceipt(params: {
  merchantName: string;
  branchName: string;
  address: string;
  settings: MerchantPrinterSettings;
}): Promise<{ ok: boolean; message: string }> {
  const nowStr = new Date().toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  return printReceiptSmart({
    merchantName: params.merchantName,
    branchName: params.branchName,
    address: params.address,
    orderCode: "#TES-STRUK",
    dateTime: nowStr,
    paymentMethod: "COD",
    items: [
      { name: "Kopi Susu", qty: 1, priceText: "Rp20.000" },
      { name: "Roti Bakar", qty: 1, priceText: "Rp15.000" },
    ],
    totalText: "Rp35.000",
    settings: params.settings,
  });
}

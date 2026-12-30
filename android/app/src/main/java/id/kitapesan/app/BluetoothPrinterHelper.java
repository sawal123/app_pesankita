package id.kitapesan.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import androidx.core.content.ContextCompat;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

public class BluetoothPrinterHelper {
    private static final UUID SPP_UUID = UUID.fromString(
        "00001101-0000-1000-8000-00805F9B34FB"
    );
    private static final ExecutorService EXECUTOR =
        Executors.newSingleThreadExecutor();
    private static final Handler MAIN_HANDLER = new Handler(
        Looper.getMainLooper()
    );

    public interface PrintCallback {
        void onResult(boolean ok, String message);
    }

    public static boolean hasBluetoothPermission(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return (
                ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.BLUETOOTH_CONNECT
                ) ==
                PackageManager.PERMISSION_GRANTED
            );
        }
        return true;
    }

    private static BluetoothAdapter getAdapter(Context context) {
        BluetoothManager manager = (BluetoothManager) context.getSystemService(
            Context.BLUETOOTH_SERVICE
        );
        if (manager != null && manager.getAdapter() != null) {
            return manager.getAdapter();
        }
        return BluetoothAdapter.getDefaultAdapter();
    }

    @SuppressLint("MissingPermission")
    public static String getPairedDevicesJson(Context context) {
        JSONObject result = new JSONObject();
        try {
            if (!hasBluetoothPermission(context)) {
                result.put("ok", false);
                result.put("needsPermission", true);
                result.put(
                    "error",
                    "Izin Bluetooth belum diberikan. Silakan izinkan akses Perangkat Terdekat."
                );
                return result.toString();
            }

            BluetoothAdapter adapter = getAdapter(context);
            if (adapter == null) {
                result.put("ok", false);
                result.put("error", "Perangkat ini tidak memiliki fitur Bluetooth.");
                return result.toString();
            }

            if (!adapter.isEnabled()) {
                result.put("ok", false);
                result.put(
                    "error",
                    "Bluetooth HP sedang mati. Aktifkan Bluetooth lalu coba lagi."
                );
                return result.toString();
            }

            JSONArray arr = new JSONArray();
            Set<BluetoothDevice> bonded = adapter.getBondedDevices();
            if (bonded != null) {
                for (BluetoothDevice dev : bonded) {
                    JSONObject item = new JSONObject();
                    String name = dev.getName();
                    item.put(
                        "name",
                        (name != null && !name.trim().isEmpty())
                            ? name.trim()
                            : "Perangkat Bluetooth"
                    );
                    item.put("address", dev.getAddress());
                    arr.put(item);
                }
            }

            result.put("ok", true);
            result.put("devices", arr);
            return result.toString();
        } catch (Exception e) {
            try {
                result.put("ok", false);
                result.put(
                    "error",
                    e.getMessage() != null
                        ? e.getMessage()
                        : "Gagal membaca daftar perangkat Bluetooth."
                );
            } catch (Exception ignored) {}
            return result.toString();
        }
    }

    @SuppressLint("MissingPermission")
    public static void printReceiptAsync(
        Context context,
        String macAddress,
        String payloadJson,
        PrintCallback callback
    ) {
        EXECUTOR.execute(() -> {
            if (!hasBluetoothPermission(context)) {
                postResult(
                    callback,
                    false,
                    "Izin Bluetooth belum diberikan. Silakan izinkan akses Bluetooth terlebih dahulu."
                );
                return;
            }

            if (macAddress == null || macAddress.trim().isEmpty()) {
                postResult(
                    callback,
                    false,
                    "Alamat Bluetooth printer belum dipilih. Klik Cari Printer terlebih dahulu."
                );
                return;
            }

            BluetoothAdapter adapter = getAdapter(context);
            if (adapter == null || !adapter.isEnabled()) {
                postResult(
                    callback,
                    false,
                    "Bluetooth HP sedang mati. Aktifkan Bluetooth lalu coba cetak lagi."
                );
                return;
            }

            BluetoothSocket socket = null;
            try {
                JSONObject payload = new JSONObject(payloadJson);
                String paperSize = payload.optString("paperSize", "58mm");
                int copies = Math.max(1, Math.min(3, payload.optInt("copies", 1)));
                byte[] receiptBytes = buildEscPosBytes(payload, paperSize);

                BluetoothDevice device = adapter.getRemoteDevice(
                    macAddress.trim()
                );

                try {
                    if (adapter.isDiscovering()) {
                        adapter.cancelDiscovery();
                    }
                } catch (Exception ignored) {}

                try {
                    socket = device.createRfcommSocketToServiceRecord(SPP_UUID);
                    socket.connect();
                } catch (IOException primaryEx) {
                    closeQuietly(socket);
                    // Fallback untuk beberapa printer thermal OEM (RPP02N / EPPOS / Panda)
                    Method m = device
                        .getClass()
                        .getMethod("createRfcommSocket", int.class);
                    socket = (BluetoothSocket) m.invoke(device, 1);
                    if (socket != null) {
                        socket.connect();
                    } else {
                        throw primaryEx;
                    }
                }

                OutputStream os = socket.getOutputStream();
                for (int i = 0; i < copies; i++) {
                    os.write(receiptBytes);
                    os.flush();
                    if (i + 1 < copies) {
                        Thread.sleep(450);
                    }
                }
                Thread.sleep(350);
                postResult(
                    callback,
                    true,
                    "Struk berhasil dicetak ke printer Bluetooth."
                );
            } catch (Exception e) {
                String msg = e.getMessage();
                postResult(
                    callback,
                    false,
                    "Gagal mencetak ke printer Bluetooth. Pastikan printer menyala & terhubung. (" +
                    (msg != null ? msg : "koneksi terputus") +
                    ")"
                );
            } finally {
                closeQuietly(socket);
            }
        });
    }

    private static byte[] buildEscPosBytes(JSONObject payload, String paperSize)
        throws IOException {
        int cols = "80mm".equals(paperSize) ? 48 : 32;
        ByteArrayOutputStream out = new ByteArrayOutputStream();

        // ESC @ (Reset printer)
        out.write(new byte[] { 0x1B, 0x40 });

        // Header (Center + Bold)
        out.write(new byte[] { 0x1B, 0x61, 0x01 }); // Center
        out.write(new byte[] { 0x1B, 0x45, 0x01 }); // Bold ON
        writeLine(out, payload.optString("merchantName", "Kita Pesan"));
        out.write(new byte[] { 0x1B, 0x45, 0x00 }); // Bold OFF

        String branchName = payload.optString("branchName", "");
        if (!branchName.isEmpty()) {
            writeLine(out, branchName);
        }
        String address = payload.optString("address", "");
        if (!address.isEmpty()) {
            writeWrapped(out, address, cols);
        }

        // Body (Left align)
        out.write(new byte[] { 0x1B, 0x61, 0x00 }); // Left
        writeLine(out, repeat('-', cols));

        String orderCode = payload.optString("orderCode", "#TES-STRUK");
        String dateTime = payload.optString("dateTime", "");
        String customerName = payload.optString("customerName", "");
        String paymentMethod = payload.optString("paymentMethod", "");

        writePair(out, "No. Order", orderCode, cols);
        if (!dateTime.isEmpty()) writePair(out, "Waktu", dateTime, cols);
        if (!customerName.isEmpty()) writePair(out, "Pembeli", customerName, cols);
        if (!paymentMethod.isEmpty()) writePair(out, "Bayar", paymentMethod.toUpperCase(), cols);

        writeLine(out, repeat('-', cols));

        JSONArray items = payload.optJSONArray("items");
        if (items != null) {
            for (int i = 0; i < items.length(); i++) {
                JSONObject item = items.optJSONObject(i);
                if (item == null) continue;
                String itemName = item.optString("name", "Menu");
                int qty = item.optInt("qty", 1);
                String priceStr = item.optString("priceText", "");
                String left = qty + "x " + itemName;
                if (left.length() + priceStr.length() + 1 <= cols) {
                    writePair(out, left, priceStr, cols);
                } else {
                    writeWrapped(out, left, cols);
                    writePair(out, "", priceStr, cols);
                }
            }
        }

        writeLine(out, repeat('-', cols));

        String totalText = payload.optString("totalText", "");
        out.write(new byte[] { 0x1B, 0x45, 0x01 }); // Bold ON
        writePair(out, "TOTAL", totalText, cols);
        out.write(new byte[] { 0x1B, 0x45, 0x00 }); // Bold OFF

        writeLine(out, repeat('-', cols));

        // Footer (Center)
        String footerNote = payload.optString(
            "footerNote",
            "Terima Kasih sudah memesan melalui aplikasi Kita Pesan"
        );
        if (!footerNote.isEmpty()) {
            out.write(new byte[] { 0x1B, 0x61, 0x01 });
            writeWrapped(out, footerNote, cols);
        }

        // Feed 4 lines + partial cut (aman di printer tanpa cutter)
        out.write(new byte[] { 0x0A, 0x0A, 0x0A, 0x0A });
        out.write(new byte[] { 0x1D, 0x56, 0x42, 0x00 });

        return out.toByteArray();
    }

    private static void writeLine(ByteArrayOutputStream out, String text)
        throws IOException {
        out.write((sanitizeAscii(text) + "\n").getBytes(StandardCharsets.UTF_8));
    }

    private static void writePair(
        ByteArrayOutputStream out,
        String left,
        String right,
        int cols
    ) throws IOException {
        String l = sanitizeAscii(left);
        String r = sanitizeAscii(right);
        int spaces = Math.max(1, cols - l.length() - r.length());
        if (l.length() + r.length() + 1 > cols) {
            int maxLeft = Math.max(4, cols - r.length() - 1);
            l = l.substring(0, Math.min(l.length(), maxLeft));
            spaces = Math.max(1, cols - l.length() - r.length());
        }
        writeLine(out, l + repeat(' ', spaces) + r);
    }

    private static void writeWrapped(
        ByteArrayOutputStream out,
        String text,
        int cols
    ) throws IOException {
        String clean = sanitizeAscii(text);
        int pos = 0;
        while (pos < clean.length()) {
            int end = Math.min(pos + cols, clean.length());
            writeLine(out, clean.substring(pos, end).trim());
            pos = end;
        }
    }

    private static String repeat(char ch, int count) {
        StringBuilder sb = new StringBuilder(Math.max(0, count));
        for (int i = 0; i < count; i++) sb.append(ch);
        return sb.toString();
    }

    private static String sanitizeAscii(String input) {
        if (input == null) return "";
        return input
            .replace("\u2022", "-")
            .replace("\u00D7", "x")
            .replace("\u2013", "-")
            .replace("\u2014", "-")
            .replace("\u00A0", " ");
    }

    private static void postResult(
        PrintCallback callback,
        boolean ok,
        String message
    ) {
        MAIN_HANDLER.post(() -> {
            if (callback != null) {
                callback.onResult(ok, message);
            }
        });
    }

    private static void closeQuietly(BluetoothSocket socket) {
        if (socket != null) {
            try {
                socket.close();
            } catch (IOException ignored) {}
        }
    }
}

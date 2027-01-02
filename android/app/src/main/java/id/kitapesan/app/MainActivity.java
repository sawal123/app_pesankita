package id.kitapesan.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import androidx.core.app.ActivityCompat;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int REQ_BLUETOOTH_PERMISSIONS = 4102;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(DriverLocationPlugin.class);
        super.onCreate(savedInstanceState);
        OrderAlarmHelper.ensureUrgentChannel(this);
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge()
                .getWebView()
                .addJavascriptInterface(new AlarmJsBridge(), "KitaPesanAlarm");
            getBridge()
                .getWebView()
                .addJavascriptInterface(
                    new PrinterJsBridge(),
                    "KitaPesanPrinter"
                );
        }
        handleAlarmIntent(getIntent());
    }

    @Override
    public void onResume() {
        super.onResume();
        OrderAlarmHelper.stopAlarm();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleAlarmIntent(intent);
    }

    @Override
    public void onRequestPermissionsResult(
        int requestCode,
        String[] permissions,
        int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_BLUETOOTH_PERMISSIONS) {
            boolean granted =
                grantResults != null &&
                grantResults.length > 0 &&
                grantResults[0] == PackageManager.PERMISSION_GRANTED;
            dispatchJsEvent(
                "kp:bluetoothPermission",
                "{\"granted\":" + granted + "}"
            );
        }
    }

    private void dispatchJsEvent(String eventName, String jsonDetail) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        getBridge()
            .getWebView()
            .post(() ->
                getBridge()
                    .getWebView()
                    .evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('" +
                        eventName +
                        "', { detail: " +
                        jsonDetail +
                        " }));",
                        null
                    )
            );
    }

    private class AlarmJsBridge {
        @JavascriptInterface
        public void play() {
            OrderAlarmHelper.playAlarmSoundAndVibrate(getApplicationContext());
        }

        @JavascriptInterface
        public void stop() {
            OrderAlarmHelper.stopAlarm();
        }
    }

    private class PrinterJsBridge {
        @JavascriptInterface
        public boolean hasPermission() {
            return BluetoothPrinterHelper.hasBluetoothPermission(
                getApplicationContext()
            );
        }

        @JavascriptInterface
        public void requestPermission() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                runOnUiThread(() ->
                    ActivityCompat.requestPermissions(
                        MainActivity.this,
                        new String[] {
                            Manifest.permission.BLUETOOTH_CONNECT,
                            Manifest.permission.BLUETOOTH_SCAN,
                        },
                        REQ_BLUETOOTH_PERMISSIONS
                    )
                );
            } else {
                dispatchJsEvent("kp:bluetoothPermission", "{\"granted\":true}");
            }
        }

        @JavascriptInterface
        public String getPairedPrinters() {
            return BluetoothPrinterHelper.getPairedDevicesJson(
                getApplicationContext()
            );
        }

        @JavascriptInterface
        public void openBluetoothSettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(
                        Settings.ACTION_BLUETOOTH_SETTINGS
                    );
                    startActivity(intent);
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void printReceipt(String macAddress, String payloadJson) {
            BluetoothPrinterHelper.printReceiptAsync(
                getApplicationContext(),
                macAddress,
                payloadJson,
                (ok, message) -> {
                    try {
                        JSONObject res = new JSONObject();
                        res.put("ok", ok);
                        res.put("message", message);
                        dispatchJsEvent("kp:printerResult", res.toString());
                    } catch (Exception ignored) {}
                }
            );
        }
    }

    private void handleAlarmIntent(Intent intent) {
        if (intent == null) return;
        String route = intent.getStringExtra(OrderAlarmHelper.EXTRA_ROUTE);
        if (route != null && route.startsWith("/")) {
            OrderAlarmHelper.stopAlarm();
            intent.removeExtra(OrderAlarmHelper.EXTRA_ROUTE);
            if (getBridge() != null && getBridge().getWebView() != null) {
                final String safeRoute = route.replace("'", "\\'");
                getBridge()
                    .getWebView()
                    .post(() ->
                        getBridge()
                            .getWebView()
                            .evaluateJavascript(
                                "window.dispatchEvent(new CustomEvent('kp:navigate', { detail: '" +
                                safeRoute +
                                "' }));",
                                null
                            )
                    );
            }
        }
    }
}

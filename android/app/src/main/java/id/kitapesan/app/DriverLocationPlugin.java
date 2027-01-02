package id.kitapesan.app;

import android.Manifest;
import android.content.Intent;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Handler;
import android.os.Looper;
import android.os.Bundle;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(name = "DriverLocation", permissions = {
    @Permission(alias = "location", strings = {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION})
})
public class DriverLocationPlugin extends Plugin {
    @PluginMethod public void getCurrentPosition(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "locationPermission");
            return;
        }
        capture(call);
    }

    @PermissionCallback private void locationPermission(PluginCall call) {
        if (getPermissionState("location") == PermissionState.GRANTED) capture(call);
        else call.reject("Izinkan lokasi presisi untuk menggunakan mode driver.");
    }

    private void capture(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            LocationManager manager = (LocationManager) getContext().getSystemService(android.content.Context.LOCATION_SERVICE);
            Handler handler = new Handler(Looper.getMainLooper());
            final boolean[] finished = {false};
            final Runnable[] timeout = new Runnable[1];
            LocationListener listener = new LocationListener() {
                @Override public void onLocationChanged(Location location) {
                    if (finished[0] || !DriverLocationService.usable(location, 10000)) return;
                    finished[0] = true;
                    manager.removeUpdates(this);
                    if (timeout[0] != null) handler.removeCallbacks(timeout[0]);
                    call.resolve(DriverLocationService.toJson(location));
                }
                @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
                @Override public void onProviderEnabled(String provider) {}
                @Override public void onProviderDisabled(String provider) {}
            };
            timeout[0] = () -> {
                if (finished[0]) return;
                finished[0] = true; manager.removeUpdates(listener);
                call.reject("GPS belum akurat. Aktifkan lokasi presisi dan coba di tempat terbuka.");
            };
            try {
                for (String provider : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                    if (manager.isProviderEnabled(provider)) {
                        Location last = manager.getLastKnownLocation(provider);
                        if (DriverLocationService.usable(last, 10000)) {listener.onLocationChanged(last); return;}
                        manager.requestLocationUpdates(provider, 1000, 0, listener, Looper.getMainLooper());
                    }
                }
                handler.postDelayed(timeout[0], 12000);
            } catch (Exception error) {
                finished[0] = true; manager.removeUpdates(listener);
                call.reject("Lokasi tidak tersedia. Periksa izin dan pengaturan GPS.");
            }
        });
    }

    @PluginMethod public void start(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            call.reject("Izinkan lokasi presisi melalui tombol Perbarui GPS."); return;
        }
        String url = call.getString("url", "");
        String token = call.getString("token", "");
        String key = call.getString("key", "");
        String user = call.getString("userId", "");
        try {
            java.net.URI uri = new java.net.URI(url);
            if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null || uri.getQuery() != null || uri.getFragment() != null || token.isEmpty() || key.isEmpty() || user.isEmpty()) throw new Exception();
            Intent intent = new Intent(getContext(), DriverLocationService.class);
            intent.putExtra("url", url.replaceAll("/+$", "")); intent.putExtra("token", token);
            intent.putExtra("key", key); intent.putExtra("userId", user);
            ContextCompat.startForegroundService(getContext(), intent);
            call.resolve();
        } catch (Exception error) {call.reject("GPS latar belakang belum dapat dimulai. Buka aplikasi dan perbarui GPS.");}
    }

    @PluginMethod public void stop(PluginCall call) {
        getContext().stopService(new Intent(getContext(), DriverLocationService.class));
        DriverLocationService.clearState(); call.resolve();
    }

    @PluginMethod public void getStatus(PluginCall call) {
        JSObject result = new JSObject();
        result.put("running", DriverLocationService.running);
        result.put("error", DriverLocationService.lastError);
        result.put("userId", DriverLocationService.userId);
        Location latest = DriverLocationService.latest;
        if (latest != null) result.put("fix", DriverLocationService.toJson(latest));
        call.resolve(result);
    }
}

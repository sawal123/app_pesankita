package id.kitapesan.app;

import android.app.*;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.location.*;
import android.os.*;
import com.getcapacitor.JSObject;
import org.json.JSONObject;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.atomic.AtomicBoolean;

/** Visible, user-initiated tracking. Credentials remain in memory and never enter logs/storage. */
public class DriverLocationService extends Service implements LocationListener {
    private static final String CHANNEL = "driver_location";
    private static final int NOTIFICATION = 7401;
    static volatile boolean running = false;
    static volatile Location latest;
    static volatile String lastError = "";
    static volatile String userId = "";
    private volatile String endpoint = "", token = "", key = "";
    private volatile HttpURLConnection connection;
    private final AtomicBoolean sending = new AtomicBoolean(false);
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private LocationManager manager;
    private long lastSend = 0;
    private volatile int latestStartId = 0;

    static void clearState() {latest = null; lastError = ""; userId = ""; running = false;}
    static boolean usable(Location location, long maxAge) {
        if (location == null || !location.hasAccuracy() || !Float.isFinite(location.getAccuracy()) || location.getAccuracy() < 0 || location.getAccuracy() > 100) return false;
        long age = (SystemClock.elapsedRealtimeNanos() - location.getElapsedRealtimeNanos()) / 1000000;
        return age >= 0 && age <= maxAge && Double.isFinite(location.getLatitude()) && Math.abs(location.getLatitude()) <= 90 && Double.isFinite(location.getLongitude()) && Math.abs(location.getLongitude()) <= 180;
    }
    static JSObject toJson(Location location) {
        JSObject result = new JSObject();result.put("lat", location.getLatitude());result.put("lng", location.getLongitude());
        result.put("accuracy", location.getAccuracy());result.put("timestamp", location.getTime());return result;
    }
    private Notification notification(String message) {
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent action = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        return builder.setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle("Lokasi driver Kita Pesan").setContentText(message)
            .setContentIntent(action).setOngoing(true).setCategory(Notification.CATEGORY_SERVICE).build();
    }
    @Override public void onCreate() {
        super.onCreate();manager = (LocationManager) getSystemService(LOCATION_SERVICE);
        NotificationManager notifications = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) notifications.createNotificationChannel(new NotificationChannel(CHANNEL, "Lokasi driver aktif", NotificationManager.IMPORTANCE_LOW));
    }
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {stopSelf(); return START_NOT_STICKY;}
        latestStartId = startId;
        String nextUser = intent.getStringExtra("userId");
        if (!userId.equals(nextUser)) latest = null;
        userId = nextUser == null ? "" : nextUser;
        endpoint = intent.getStringExtra("url");token = intent.getStringExtra("token");key = intent.getStringExtra("key");lastError = "";
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION, notification("GPS aktif saat Online atau mengantar. Buka aplikasi untuk mengatur."), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            else startForeground(NOTIFICATION, notification("GPS driver sedang aktif."));
            ((NotificationManager)getSystemService(NOTIFICATION_SERVICE)).cancel(NOTIFICATION + 1);
            running = true;
            manager.removeUpdates(this);
            for (String provider : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                if (manager.isProviderEnabled(provider)) manager.requestLocationUpdates(provider, 5000, 0, this, Looper.getMainLooper());
            }
        } catch (Exception error) {lastError = "GPS dihentikan. Periksa izin lokasi di aplikasi.";stopSelf();}
        return START_NOT_STICKY;
    }
    @Override public void onLocationChanged(Location location) {
        if (!running || !usable(location, 30000)) return;
        if (latest != null && latest.getElapsedRealtimeNanos() > location.getElapsedRealtimeNanos()) return;
        latest = new Location(location);
        if (SystemClock.elapsedRealtime() - lastSend < 4000 || !sending.compareAndSet(false, true)) return;
        lastSend = SystemClock.elapsedRealtime();
        String currentToken = token, currentEndpoint = endpoint, currentKey = key, currentUser = userId;
        final int sampleStartId = latestStartId;
        worker.execute(() -> {
            HttpURLConnection request = null;
            try {
                if (!running || !currentUser.equals(userId)) return;
                request = (HttpURLConnection) new URL(currentEndpoint + "/functions/v1/driver-location").openConnection();
                connection = request;request.setInstanceFollowRedirects(false);
                request.setConnectTimeout(5000);request.setReadTimeout(5000);request.setRequestMethod("POST");request.setDoOutput(true);
                request.setRequestProperty("Content-Type", "application/json");request.setRequestProperty("apikey", currentKey);request.setRequestProperty("Authorization", "Bearer " + currentToken);
                JSONObject body = new JSONObject();body.put("p_lat", location.getLatitude());body.put("p_lng", location.getLongitude());
                body.put("p_accuracy_m", location.getAccuracy());java.text.SimpleDateFormat format = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US);format.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
                body.put("p_observed_at", format.format(new java.util.Date(location.getTime())));body.put("p_tracking", true);
                try (java.io.OutputStream stream = request.getOutputStream()) {stream.write(body.toString().getBytes(StandardCharsets.UTF_8));}
                int status = request.getResponseCode();
                if (currentUser.equals(userId) && currentToken.equals(token)) {
                    if (status == 401 || status == 403 || status == 400) {
                        lastError = "Sesi atau izin GPS berakhir. Buka aplikasi untuk melanjutkan.";
                        ((NotificationManager)getSystemService(NOTIFICATION_SERVICE)).notify(NOTIFICATION + 1, notification(lastError));stopSelf(sampleStartId);
                    } else if (status >= 200 && status < 300) lastError = "";
                    else lastError = "Pengiriman GPS tertunda. Periksa koneksi internet.";
                }
            } catch (Exception error) {if (currentUser.equals(userId) && currentToken.equals(token)) lastError = "Pengiriman GPS tertunda. Periksa koneksi internet.";}
            finally {if (request != null) request.disconnect();connection = null;sending.set(false);}
        });
    }
    @Override public void onDestroy() {
        running = false;if (manager != null) manager.removeUpdates(this);
        if (connection != null) connection.disconnect();worker.shutdownNow();token = "";key = "";latest = null;
        stopForeground(STOP_FOREGROUND_REMOVE);super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) {return null;}
    @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
    @Override public void onProviderEnabled(String provider) {}
    @Override public void onProviderDisabled(String provider) {lastError = "GPS dinonaktifkan. Aktifkan lokasi presisi.";}
}

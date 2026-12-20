package id.kitapesan.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.util.Log;
import androidx.core.app.NotificationCompat;

/**
 * Menangani notifikasi pesanan masuk berprioritas tinggi (Warung & Driver)
 * yang tetap berbunyi lewat Audio Stream ALARM meskipun HP dalam mode senyap/bisu.
 */
public final class OrderAlarmHelper {
    private static final String TAG = "OrderAlarmHelper";
    public static final String CHANNEL_ID_URGENT = "urgent_orders_v1";
    public static final String ACTION_STOP_ALARM = "id.kitapesan.app.ACTION_STOP_ALARM";
    public static final String EXTRA_ROUTE = "kp_route";
    public static final String EXTRA_ORDER_ID = "kp_order_id";

    private static final long[] VIBRATION_PATTERN = new long[] { 0, 450, 200, 450, 200, 600 };
    private static final long AUTO_STOP_DELAY_MS = 9000L;

    private static final Object LOCK = new Object();
    private static MediaPlayer activePlayer;
    private static Vibrator activeVibrator;
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static Runnable pendingStopRunnable;

    private OrderAlarmHelper() {}

    public static void ensureUrgentChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationManager nm =
            (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        if (nm.getNotificationChannel(CHANNEL_ID_URGENT) != null) return;

        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID_URGENT,
            "Pesanan Masuk (Dering Keras)",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription(
            "Dering keras untuk pesanan baru warung & driver, tetap berbunyi saat mode senyap"
        );
        channel.enableVibration(true);
        channel.setVibrationPattern(VIBRATION_PATTERN);
        channel.setBypassDnd(true);
        channel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);

        // Suara pada channel disetel ke USAGE_ALARM agar tetap menembus mode senyap
        Uri soundUri = Uri.parse(
            "android.resource://" + context.getPackageName() + "/" + R.raw.order_alarm
        );
        AudioAttributes alarmAttrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        channel.setSound(soundUri, alarmAttrs);

        nm.createNotificationChannel(channel);
    }

    public static void triggerUrgentOrder(
        Context context,
        String title,
        String body,
        String route,
        String orderId
    ) {
        ensureUrgentChannel(context);
        showUrgentNotification(context, title, body, route, orderId);
        playAlarmSoundAndVibrate(context);
    }

    private static void showUrgentNotification(
        Context context,
        String title,
        String body,
        String route,
        String orderId
    ) {
        NotificationManager nm =
            (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        int notifId = (orderId != null && !orderId.isEmpty())
            ? orderId.hashCode()
            : (int) (System.currentTimeMillis() & 0x7fffffff);

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (route != null && !route.isEmpty()) {
            openIntent.putExtra(EXTRA_ROUTE, route);
        }
        if (orderId != null && !orderId.isEmpty()) {
            openIntent.putExtra(EXTRA_ORDER_ID, orderId);
        }

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent contentPendingIntent = PendingIntent.getActivity(
            context,
            notifId,
            openIntent,
            piFlags
        );

        Intent stopIntent = new Intent(context, StopAlarmReceiver.class);
        stopIntent.setAction(ACTION_STOP_ALARM);
        PendingIntent stopPendingIntent = PendingIntent.getBroadcast(
            context,
            notifId + 1,
            stopIntent,
            piFlags
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(
            context,
            CHANNEL_ID_URGENT
        )
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title != null && !title.isEmpty() ? title : "Pesanan Baru Masuk!")
            .setContentText(body != null ? body : "Ketuk untuk melihat pesanan.")
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : ""))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(contentPendingIntent)
            .setDeleteIntent(stopPendingIntent)
            .addAction(0, "Matikan Dering", stopPendingIntent);

        nm.notify(notifId, builder.build());
    }

    public static void playAlarmSoundAndVibrate(Context context) {
        stopAlarm();

        synchronized (LOCK) {
            try {
                MediaPlayer mp = new MediaPlayer();
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
                mp.setAudioAttributes(attrs);

                Uri soundUri = Uri.parse(
                    "android.resource://" + context.getPackageName() + "/" + R.raw.order_alarm
                );
                mp.setDataSource(context, soundUri);
                mp.setLooping(true);
                mp.prepare();
                mp.start();
                activePlayer = mp;
            } catch (Exception e) {
                Log.e(TAG, "Gagal memutar dering alarm pesanan", e);
            }

            try {
                Vibrator vibrator = getVibrator(context);
                if (vibrator != null && vibrator.hasVibrator()) {
                    activeVibrator = vibrator;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        VibrationEffect effect = VibrationEffect.createWaveform(
                            VIBRATION_PATTERN,
                            0
                        );
                        AudioAttributes vibAttrs = new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ALARM)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build();
                        vibrator.vibrate(effect, vibAttrs);
                    } else {
                        vibrator.vibrate(VIBRATION_PATTERN, 0);
                    }
                }
            } catch (Exception e) {
                Log.e(TAG, "Gagal menjalankan getar alarm pesanan", e);
            }

            pendingStopRunnable = OrderAlarmHelper::stopAlarm;
            MAIN_HANDLER.postDelayed(pendingStopRunnable, AUTO_STOP_DELAY_MS);
        }
    }

    public static void stopAlarm() {
        synchronized (LOCK) {
            if (pendingStopRunnable != null) {
                MAIN_HANDLER.removeCallbacks(pendingStopRunnable);
                pendingStopRunnable = null;
            }
            if (activePlayer != null) {
                try {
                    if (activePlayer.isPlaying()) {
                        activePlayer.stop();
                    }
                } catch (Exception ignored) {
                    // abaikan state MediaPlayer
                }
                try {
                    activePlayer.release();
                } catch (Exception ignored) {
                    // abaikan
                }
                activePlayer = null;
            }
            if (activeVibrator != null) {
                try {
                    activeVibrator.cancel();
                } catch (Exception ignored) {
                    // abaikan
                }
                activeVibrator = null;
            }
        }
    }

    private static Vibrator getVibrator(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager vm =
                (VibratorManager) context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            return vm != null ? vm.getDefaultVibrator() : null;
        }
        return (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
    }
}

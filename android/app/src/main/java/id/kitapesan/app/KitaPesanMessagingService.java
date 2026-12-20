package id.kitapesan.app;

import androidx.annotation.NonNull;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/**
 * Subclass dari Capacitor MessagingService agar:
 * 1) Token FCM & listener JS Capacitor tetap berjalan normal.
 * 2) Pesan data-only dengan `urgent = "true"` (Pesanan Baru Warung & Driver)
 *    langsung membunyikan dering jalur ALARM walaupun HP dalam mode senyap/bisu
 *    dan aplikasi sedang di background/tertutup.
 */
public class KitaPesanMessagingService extends MessagingService {

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);

        Map<String, String> data = remoteMessage.getData();
        if (data == null || data.isEmpty()) return;

        if ("true".equalsIgnoreCase(data.get("urgent"))) {
            String title = data.get("title");
            String body = data.get("body");
            String route = data.get("route");
            String orderId = data.get("order_id");

            if (title == null && remoteMessage.getNotification() != null) {
                title = remoteMessage.getNotification().getTitle();
            }
            if (body == null && remoteMessage.getNotification() != null) {
                body = remoteMessage.getNotification().getBody();
            }

            OrderAlarmHelper.triggerUrgentOrder(
                getApplicationContext(),
                title,
                body,
                route,
                orderId
            );
        }
    }
}

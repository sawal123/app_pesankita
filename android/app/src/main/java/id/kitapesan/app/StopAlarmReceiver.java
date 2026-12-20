package id.kitapesan.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Menghentikan dering alarm pesanan saat pengguna menekan "Matikan Dering"
 * atau menggeser (dismiss) notifikasi.
 */
public class StopAlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        OrderAlarmHelper.stopAlarm();
    }
}

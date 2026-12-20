package id.kitapesan.app;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        OrderAlarmHelper.ensureUrgentChannel(this);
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

    private void handleAlarmIntent(Intent intent) {
        if (intent == null) return;
        String route = intent.getStringExtra(OrderAlarmHelper.EXTRA_ROUTE);
        if (route != null && route.startsWith("/")) {
            OrderAlarmHelper.stopAlarm();
            intent.removeExtra(OrderAlarmHelper.EXTRA_ROUTE);
            if (getBridge() != null && getBridge().getWebView() != null) {
                final String safeRoute = route.replace("'", "\\'");
                getBridge().getWebView().post(() ->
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

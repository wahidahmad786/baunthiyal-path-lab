package in.baunthiyal.labcrm;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.ResolveInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.view.Gravity;
import android.widget.TextView;
import androidx.browser.customtabs.CustomTabsCallback;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsService;
import androidx.browser.customtabs.CustomTabsServiceConnection;
import androidx.browser.customtabs.CustomTabsSession;
import androidx.browser.trusted.TrustedWebActivityIntentBuilder;

public final class LauncherActivity extends Activity {
    private static final Uri SITE = Uri.parse("https://baunthiyal-path-lab.onrender.com");
    private final Handler handler = new Handler(android.os.Looper.getMainLooper());
    private CustomTabsSession session;
    private boolean bound;
    private boolean complete;
    private final Runnable timeout = () -> failed("Check your internet connection and try again.");

    private final CustomTabsCallback callback = new CustomTabsCallback() {
        @Override public void onRelationshipValidationResult(int relation, Uri origin,
                boolean verified, Bundle extras) {
            if (complete || relation != CustomTabsService.RELATION_HANDLE_ALL_URLS
                    || origin == null || !SITE.getScheme().equals(origin.getScheme())
                    || !SITE.getEncodedAuthority().equals(origin.getEncodedAuthority())) return;
            if (!verified) {
                failed("The browser could not verify the lab website. Check your connection and try again.");
                return;
            }
            try {
                new TrustedWebActivityIntentBuilder(SITE.buildUpon().path("/").appendQueryParameter("app", "android").build())
                    .setToolbarColor(Color.rgb(13, 40, 97)).build(session)
                    .launchTrustedWebActivity(LauncherActivity.this);
                complete = true;
                finish();
            } catch (android.content.ActivityNotFoundException unavailable) {
                failed("Update your browser and try again.");
            }
        }
    };

    private final CustomTabsServiceConnection connection = new CustomTabsServiceConnection() {
        @Override public void onCustomTabsServiceConnected(ComponentName name, CustomTabsClient client) {
            if (complete) return;
            client.warmup(0);
            session = client.newSession(callback);
            if (session == null || !session.validateRelationship(
                    CustomTabsService.RELATION_HANDLE_ALL_URLS, SITE, null)) {
                failed("Use an updated browser that supports verified Android apps, such as Chrome.");
            }
        }
        @Override public void onServiceDisconnected(ComponentName name) {
            failed("The browser connection closed. Please try again.");
        }
    };

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        TextView loading = new TextView(this);
        loading.setText("Opening Baunthiyal Path Lab…");
        loading.setTextSize(20);
        loading.setGravity(Gravity.CENTER);
        loading.setTextColor(Color.rgb(13, 40, 97));
        loading.setBackgroundColor(Color.rgb(217, 241, 255));
        setContentView(loading);
        Intent service = new Intent(CustomTabsService.ACTION_CUSTOM_TABS_CONNECTION);
        service.addCategory("androidx.browser.trusted.category.TrustedWebActivities");
        ResolveInfo provider = getPackageManager().resolveService(service, 0);
        if (provider != null) {
            bound = CustomTabsClient.bindCustomTabsService(this, provider.serviceInfo.packageName, connection);
        }
        if (bound) handler.postDelayed(timeout, 25000);
        else failed("Enable or update Chrome on this phone, then try again.");
    }

    private void failed(String message) {
        if (complete || isFinishing() || isDestroyed()) return;
        complete = true;
        handler.removeCallbacks(timeout);
        new AlertDialog.Builder(this).setTitle("Open lab workspace").setMessage(message)
            .setPositiveButton("Try again", (dialog, which) -> recreate())
            .setNegativeButton("Close", (dialog, which) -> finish())
            .setOnCancelListener(dialog -> finish()).show();
    }

    @Override protected void onDestroy() {
        complete = true;
        handler.removeCallbacks(timeout);
        if (bound) unbindService(connection);
        super.onDestroy();
    }
}

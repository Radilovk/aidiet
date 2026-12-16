package com.biocode.studios;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.contract.ActivityResultContract;
import androidx.health.connect.client.HealthConnectClient;
import androidx.health.connect.client.HealthConnectFeatures;
import androidx.health.connect.client.PermissionController;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Collections;
import java.util.Set;
import kotlin.coroutines.EmptyCoroutineContext;
import kotlinx.coroutines.BuildersKt;

/**
 * „Активност за треньора“ without the client: 10 minutes before each booked hour an alarm wakes ArriveReceiver, which
 * reads the day from Health Connect in the background and posts it to the studio (/api/s/activity) — no screen, no tap.
 * The page (studio.html) calls plan() with the hours whenever they change and cancel() on „Спри“; background() asks
 * Health Connect once for "read in the background" (Android 14+ / a Health Connect with that feature).
 */
@CapacitorPlugin(name = "XbArrive")
public class ArrivePlugin extends Plugin {
    static final String PREFS = "xb_arrive";
    static final String BG = "android.permission.health.READ_HEALTH_DATA_IN_BACKGROUND";

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Can this phone read in the background at all, and is it allowed? {available, granted} */
    @PluginMethod
    public void status(PluginCall call) {
        new Thread(() -> {
            JSObject r = new JSObject();
            r.put("available", available(getContext()));
            r.put("granted", granted(getContext()));
            call.resolve(r);
        }).start();
    }

    /** Health Connect's own screen for "read in the background" (once). */
    @PluginMethod
    public void background(PluginCall call) {
        if (!available(getContext())) {
            JSObject r = new JSObject();
            r.put("granted", false);
            call.resolve(r);
            return;
        }
        ActivityResultContract<Set<String>, Set<String>> c = PermissionController.createRequestPermissionResultContract();
        Intent i = c.createIntent(getContext(), Collections.singleton(BG));
        startActivityForResult(call, i, "bgResult");
    }

    @ActivityCallback
    private void bgResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        boolean ok = false;
        try {
            Set<String> got = PermissionController.createRequestPermissionResultContract()
                .parseResult(result.getResultCode(), result.getData());
            ok = got != null && got.contains(BG);
        } catch (Exception ignored) {
        }
        JSObject r = new JSObject();
        r.put("granted", ok);
        call.resolve(r);
    }

    /** {url, studio, phone, token, at: [ms, …]} — the alarms 10 minutes before (the page gives the times). */
    @PluginMethod
    public void plan(PluginCall call) {
        Context c = getContext();
        cancelAll(c);
        SharedPreferences.Editor e = prefs(c).edit();
        e.putString("url", call.getString("url", ""));
        e.putString("studio", call.getString("studio", ""));
        e.putString("phone", call.getString("phone", ""));
        e.putString("token", call.getString("token", ""));
        JSArray at = call.getArray("at", new JSArray());
        StringBuilder ids = new StringBuilder();
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        long now = System.currentTimeMillis();
        int n = 0;
        try {
            for (int k = 0; k < at.length() && n < 20; k++) {
                long t = at.getLong(k);
                if (t < now + 30000L) continue;
                int code = 4200 + n;
                // on time when the user allowed "Аларми и напомняния" (1.6+), else Android may hold it back a few minutes
                if (android.os.Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, pending(c, code));
                } else {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, pending(c, code));
                }
                ids.append(ids.length() > 0 ? "," : "").append(code);
                n++;
            }
        } catch (Exception ignored) {
        }
        e.putString("ids", ids.toString()).apply();
        JSObject r = new JSObject();
        r.put("planned", n);
        call.resolve(r);
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        cancelAll(getContext());
        prefs(getContext()).edit().clear().apply();
        call.resolve();
    }

    static PendingIntent pending(Context c, int code) {
        Intent i = new Intent(c, ArriveReceiver.class);
        return PendingIntent.getBroadcast(c, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void cancelAll(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        for (String s : prefs(c).getString("ids", "").split(",")) {
            if (s.isEmpty()) continue;
            try {
                am.cancel(pending(c, Integer.parseInt(s)));
            } catch (Exception ignored) {
            }
        }
    }

    static boolean available(Context c) {
        try {
            if (HealthConnectClient.getSdkStatus(c) != HealthConnectClient.SDK_AVAILABLE) return false;
            HealthConnectClient hc = HealthConnectClient.getOrCreate(c);
            return hc.getFeatures().getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND)
                == HealthConnectFeatures.FEATURE_STATUS_AVAILABLE;
        } catch (Throwable t) {
            return false;
        }
    }

    @SuppressWarnings("unchecked")
    static boolean granted(Context c) {
        try {
            if (!available(c)) return false;
            HealthConnectClient hc = HealthConnectClient.getOrCreate(c);
            Set<String> g = (Set<String>) BuildersKt.runBlocking(EmptyCoroutineContext.INSTANCE,
                (scope, cont) -> hc.getPermissionController().getGrantedPermissions(cont));
            return g != null && g.contains(BG);
        } catch (Throwable t) {
            return false;
        }
    }
}

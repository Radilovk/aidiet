package com.biocode.studios;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import androidx.health.connect.client.HealthConnectClient;
import androidx.health.connect.client.aggregate.AggregateMetric;
import androidx.health.connect.client.aggregate.AggregationResult;
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord;
import androidx.health.connect.client.records.ExerciseSessionRecord;
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord;
import androidx.health.connect.client.records.Record;
import androidx.health.connect.client.records.RestingHeartRateRecord;
import androidx.health.connect.client.records.SleepSessionRecord;
import androidx.health.connect.client.records.StepsRecord;
import androidx.health.connect.client.records.WeightRecord;
import androidx.health.connect.client.request.AggregateRequest;
import androidx.health.connect.client.request.ReadRecordsRequest;
import androidx.health.connect.client.response.ReadRecordsResponse;
import androidx.health.connect.client.time.TimeRangeFilter;
import androidx.health.connect.client.units.Energy;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import kotlin.coroutines.EmptyCoroutineContext;
import kotlin.jvm.JvmClassMappingKt;
import kotlinx.coroutines.BuildersKt;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The alarm 10 minutes before a booked hour (ArrivePlugin.plan): reads the same day summary as the page
 * (studio.html readActivity) from Health Connect in the background and posts it. Never throws; nothing on the screen.
 */
public class ArriveReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        final PendingResult done = goAsync();
        final Context c = context.getApplicationContext();
        new Thread(() -> {
            try {
                send(c);
            } catch (Throwable ignored) {
            } finally {
                done.finish();
            }
        }).start();
    }

    static void send(Context c) throws Exception {
        SharedPreferences p = ArrivePlugin.prefs(c);
        String url = p.getString("url", "");
        if (url.isEmpty() || !ArrivePlugin.granted(c)) return;
        JSONObject data = read(c);
        if (data.length() == 0) return;
        JSONObject body = new JSONObject();
        body.put("studio", p.getString("studio", ""));
        body.put("phone", p.getString("phone", ""));
        body.put("token", p.getString("token", ""));
        body.put("os", "android");
        body.put("data", data);
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setRequestMethod("POST");
        h.setConnectTimeout(8000);
        h.setReadTimeout(8000);
        h.setDoOutput(true);
        h.setRequestProperty("Content-Type", "application/json");
        try (OutputStream o = h.getOutputStream()) {
            o.write(body.toString().getBytes(StandardCharsets.UTF_8));
        }
        h.getResponseCode();
        h.disconnect();
        p.edit().putLong("sent", System.currentTimeMillis()).apply();
    }

    @SuppressWarnings("unchecked")
    static <T> T block(kotlin.jvm.functions.Function2<kotlinx.coroutines.CoroutineScope, kotlin.coroutines.Continuation<? super T>, Object> f)
            throws InterruptedException {
        return (T) BuildersKt.runBlocking(EmptyCoroutineContext.INSTANCE, f);
    }

    static <T> T one(HealthConnectClient hc, AggregateMetric<T> m, Instant a, Instant b) throws InterruptedException {
        Set<AggregateMetric<?>> ms = new HashSet<>();
        ms.add(m);
        AggregateRequest r = new AggregateRequest(ms, TimeRangeFilter.between(a, b), Collections.emptySet());
        AggregationResult res = block((s, k) -> hc.aggregate(r, k));
        return res.get(m);
    }

    static <R extends Record> List<R> records(HealthConnectClient hc, Class<R> type, Instant a, Instant b) throws InterruptedException {
        ReadRecordsRequest<R> r = new ReadRecordsRequest<>(JvmClassMappingKt.getKotlinClass(type), TimeRangeFilter.between(a, b),
            Collections.emptySet(), true, 1000, null);
        ReadRecordsResponse<R> res = block((s, k) -> hc.readRecords(r, k));
        return res.getRecords();
    }

    static JSONObject read(Context c) throws Exception {
        HealthConnectClient hc = HealthConnectClient.getOrCreate(c);
        ZoneId z = ZoneId.systemDefault();
        Instant now = Instant.now();
        Instant t0 = LocalDate.now(z).atStartOfDay(z).toInstant();
        JSONObject out = new JSONObject();
        try {
            Long v = one(hc, StepsRecord.COUNT_TOTAL, t0, now);
            if (v != null && v > 0) out.put("steps", v);
        } catch (Throwable ignored) {
        }
        try {   // the 7 full days before today: the average of the days with any steps
            long sum = 0;
            int days = 0;
            for (int d = 1; d <= 7; d++) {
                Instant a = t0.minusSeconds(86400L * d), b = a.plusSeconds(86400L);
                Long v = one(hc, StepsRecord.COUNT_TOTAL, a, b);
                if (v != null && v > 300) { sum += v; days++; if (d == 1) out.put("steps1", v); }
            }
            if (days >= 3) out.put("steps7", Math.round((double) sum / days));
        } catch (Throwable ignored) {
        }
        try {
            Energy e = one(hc, ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL, t0, now);
            if (e != null && e.getKilocalories() > 0) out.put("kcal", Math.round(e.getKilocalories()));
        } catch (Throwable ignored) {
        }
        try {   // last night (what ended after 18:00 yesterday, at most 24 h ago) and the one before, without awake / out of bed
            Instant cut = t0.minusSeconds(6 * 3600L), dayAgo = now.minusSeconds(86400L);
            if (dayAgo.isAfter(cut)) cut = dayAgo;
            double[] nights = new double[2];
            for (SleepSessionRecord s : records(hc, SleepSessionRecord.class, cut.minusSeconds(36 * 3600L), now)) {
                int n = s.getEndTime().isAfter(cut) ? 0 : s.getEndTime().isAfter(cut.minusSeconds(86400L)) ? 1 : -1;
                if (n < 0) continue;
                double min = 0;
                if (s.getStages().isEmpty()) {
                    min += (s.getEndTime().getEpochSecond() - s.getStartTime().getEpochSecond()) / 60.0;
                } else {
                    for (SleepSessionRecord.Stage st : s.getStages()) {
                        int k = st.getStage();
                        if (k == SleepSessionRecord.STAGE_TYPE_AWAKE || k == SleepSessionRecord.STAGE_TYPE_OUT_OF_BED
                            || k == SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED) continue;
                        min += (st.getEndTime().getEpochSecond() - st.getStartTime().getEpochSecond()) / 60.0;
                    }
                }
                nights[n] += min;
            }
            if (nights[0] >= 60) out.put("sleep", Math.round(nights[0] / 6.0) / 10.0);
            if (nights[1] >= 60) out.put("sleep1", Math.round(nights[1] / 6.0) / 10.0);
        } catch (Throwable ignored) {
        }
        try {
            List<double[]> xs = new ArrayList<>();
            for (RestingHeartRateRecord r : records(hc, RestingHeartRateRecord.class, now.minusSeconds(15 * 86400L), now)) {
                xs.add(new double[] {r.getTime().toEpochMilli(), r.getBeatsPerMinute()});
            }
            latestAndNorm(out, "rhr", xs, now.toEpochMilli());
        } catch (Throwable ignored) {
        }
        try {
            List<double[]> xs = new ArrayList<>();
            for (HeartRateVariabilityRmssdRecord r : records(hc, HeartRateVariabilityRmssdRecord.class, now.minusSeconds(15 * 86400L), now)) {
                xs.add(new double[] {r.getTime().toEpochMilli(), r.getHeartRateVariabilityMillis()});
            }
            latestAndNorm(out, "hrv", xs, now.toEpochMilli());
        } catch (Throwable ignored) {
        }
        try {
            WeightRecord last = null;
            for (WeightRecord w : records(hc, WeightRecord.class, now.minusSeconds(30 * 86400L), now)) last = w;
            if (last != null) {
                out.put("weight", Math.round(last.getWeight().getKilograms() * 10) / 10.0);
                out.put("weightAt", last.getTime().toEpochMilli());
            }
        } catch (Throwable ignored) {
        }
        try {
            JSONArray ws = new JSONArray();
            for (ExerciseSessionRecord s : records(hc, ExerciseSessionRecord.class, now.minusSeconds(48 * 3600L), now)) {
                long min = (s.getEndTime().getEpochSecond() - s.getStartTime().getEpochSecond()) / 60;
                if (min < 5) continue;   // as the page: short ones are not a workout
                JSONObject w = new JSONObject();
                w.put("type", typeOf(s.getExerciseType()));
                w.put("min", min);
                w.put("end", s.getEndTime().toEpochMilli());
                ws.put(w);
            }
            if (ws.length() > 0) out.put("workouts", ws);
        } catch (Throwable ignored) {
        }
        return out;
    }

    /** the newest value (≤ 36 h) and the average of the 14 days before it, as the page does */
    static void latestAndNorm(JSONObject out, String key, List<double[]> xs, long now) throws Exception {
        xs.removeIf(x -> !(x[1] > 0));
        if (xs.isEmpty()) return;
        xs.sort((a, b) -> Double.compare(a[0], b[0]));
        double[] last = xs.get(xs.size() - 1);
        if (now - last[0] < 36 * 3600e3) out.put(key, Math.round(last[1]));
        double sum = 0;
        int n = 0;
        for (double[] x : xs) if (x[0] < last[0] - 12 * 3600e3) { sum += x[1]; n++; }
        if (n >= 4) out.put(key + "14", Math.round(sum / n));
    }

    static final Map<Integer, String> TYPES = new HashMap<>();
    static {
        TYPES.put(ExerciseSessionRecord.EXERCISE_TYPE_RUNNING, "running");
        TYPES.put(ExerciseSessionRecord.EXERCISE_TYPE_WALKING, "walking");
        TYPES.put(ExerciseSessionRecord.EXERCISE_TYPE_BIKING, "cycling");
        TYPES.put(ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING, "strength");
        TYPES.put(ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL, "swimming");
        TYPES.put(ExerciseSessionRecord.EXERCISE_TYPE_YOGA, "yoga");
        TYPES.put(ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING, "hiit");
    }

    static String typeOf(int t) {
        String s = TYPES.get(t);
        return s != null ? s : "other";
    }
}

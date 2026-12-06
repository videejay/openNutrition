package ch.duartesantos.opennutrition;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.contract.ActivityResultContract;
import androidx.health.connect.client.HealthConnectClient;
import androidx.health.connect.client.PermissionController;
import androidx.health.connect.client.records.BloodGlucoseRecord;
import androidx.health.connect.client.records.HydrationRecord;
import androidx.health.connect.client.records.NutritionRecord;
import androidx.health.connect.client.records.Record;
import androidx.health.connect.client.records.WeightRecord;
import androidx.health.connect.client.records.metadata.Metadata;
import androidx.health.connect.client.request.ReadRecordsRequest;
import androidx.health.connect.client.response.ReadRecordsResponse;
import androidx.health.connect.client.time.TimeRangeFilter;
import androidx.health.connect.client.units.BloodGlucose;
import androidx.health.connect.client.units.Energy;
import androidx.health.connect.client.units.Mass;
import androidx.health.connect.client.units.Volume;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import kotlin.coroutines.EmptyCoroutineContext;
import kotlin.jvm.JvmClassMappingKt;
import kotlinx.coroutines.BuildersKt;
import org.json.JSONObject;

/**
 * Health Connect: the Android side of what the iPhone app does with Apple Health
 * (ios/App/App/OnHealthPlugin.swift), with the same name and methods, so the page
 * (src/lib/client/appleHealth.ts) drives both. What a diary day adds up to goes to Health Connect as
 * one nutrition record spanning that day, and the water drunk as one hydration record, behind the
 * switch in Settings → App.
 *
 * Behind switches of their own (src/lib/client/healthSync.ts): weigh-ins are read for the weight
 * history, and the blood glucose noted with an insulin dose is written ("opennutrition-glucose-<dose
 * id>"). Health Connect has no record type for insulin, so doses are neither written nor read here.
 *
 * Each record carries a client id of its own ("opennutrition-<day>-nutrition", "-water") and the
 * time of the write as its version, so writing a day again replaces what Health Connect has for
 * it, and removing a day finds exactly what openNutrition wrote.
 *
 * The client's API is Kotlin suspend functions, called from a worker thread through runBlocking
 * (as openGym does), which keeps the project Java-only. The library needs Android 8 and Health
 * Connect itself Android 9: below that every method answers "unsupported" before a Health Connect
 * class is touched.
 *
 *   status()             { status: 'available' | 'update' | 'missing' | 'unsupported', granted }
 *   requestPermissions() { granted }
 *   saveDay({ date: 'YYYY-MM-DD', values: { energy, protein, …, water } })
 *   removeDay({ date })
 *   openSettings()       Health Connect's data screen, or its store page when it is missing
 *   capabilities()       { weight, insulinWrite: false, insulinRead: false, glucoseWrite }
 *   requestExtras({ weight?, insulin? })   { weight, insulin }  (insulin: the glucose permission)
 *   readWeights({ from: ISO time })        { items: [{ id, at, kg }] }
 *   readInsulin({ from })                  { items: [] }
 *   saveDoses({ doses: [{ id, at, units, kind, glucose }] })   the glucose of each dose
 *   removeDoses({ ids })
 */
@CapacitorPlugin(name = "OnHealth")
public class OnHealthPlugin extends Plugin {

    private static final String PROVIDER = "com.google.android.apps.healthdata";
    private static final String WRITE_NUTRITION = "android.permission.health.WRITE_NUTRITION";
    private static final String WRITE_HYDRATION = "android.permission.health.WRITE_HYDRATION";
    private static final String READ_WEIGHT = "android.permission.health.READ_WEIGHT";
    private static final String WRITE_BLOOD_GLUCOSE = "android.permission.health.WRITE_BLOOD_GLUCOSE";

    // One at a time, in order: a remove queued behind a write must not overtake it.
    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    private static boolean supported() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P;
    }

    private static Set<String> permissions() {
        Set<String> p = new HashSet<>();
        p.add(WRITE_NUTRITION);
        p.add(WRITE_HYDRATION);
        return p;
    }

    private String sdkStatus() {
        if (!supported()) return "unsupported";
        int s = HealthConnectClient.Companion.getSdkStatus(getContext(), PROVIDER);
        if (s == HealthConnectClient.SDK_AVAILABLE) return "available";
        if (s == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) return "update";
        // Android 13 and lower need the Health Connect app; 14 and up have it built in
        return Build.VERSION.SDK_INT >= 34 ? "unsupported" : "missing";
    }

    private HealthConnectClient client() {
        return HealthConnectClient.Companion.getOrCreate(getContext(), PROVIDER);
    }

    @SuppressWarnings("unchecked")
    private Set<String> granted() throws InterruptedException {
        PermissionController pc = client().getPermissionController();
        return (Set<String>) BuildersKt.runBlocking(EmptyCoroutineContext.INSTANCE, (scope, cont) -> pc.getGrantedPermissions(cont));
    }

    @PluginMethod
    public void status(PluginCall call) {
        String status = sdkStatus();
        if (!"available".equals(status)) {
            call.resolve(new JSObject().put("status", status).put("granted", false));
            return;
        }
        worker.execute(() -> {
            try {
                // nutrition is what the switch is about; water may be refused on its own
                call.resolve(new JSObject().put("status", status).put("granted", granted().contains(WRITE_NUTRITION)));
            } catch (Throwable e) {
                call.reject(String.valueOf(e.getMessage()), "failed");
            }
        });
    }

    @PluginMethod
    @Override
    public void requestPermissions(PluginCall call) {
        if (!"available".equals(sdkStatus())) {
            call.resolve(new JSObject().put("granted", false));
            return;
        }
        ActivityResultContract<Set<String>, Set<String>> contract = PermissionController.createRequestPermissionResultContract(PROVIDER);
        startActivityForResult(call, contract.createIntent(getContext(), permissions()), "permissionsResult");
    }

    @ActivityCallback
    private void permissionsResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        ActivityResultContract<Set<String>, Set<String>> contract = PermissionController.createRequestPermissionResultContract(PROVIDER);
        Set<String> got = contract.parseResult(result.getResultCode(), result.getData());
        worker.execute(() -> {
            try {
                Set<String> now = new HashSet<>(granted());
                if (got != null) now.addAll(got);
                call.resolve(new JSObject().put("granted", now.contains(WRITE_NUTRITION)));
            } catch (Throwable e) {
                call.reject(String.valueOf(e.getMessage()), "failed");
            }
        });
    }

    private static LocalDate day(PluginCall call) {
        try {
            return LocalDate.parse(call.getString("date", ""));
        } catch (Exception e) {
            return null;
        }
    }

    private static String nutritionId(LocalDate d) {
        return "opennutrition-" + d + "-nutrition";
    }

    private static String waterId(LocalDate d) {
        return "opennutrition-" + d + "-water";
    }

    private static Mass grams(JSONObject v, String key) {
        double x = v.optDouble(key, Double.NaN);
        return Double.isNaN(x) || x <= 0 ? null : Mass.grams(x);
    }

    private static Mass milligrams(JSONObject v, String key) {
        double x = v.optDouble(key, Double.NaN);
        return Double.isNaN(x) || x <= 0 ? null : Mass.milligrams(x);
    }

    @PluginMethod
    public void saveDay(PluginCall call) {
        if (!"available".equals(sdkStatus())) {
            call.reject("Health Connect is not available", "unavailable");
            return;
        }
        LocalDate d = day(call);
        JSObject values = call.getObject("values", new JSObject());
        if (d == null) {
            call.reject("date is needed", "failed");
            return;
        }
        worker.execute(() -> {
            try {
                ZoneId zone = ZoneId.systemDefault();
                Instant start = d.atStartOfDay(zone).toInstant();
                Instant end = d.plusDays(1).atStartOfDay(zone).toInstant();
                // today is not over yet: Health Connect takes no records that end in the future
                Instant now = Instant.now();
                if (end.isAfter(now)) end = now.isAfter(start.plusSeconds(60)) ? now : start.plusSeconds(60);
                ZoneOffset so = zone.getRules().getOffset(start), eo = zone.getRules().getOffset(end);
                long version = System.currentTimeMillis();
                List<Record> records = new ArrayList<>();
                double kcal = values.optDouble("energy", Double.NaN);
                Energy energy = Double.isNaN(kcal) || kcal <= 0 ? null : Energy.kilocalories(kcal);
                // NutritionRecord's constructor, in its order: 42 nutrients (biotin … zinc), name, meal type
                NutritionRecord food = new NutritionRecord(
                    start, so, end, eo, Metadata.manualEntry(nutritionId(d), version),
                    null, milligrams(values, "caffeine"), null, energy, null, // biotin, caffeine, calcium, energy, energyFromFat
                    null, null, null, null, grams(values, "fibre"), // chloride, cholesterol, chromium, copper, dietaryFiber
                    null, null, null, null, null, // folate, folicAcid, iodine, iron, magnesium
                    null, null, null, null, null, // manganese, molybdenum, monounsaturatedFat, niacin, pantothenicAcid
                    null, null, null, grams(values, "protein"), null, // phosphorus, polyunsaturatedFat, potassium, protein, riboflavin
                    grams(values, "saturatedFat"), null, milligrams(values, "sodium"), grams(values, "sugars"), null, // saturatedFat, selenium, sodium, sugar, thiamin
                    grams(values, "carbohydrate"), grams(values, "fat"), null, null, null, // totalCarbohydrate, totalFat, transFat, unsaturatedFat, vitaminA
                    null, null, null, null, null, // vitaminB12, vitaminB6, vitaminC, vitaminD, vitaminE
                    null, null, // vitaminK, zinc
                    "openNutrition", 0 // the day's total, not one meal: MEAL_TYPE_UNKNOWN
                );
                records.add(food);
                double ml = values.optDouble("water", Double.NaN);
                boolean water = !Double.isNaN(ml) && ml > 0;
                if (water) records.add(new HydrationRecord(start, so, end, eo, Volume.milliliters(ml), Metadata.manualEntry(waterId(d), version)));
                BuildersKt.runBlocking(EmptyCoroutineContext.INSTANCE, (scope, cont) -> client().insertRecords(records, cont));
                // no water that day (any more): what was written before goes
                if (!water) delete(HydrationRecord.class, waterId(d));
                call.resolve();
            } catch (SecurityException e) {
                call.reject(e.getMessage(), "permission");
            } catch (Throwable e) {
                call.reject(String.valueOf(e.getMessage()), "failed");
            }
        });
    }

    @PluginMethod
    public void removeDay(PluginCall call) {
        if (!"available".equals(sdkStatus())) {
            call.reject("Health Connect is not available", "unavailable");
            return;
        }
        LocalDate d = day(call);
        if (d == null) {
            call.reject("date is needed", "failed");
            return;
        }
        worker.execute(() -> {
            try {
                delete(NutritionRecord.class, nutritionId(d));
                delete(HydrationRecord.class, waterId(d));
                call.resolve();
            } catch (SecurityException e) {
                call.reject(e.getMessage(), "permission");
            } catch (Throwable e) {
                call.reject(String.valueOf(e.getMessage()), "failed");
            }
        });
    }

    private void delete(Class<? extends Record> type, String clientId) throws InterruptedException {
        BuildersKt.runBlocking(EmptyCoroutineContext.INSTANCE, (scope, cont) ->
            client().deleteRecords(JvmClassMappingKt.getKotlinClass(type), Collections.emptyList(), Collections.singletonList(clientId), cont));
    }

    // ------------------------------------------------ weight and blood glucose --

    @PluginMethod
    public void capabilities(PluginCall call) {
        boolean ok = "available".equals(sdkStatus());
        call.resolve(new JSObject().put("weight", ok).put("insulinWrite", false).put("insulinRead", false).put("glucoseWrite", ok));
    }

    @PluginMethod
    public void requestExtras(PluginCall call) {
        if (!"available".equals(sdkStatus())) {
            call.resolve(new JSObject().put("weight", false).put("insulin", false));
            return;
        }
        Set<String> ask = new HashSet<>();
        if (call.getBoolean("weight", false)) ask.add(READ_WEIGHT);
        if (call.getBoolean("insulin", false)) ask.add(WRITE_BLOOD_GLUCOSE);
        if (ask.isEmpty()) {
            call.resolve(new JSObject().put("weight", false).put("insulin", false));
            return;
        }
        ActivityResultContract<Set<String>, Set<String>> contract = PermissionController.createRequestPermissionResultContract(PROVIDER);
        startActivityForResult(call, contract.createIntent(getContext(), ask), "extrasResult");
    }

    @ActivityCallback
    private void extrasResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        ActivityResultContract<Set<String>, Set<String>> contract = PermissionController.createRequestPermissionResultContract(PROVIDER);
        Set<String> got = contract.parseResult(result.getResultCode(), result.getData());
        worker.execute(() -> {
            try {
                Set<String> now = new HashSet<>(granted());
                if (got != null) now.addAll(got);
                call.resolve(new JSObject()
                    .put("weight", call.getBoolean("weight", false) && now.contains(READ_WEIGHT))
                    .put("insulin", call.getBoolean("insulin", false) && now.contains(WRITE_BLOOD_GLUCOSE)));
            } catch (Throwable e) {
                call.reject(String.valueOf(e.getMessage()), "failed");
            }
        });
    }

    private static Instant instant(String iso) {
        try {
            return Instant.parse(iso);
        } catch (Exception e) {
            return null;
        }
    }

    /** Every weigh-in since `from`, from any app (openNutrition writes none). */
    @PluginMethod
    public void readWeights(PluginCall call) {
        Instant from = instant(call.getString("from", ""));
        if (from == null) {
            call.reject("from must be an ISO time", "invalid");
            return;
        }
        if (!"available".equals(sdkStatus())) {
            call.reject("Health Connect is not available", "unavailable");
            return;
        }
        worker.execute(() -> {
            try {
                JSArray items = new JSArray();
                if (granted().contains(READ_WEIGHT)) {
                    String page = null;
                    do {
                        ReadRecordsRequest<WeightRecord> req = new ReadRecordsRequest<>(
                            JvmClassMappingKt.getKotlinClass(WeightRecord.class), TimeRangeFilter.after(from), Collections.emptySet(), true, 1000, page);
                        @SuppressWarnings("unchecked")
                        ReadRecordsResponse<WeightRecord> res = (ReadRecordsResponse<WeightRecord>) BuildersKt.runBlocking(EmptyCoroutineContext.INSTANCE, (scope, cont) -> client().readRecords(req, cont));
                        for (WeightRecord w : res.getRecords()) {
                            items.put(new JSObject().put("id", w.getMetadata().getId()).put("at", w.getTime().toString()).put("kg", w.getWeight().getKilograms()));
                        }
                        page = res.getPageToken();
                    } while (page != null && !page.isEmpty() && items.length() < 10000);
                }
                call.resolve(new JSObject().put("items", items));
            } catch (SecurityException e) {
                call.reject(e.getMessage(), "permission");
            } catch (Throwable e) {
                call.reject(String.valueOf(e.getMessage()), "failed");
            }
        });
    }

    /** Health Connect has no insulin: nothing to read. */
    @PluginMethod
    public void readInsulin(PluginCall call) {
        call.resolve(new JSObject().put("items", new JSArray()));
    }

    private static String glucoseId(String doseId) {
        return "opennutrition-glucose-" + doseId;
    }

    /** The blood glucose noted with each dose; a dose without one (any more) has its glucose removed. */
    @PluginMethod
    public void saveDoses(PluginCall call) {
        if (!"available".equals(sdkStatus())) {
            call.reject("Health Connect is not available", "unavailable");
            return;
        }
        JSArray doses = call.getArray("doses", new JSArray());
        worker.execute(() -> {
            try {
                if (!granted().contains(WRITE_BLOOD_GLUCOSE)) {
                    call.resolve(new JSObject().put("saved", 0));
                    return;
                }
                long version = System.currentTimeMillis();
                List<Record> records = new ArrayList<>();
                for (int i = 0; i < doses.length(); i++) {
                    JSONObject d = doses.optJSONObject(i);
                    if (d == null) continue;
                    String id = d.optString("id", "");
                    Instant at = instant(d.optString("at", ""));
                    if (id.isEmpty() || at == null) continue;
                    double mg = d.optDouble("glucose", Double.NaN);
                    if (Double.isNaN(mg) || mg <= 0) {
                        delete(BloodGlucoseRecord.class, glucoseId(id));
                        continue;
                    }
                    ZoneOffset off = ZoneId.systemDefault().getRules().getOffset(at);
                    // specimen source, meal type, relation to meal: not known
                    records.add(new BloodGlucoseRecord(at, off, Metadata.manualEntry(glucoseId(id), version), BloodGlucose.milligramsPerDeciliter(mg), 0, 0, 0));
                }
                if (!records.isEmpty()) BuildersKt.runBlocking(EmptyCoroutineContext.INSTANCE, (scope, cont) -> client().insertRecords(records, cont));
                call.resolve(new JSObject().put("saved", records.size()));
            } catch (SecurityException e) {
                call.reject(e.getMessage(), "permission");
            } catch (Throwable e) {
                call.reject(String.valueOf(e.getMessage()), "failed");
            }
        });
    }

    /** Doses deleted in openNutrition: their glucose goes from Health Connect too. */
    @PluginMethod
    public void removeDoses(PluginCall call) {
        if (!"available".equals(sdkStatus())) {
            call.reject("Health Connect is not available", "unavailable");
            return;
        }
        JSArray ids = call.getArray("ids", new JSArray());
        worker.execute(() -> {
            try {
                if (granted().contains(WRITE_BLOOD_GLUCOSE)) {
                    for (int i = 0; i < ids.length(); i++) {
                        String id = ids.optString(i, "");
                        if (!id.isEmpty()) delete(BloodGlucoseRecord.class, glucoseId(id));
                    }
                }
                call.resolve();
            } catch (SecurityException e) {
                call.reject(e.getMessage(), "permission");
            } catch (Throwable e) {
                call.reject(String.valueOf(e.getMessage()), "failed");
            }
        });
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        String status = sdkStatus();
        if ("unsupported".equals(status)) {
            call.reject("Health Connect is not available", "unavailable");
            return;
        }
        try {
            Intent intent = "available".equals(status)
                ? HealthConnectClient.Companion.getHealthConnectManageDataIntent(getContext(), PROVIDER)
                : new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + PROVIDER + "&url=healthconnect%3A%2F%2Fonboarding"));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()), "failed");
        }
    }
}

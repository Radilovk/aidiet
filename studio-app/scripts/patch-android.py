#!/usr/bin/env python3
"""Android project of the studio app (run in studio-app/ after `npx cap add android`; idempotent).

  - a small white calendar glyph for the notification (ic_stat_studio — Android masks the icon to one color)
  - SCHEDULE_EXACT_ALARM (1.7+, declared here: Capacitor 8's plugin no longer brings it, so 1.6 lacked it): the user's own switch "Аларми и напомняния" — without it Android
    held the reminder 10 minutes before the hour (and the background read) back by several minutes, and the switch stayed
    grey. Android 14+ gives it off: the app offers the switch once (studio.html renderFullScreenRow). Not USE_EXACT_ALARM
    (Google Play keeps that for alarm-clock and calendar apps).
  - version from the CI run: STUDIO_V_CODE / STUDIO_V_NAME
  - the soft studio chime (res/raw/studio.wav) for the reminders' notification channel (the same sound as on iOS)
  - reminders full screen (like an alarm): MainActivity + FullScreenPlugin from android-extra/, the
    USE_FULL_SCREEN_INTENT permission, and a full-screen intent in the local-notifications plugin for a reminder
    marked extra.fullScreen (the app opens over the lock screen showing only "Твоята тренировка")
  - the launch screen: the template puts the splash as android:background of every view, so Android stretched it
    into a title bar on top ("XB-Studio" + a flattened logo); now it is the window background only, with no title bar
  - every launch logo is a vector (sharp on any screen): the Android 12+ splash icon, the window background, Capacitor's splash
  - Health Connect (activity for the trainer): only the 7 read permissions the page uses, minSdk 26, the privacy page
  - push from the studio (FCM): android-extra/google-services.json (the Firebase project's Android app com.biocode.studios;
    client config, not a secret) goes to android/app/ — the template then applies the google-services plugin; the
    notifications' default icon (the calendar glyph) and channel ("news", created by the page) in the manifest
"""
import os
import re
import shutil
import sys
from pathlib import Path

res = Path("android/app/src/main/res")
manifest = Path("android/app/src/main/AndroidManifest.xml")
gradle = Path("android/app/build.gradle")
if not manifest.exists():
    sys.exit("android/ not found — run `npx cap add android` first")

(res / "drawable").mkdir(parents=True, exist_ok=True)
(res / "drawable" / "ic_stat_studio.xml").write_text("""<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
    <path android:fillColor="#FFFFFFFF"
        android:pathData="M19,4h-1V2h-2v2H8V2H6v2H5C3.9,4 3,4.9 3,6v14c0,1.1 0.9,2 2,2h14c1.1,0 2,-0.9 2,-2V6C21,4.9 20.1,4 19,4zM19,20H5V10h14V20zM10.5,18.5l-3,-3 1.4,-1.4 1.6,1.6 4.1,-4.1 1.4,1.4z"/>
</vector>
""", encoding="utf-8")

# The launcher icon, big: @capacitor/assets wraps the foreground in a 16.7% inset on every side, and our foreground
# already keeps the logo in the safe zone — the logo came out a third smaller than it should, a small red disc in a
# white shape. Without the inset the logo (assets/icon-foreground.png, 62.5% of the canvas) nearly fills the part
# the launcher shows, and the background is the disc's own red (studio-app-android.yml) — any mask shape is filled.
for xml in (res / "mipmap-anydpi-v26").glob("ic_launcher*.xml"):
    t = xml.read_text(encoding="utf-8")
    t = re.sub(r'<inset android:drawable="@mipmap/ic_launcher_foreground" android:inset="[^"]*"\s*/>', '<inset android:drawable="@mipmap/ic_launcher_foreground" android:inset="0%" />', t)
    xml.write_text(t, encoding="utf-8")

(res / "raw").mkdir(parents=True, exist_ok=True)
shutil.copyfile("ios-extra/studio.wav", res / "raw" / "studio.wav")

styles = res / "values" / "styles.xml"
st = styles.read_text(encoding="utf-8")
st = re.sub(r'<style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">.*?</style>',
    """<style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:windowBackground">@drawable/launch_splash</item>
        <item name="android:background">@null</item>
        <item name="windowSplashScreenBackground">@color/xb_splash_bg</item>
        <item name="windowSplashScreenAnimatedIcon">@drawable/splash_icon</item>
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:windowNoTitle">true</item>
        <item name="android:windowActionBar">false</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
    </style>""", st, count=1, flags=re.S)
# The launch screens draw the logo from VECTOR paths (android-extra/xb_logo_paths.xml, made from brand/xbody-logo.svg):
# sharp on every screen. Before, Android 12+ took the launcher foreground (432 px) and stretched it ~2.2x for its
# 288 dp splash icon, and the older launch logo / Capacitor's splash bitmaps were upscaled too — the blurred splash.
paths = Path("android-extra/xb_logo_paths.xml").read_text(encoding="utf-8").split("\n", 1)[1]
def vector(dp, logo_dp):
    vp = 432 * dp / logo_dp          # the logo is logo_dp wide in the middle of a dp-wide canvas
    off = (vp - 432) / 2
    return f"""<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="{dp}dp" android:height="{dp}dp" android:viewportWidth="{vp:.1f}" android:viewportHeight="{vp:.1f}">
  <group android:translateX="{off:.1f}" android:translateY="{off:.1f}">
{paths}  </group>
</vector>
"""
# Android 12+ system splash (no icon background): a 288 dp canvas, only the middle 192 dp circle shows -> logo 180 dp
(res / "drawable" / "splash_icon.xml").write_text(vector(288, 180), encoding="utf-8")
(res / "drawable" / "splash_logo.xml").write_text(vector(144, 144), encoding="utf-8")
for f in res.glob("drawable*/splash_logo.png"):
    f.unlink()
# the window background (before Android 12, and behind the web view while it loads): colour + the logo at 144 dp
launch = """<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item android:drawable="@color/xb_splash_bg" />
    <item android:drawable="@drawable/splash_logo" android:gravity="center" android:width="144dp" android:height="144dp" />
</layer-list>
"""
(res / "drawable" / "launch_splash.xml").write_text(launch, encoding="utf-8")
# Capacitor's own splash (older Android): its full-screen bitmaps from @capacitor/assets are scaled up by CENTER_CROP;
# the same sharp layer-list instead (androidScaleType CENTER in capacitor.config.json keeps it at its size)
for f in res.glob("drawable*/splash.png"):
    f.unlink()
(res / "drawable" / "splash.xml").write_text(launch, encoding="utf-8")
for folder, colour in (("values", "#FFFFFF"), ("values-night", "#121014")):
    (res / folder).mkdir(parents=True, exist_ok=True)
    (res / folder / "xb_colors.xml").write_text(
        f'<?xml version="1.0" encoding="utf-8"?>\n<resources><color name="xb_splash_bg">{colour}</color></resources>\n', encoding="utf-8")
styles.write_text(st, encoding="utf-8")

# full-screen reminders: our MainActivity (over the lock screen only for a full-screen reminder) and the plugin
java_dir = Path("android/app/src/main/java/com/biocode/studios")
java_dir.mkdir(parents=True, exist_ok=True)
for f in ("MainActivity.java", "FullScreenPlugin.java", "ArrivePlugin.java", "ArriveReceiver.java"):
    shutil.copyfile(Path("android-extra") / f, java_dir / f)
lnm = Path("node_modules/@capacitor/local-notifications/android/src/main/kotlin/com/capacitorjs/plugins/localnotifications/LocalNotificationManager.kt")
code = lnm.read_text(encoding="utf-8")
if "xbFullScreen" not in code:
    anchor = "        mBuilder.setContentIntent(pendingIntent)\n"
    if anchor not in code:
        sys.exit("local-notifications: setContentIntent not found — the plugin changed, review the full-screen patch")
    code = code.replace(anchor, anchor + """
        // XB-Studio: a reminder marked extra.fullScreen opens the app over the lock screen (like an alarm)
        val xbExtra = localNotification.extra
        if (xbExtra is org.json.JSONObject && xbExtra.optBoolean("fullScreen", false)) {
            val fsIntent = buildIntent(localNotification, DEFAULT_PRESS_ACTION)
            fsIntent.putExtra("xbFullScreen", true)
            mBuilder.setFullScreenIntent(PendingIntent.getActivity(context, id + 7777, fsIntent, flags), true)
            mBuilder.setCategory(NotificationCompat.CATEGORY_REMINDER)
        }
""", 1)
    lnm.write_text(code, encoding="utf-8")

gs = Path("android-extra/google-services.json")
if gs.exists():
    shutil.copyfile(gs, "android/app/google-services.json")
else:
    print("::warning::android-extra/google-services.json missing — the APK will have no push from the studio")

text = manifest.read_text(encoding="utf-8")
if 'default_notification_icon' not in text:
    text = text.replace('</application>', """    <meta-data android:name="com.google.firebase.messaging.default_notification_icon" android:resource="@drawable/ic_stat_studio" />
        <meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="news" />
    </application>""", 1)
if 'xmlns:tools=' not in text:
    text = text.replace('<manifest xmlns:android="http://schemas.android.com/apk/res/android"',
                        '<manifest xmlns:android="http://schemas.android.com/apk/res/android"\n    xmlns:tools="http://schemas.android.com/tools"', 1)
remove = '<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" tools:node="remove" />'
fsi = '<uses-permission android:name="android.permission.USE_FULL_SCREEN_INTENT" />'
if 'USE_FULL_SCREEN_INTENT' not in text:
    text = text.replace('</manifest>', f'    {fsi}\n</manifest>', 1)
text = text.replace(f'    {remove}\n', '').replace(remove, '')   # 1.5 and before removed it
# Capacitor 8's local-notifications no longer declares it (1.6 shipped without it: the switch stayed grey) — declare it here
exact = '<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />'
if exact not in text:
    text = text.replace('</manifest>', f'    {exact}\n</manifest>', 1)
manifest.write_text(text, encoding="utf-8")

# Apple Health's twin on Android — Health Connect (@capgo/capacitor-health), read only, for „Активност за треньора":
# the plugin declares read AND write for ~25 kinds; only the 7 the page reads stay (Google asks why each one is there),
# the rest go from the merged manifest. Health Connect needs minSdk 26; its permission screen shows our privacy policy.
HEALTH_KEEP = {
    "android.permission.health.READ_STEPS", "android.permission.health.READ_ACTIVE_CALORIES_BURNED",
    "android.permission.health.READ_SLEEP", "android.permission.health.READ_RESTING_HEART_RATE",
    "android.permission.health.READ_HEART_RATE_VARIABILITY", "android.permission.health.READ_WEIGHT",
    "android.permission.health.READ_EXERCISE",
}
# 10 minutes before a booked hour the app reads the day by itself (ArriveReceiver): Health Connect's "in the background"
HEALTH_BG = "android.permission.health.READ_HEALTH_DATA_IN_BACKGROUND"
hc = Path("node_modules/@capgo/capacitor-health/android/src/main/AndroidManifest.xml")
if not hc.exists():
    sys.exit("@capgo/capacitor-health not installed — run npm ci")
declared = sorted(set(re.findall(r'android\.permission\.health\.[A-Z0-9_]+', hc.read_text(encoding="utf-8"))))
if HEALTH_KEEP - set(declared):
    sys.exit(f"Health plugin no longer declares {sorted(HEALTH_KEEP - set(declared))} — check its version")
text = manifest.read_text(encoding="utf-8")
drop = [f'    <uses-permission android:name="{p}" tools:node="remove" />' for p in declared
        if p not in HEALTH_KEEP and f'android:name="{p}" tools:node="remove"' not in text]
if drop:
    text = text.replace("</manifest>", "\n".join(drop) + "\n</manifest>", 1)
if HEALTH_BG not in text:
    text = text.replace("</manifest>", f'    <uses-permission android:name="{HEALTH_BG}" />\n</manifest>', 1)
if "ArriveReceiver" not in text:
    text = text.replace("</application>", '    <receiver android:name=".ArriveReceiver" android:exported="false" />\n    </application>', 1)
manifest.write_text(text, encoding="utf-8")
# ArrivePlugin / ArriveReceiver call Health Connect directly (the plugin keeps it to itself)
appg = Path("android/app/build.gradle")
ag = appg.read_text(encoding="utf-8")
if "connect-client" not in ag:
    ag = re.sub(r"dependencies\s*\{", "dependencies {\n    implementation 'androidx.health.connect:connect-client:1.1.0'\n    implementation 'org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0'", ag, count=1)
    appg.write_text(ag, encoding="utf-8")
variables = Path("android/variables.gradle")
vg = variables.read_text(encoding="utf-8")
m = re.search(r"minSdkVersion\s*=\s*(\d+)", vg)
if not m:
    sys.exit("minSdkVersion not found in android/variables.gradle")
if int(m.group(1)) < 26:
    variables.write_text(vg[:m.start(1)] + "26" + vg[m.end(1):], encoding="utf-8")
strings = res / "values" / "strings.xml"
sx = strings.read_text(encoding="utf-8")
if "health_connect_privacy_policy_url" not in sx:
    sx = sx.replace("</resources>", '    <string name="health_connect_privacy_policy_url">https://biocode.website/studio-privacy.html</string>\n</resources>', 1)
    strings.write_text(sx, encoding="utf-8")
print(f"android: Health Connect — kept {len(HEALTH_KEEP)} read permissions, removed {len(drop)}; minSdk >= 26")

# the Google Play build (studio-app-play.yml, STUDIO_STORE=play): the page knows it by the user agent and never offers our
# own APK there — an app from Play may be updated only by Play. Written before `cap sync`, which copies the config.
if os.environ.get("STUDIO_STORE") == "play":
    import json
    cfg = Path("capacitor.config.json")
    c = json.loads(cfg.read_text(encoding="utf-8"))
    c["android"]["appendUserAgent"] = "XBStudioPlay"
    cfg.write_text(json.dumps(c, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("android: Google Play build (no update offers of our own)")

g = gradle.read_text(encoding="utf-8")
code = os.environ.get("STUDIO_V_CODE")
name = os.environ.get("STUDIO_V_NAME")
if code:
    g = re.sub(r"versionCode\s+\d+", f"versionCode {int(code)}", g, count=1)
if name:
    g = re.sub(r'versionName\s+"[^"]*"', f'versionName "{name}"', g, count=1)
gradle.write_text(g, encoding="utf-8")
print("android: push (FCM)" if gs.exists() else "android: NO push", "· full-screen reminders, launch screen without a title bar, notification icon, studio sound, exact alarms (user switch), version", code or "-", name or "-")

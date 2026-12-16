#!/usr/bin/env python3
"""iOS project of the studio app: the few things the Capacitor template does not do for the App Store.

Run in studio-app/ after `npx cap add ios`. Only changes what is needed (idempotent):
  - ITSAppUsesNonExemptEncryption = false  (the app only uses HTTPS: no export-compliance questions on every upload)
  - UIRequiredDeviceCapabilities armv7 → arm64  (the template still says armv7; App Store Connect wants 64-bit)
  - iPhone only, portrait  (no iPad screenshots / layouts to maintain)
  - the name under the icon: "XB-Studio" (short enough not to be cut)
  - Apple Health: why the app reads it (NSHealthShareUsageDescription; read only)
  - AppDelegate: hands the APNs device token to Capacitor's push plugin (the two methods its docs ask for)
  - „Активност за треньора“ by itself (XbArrive.swift): a background refresh before each booked hour (fetch +
    BGTaskSchedulerPermittedIdentifiers), XbArriveCore.boot() at launch, the bridge with the app's own plugin
"""
import plistlib
import sys
from pathlib import Path

plist_path = Path("ios/App/App/Info.plist")
if not plist_path.exists():
    sys.exit("ios/App/App/Info.plist not found — run `npx cap add ios` first")

with plist_path.open("rb") as f:
    info = plistlib.load(f)

info["ITSAppUsesNonExemptEncryption"] = False
info["UIRequiredDeviceCapabilities"] = ["arm64"]
info["UISupportedInterfaceOrientations"] = ["UIInterfaceOrientationPortrait"]
info.pop("UISupportedInterfaceOrientations~ipad", None)
info["CFBundleDisplayName"] = "XB-Studio"
# Apple Health, read only: „Активност за треньора“ (only after the client says yes; only before a booked hour)
info["NSHealthShareUsageDescription"] = (
    "XB-Studio reads your steps, active energy, sleep, resting heart rate, HRV, workouts and weight from Apple Health "
    "and sends a short summary of your day to your studio's trainer before your booked session (also with the app closed, "
    "after you connect it), so the training can match how you feel. It also tunes your nutrition tips. You choose what to "
    "share and can stop at any time.")
# Apple requires it because the Health library has write calls; the app never writes (requestAuthorization: read only)
info["NSHealthUpdateUsageDescription"] = (
    "XB-Studio only reads from Apple Health and never writes to it.")

# a photo from the camera in a page form (<input type=file>): iOS closes an app that opens the camera without this text
# — there so a later page (e.g. a meal photo for the nutrition tips) needs no new build; nothing asks for it until then
info["NSCameraUsageDescription"] = (
    "XB-Studio uses the camera only when you choose to take a photo to attach (for example a meal for your nutrition tips).")

# before a booked hour the app reads the day by itself (XbArrive.swift): iOS's background refresh + Health's delivery
# + a silent push from the studio's server 10 minutes before the hour (no sound, no text): it only wakes the app to send
info["UIBackgroundModes"] = sorted(set(info.get("UIBackgroundModes", [])) | {"fetch", "remote-notification"})
info["BGTaskSchedulerPermittedIdentifiers"] = ["com.biocode.studios.arrive"]

with plist_path.open("wb") as f:
    plistlib.dump(info, f)
print("Info.plist: encryption flag, arm64, portrait, display name, Apple Health texts, background refresh")

# push: the device token (or the failure) goes to @capacitor/push-notifications
delegate = Path("ios/App/App/AppDelegate.swift")
src = delegate.read_text()
if "capacitorDidRegisterForRemoteNotifications" not in src:
    methods = """
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }
"""
    end = src.rstrip().rfind("}")
    if end < 0:
        sys.exit("AppDelegate.swift: no class end found")
    src = src[:end] + methods + src[end:]
    delegate.write_text(src)
    print("AppDelegate.swift: push token methods")

# XbArrive: registered at launch — also when iOS starts the app in the background for a wake (before the launch ends)
src = delegate.read_text()
if "XbArriveCore.shared.boot()" not in src:
    anchor = "didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {"
    if anchor not in src:
        sys.exit("AppDelegate.swift: didFinishLaunching not found")
    src = src.replace(anchor, anchor + "\n        XbArriveCore.shared.boot()", 1)
    delegate.write_text(src)
    print("AppDelegate.swift: XbArriveCore.shared.boot()")

# the bridge that adds the app's own plugin (XbBridgeViewController in XbArrive.swift)
board = Path("ios/App/App/Base.lproj/Main.storyboard")
sb = board.read_text()
if "XbBridgeViewController" not in sb:
    old = 'customClass="CAPBridgeViewController" customModule="Capacitor"'
    if old not in sb:
        sys.exit("Main.storyboard: the Capacitor bridge view controller not found")
    sb = sb.replace(old, 'customClass="XbBridgeViewController" customModule="App" customModuleProvider="target"', 1)
    board.write_text(sb)
    print("Main.storyboard: XbBridgeViewController")

# the silent push before the hour ({"xb": "arrive"}, content-available): wakes the app, which reads and sends the day
src = delegate.read_text()
if "didReceiveRemoteNotification userInfo" not in src:
    method = """
    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any],
                     fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void) {
        guard (userInfo["xb"] as? String) == "arrive" else { completionHandler(.noData); return }
        XbArriveCore.shared.maybeSend { completionHandler(.newData) }
    }
"""
    end = src.rstrip().rfind("}")
    src = src[:end] + method + src[end:]
    delegate.write_text(src)
    print("AppDelegate.swift: the silent push before the hour")

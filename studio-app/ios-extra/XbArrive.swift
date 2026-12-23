import BackgroundTasks
import Capacitor
import Foundation
import HealthKit

/*
 „Активност за треньора“ without the client — the iPhone twin of Android's ArrivePlugin / ArriveReceiver.
 iOS has no exact alarm for an app, so the phone wakes the app by itself:
   - Apple Health's background delivery: new steps / active energy (at most hourly — Apple's limit for steps);
   - a background refresh asked for 15 minutes before each booked hour (iOS decides the exact moment).
 On each wake: if a booked hour starts within the next 3 hours (or started ≤ 5 minutes ago), the same day summary as the
 page (studio.html readActivity) is read from Apple Health and posted to /api/s/activity — at most every 40 minutes, so the
 last one before the hour is fresh. Nothing on the screen. Apple Health is readable only while the phone is unlocked
 (its data is encrypted when locked): a wake on a locked phone reads nothing and sends nothing.
 The page calls plan() with the hours whenever they change and cancel() on „Спри и изтрий“.
*/

final class XbArriveCore {
    static let shared = XbArriveCore()
    static let taskId = "com.biocode.studios.arrive"
    private let key = "xb_arrive"
    private let store = HKHealthStore()
    private var queries: [HKObserverQuery] = []
    private let lock = NSLock()
    private var sending = false

    /// AppDelegate didFinishLaunching (also when iOS relaunches the app in the background for a wake)
    func boot() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: XbArriveCore.taskId, using: nil) { task in
            guard let t = task as? BGAppRefreshTask else { task.setTaskCompleted(success: false); return }
            self.refresh(t)
        }
        if config() != nil { observe(); schedule() }
    }

    func config() -> [String: Any]? {
        guard let c = UserDefaults.standard.dictionary(forKey: key), let url = c["url"] as? String, !url.isEmpty else { return nil }
        return c
    }

    func plan(url: String, studio: String, phone: String, token: String, at: [Double], cfg: [String: Any]) -> Int {
        let now = Date().timeIntervalSince1970 * 1000
        let next = Array(at.filter { $0 > now - 15 * 60e3 }.sorted().prefix(40))
        // cfg (optional, from the page — changes without a new build): before / after (ms around the hour), gap (ms between
        // sends), extra ([{key, type: an HK identifier, unit, mode: sum | latest | avg, hours}]) — more data, same consent
        // kept as JSON bytes: a null inside would make UserDefaults throw (an Objective-C exception, i.e. a crash)
        let raw = JSONSerialization.isValidJSONObject(cfg) ? ((try? JSONSerialization.data(withJSONObject: cfg)) ?? Data()) : Data()
        UserDefaults.standard.set(["url": url, "studio": studio, "phone": phone, "token": token, "at": next, "cfg": raw], forKey: key)
        observe()
        schedule()
        return next.count
    }

    func cancel() {
        UserDefaults.standard.removeObject(forKey: key)
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: XbArriveCore.taskId)
        lock.lock()
        let qs = queries
        queries = []
        lock.unlock()
        for q in qs { store.stop(q) }
        store.disableAllBackgroundDelivery { _, _ in }
    }

    private func observe() {
        guard HKHealthStore.isHealthDataAvailable() else { return }
        lock.lock()
        let started = !queries.isEmpty
        lock.unlock()
        if started { return }
        for id in [HKQuantityTypeIdentifier.stepCount, .activeEnergyBurned] {
            guard let type = HKQuantityType.quantityType(forIdentifier: id) else { continue }
            let q = HKObserverQuery(sampleType: type, predicate: nil) { _, done, error in
                if error != nil { done(); return }
                self.maybeSend { done() }
            }
            lock.lock()
            queries.append(q)
            lock.unlock()
            store.execute(q)
            store.enableBackgroundDelivery(for: type, frequency: .hourly) { _, _ in }
        }
    }

    /// the background refresh: 15 minutes before the next booked hour that has not started yet
    private func schedule() {
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: XbArriveCore.taskId)
        guard let c = config(), let at = c["at"] as? [Double] else { return }
        let now = Date().timeIntervalSince1970 * 1000
        guard let t = at.first(where: { $0 + 10 * 60e3 > now + 60e3 }) else { return }   // t = the hour − 10 minutes
        let r = BGAppRefreshTaskRequest(identifier: XbArriveCore.taskId)
        r.earliestBeginDate = Date(timeIntervalSince1970: max(now + 60e3, t - 5 * 60e3) / 1000)
        try? BGTaskScheduler.shared.submit(r)
    }

    private func refresh(_ task: BGAppRefreshTask) {
        schedule()
        task.expirationHandler = { task.setTaskCompleted(success: false) }
        maybeSend { task.setTaskCompleted(success: true) }
    }

    /// within 3 hours before a booked hour (or ≤ 5 minutes after it started), at most every 40 minutes
    func maybeSend(_ done: @escaping () -> Void) {
        guard let c = config(), let at = c["at"] as? [Double], let url = URL(string: c["url"] as? String ?? "") else { done(); return }
        let now = Date().timeIntervalSince1970 * 1000
        let cfg = (c["cfg"] as? Data).flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any] ?? [:]
        let num = { (k: String, d: Double, lo: Double, hi: Double) -> Double in min(max((cfg[k] as? NSNumber)?.doubleValue ?? d, lo), hi) }
        let before = num("before", 3 * 3600e3, 0, 12 * 3600e3), after = num("after", 5 * 60e3, 0, 2 * 3600e3), gap = num("gap", 40 * 60e3, 5 * 60e3, 12 * 3600e3)
        let near = at.contains { t in let hour = t + 10 * 60e3; return now >= hour - before && now <= hour + after }
        let last = UserDefaults.standard.double(forKey: key + ".sent")
        lock.lock()
        let go = near && now - last > gap && !sending
        if go { sending = true }
        lock.unlock()
        guard go else { done(); return }
        DispatchQueue.global(qos: .utility).async {
            var data = self.read()
            self.readExtra(cfg["extra"] as? [[String: Any]] ?? [], into: &data)
            let finish = { self.lock.lock(); self.sending = false; self.lock.unlock(); done() }
            guard !data.isEmpty else { finish(); return }
            let body: [String: Any] = ["studio": c["studio"] ?? "", "phone": c["phone"] ?? "", "token": c["token"] ?? "", "os": "ios", "data": data]
            var req = URLRequest(url: url, timeoutInterval: 10)
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try? JSONSerialization.data(withJSONObject: body)
            URLSession.shared.dataTask(with: req) { _, resp, _ in
                if let h = resp as? HTTPURLResponse, h.statusCode < 500 { UserDefaults.standard.set(now, forKey: self.key + ".sent") }
                finish()
            }.resume()
        }
    }

    // ── the day, as the page reads it (studio.html readActivity / ArriveReceiver.read) ──

    private func wait(_ f: (@escaping () -> Void) -> Void) {
        let s = DispatchSemaphore(value: 0)
        f { s.signal() }
        _ = s.wait(timeout: .now() + 8)
    }

    private func sum(_ id: HKQuantityTypeIdentifier, _ unit: HKUnit, _ a: Date, _ b: Date) -> Double? {
        guard let type = HKQuantityType.quantityType(forIdentifier: id) else { return nil }
        var out: Double?
        wait { signal in
            let q = HKStatisticsQuery(quantityType: type, quantitySamplePredicate: HKQuery.predicateForSamples(withStart: a, end: b),
                                      options: .cumulativeSum) { _, st, _ in
                out = st?.sumQuantity()?.doubleValue(for: unit)
                signal()
            }
            store.execute(q)
        }
        return out
    }

    private func samples(_ type: HKSampleType, _ a: Date, _ b: Date) -> [HKSample] {
        var out: [HKSample] = []
        wait { signal in
            let q = HKSampleQuery(sampleType: type, predicate: HKQuery.predicateForSamples(withStart: a, end: b), limit: 1000,
                                  sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)]) { _, s, _ in
                out = s ?? []
                signal()
            }
            store.execute(q)
        }
        return out
    }

    /// the newest value (≤ 36 h) and the average of the 14 days before it
    private func latestAndNorm(_ out: inout [String: Any], _ key: String, _ id: HKQuantityTypeIdentifier, _ unit: HKUnit, _ now: Date) {
        guard let type = HKQuantityType.quantityType(forIdentifier: id) else { return }
        let xs = samples(type, now.addingTimeInterval(-15 * 86400), now).compactMap { s -> (Double, Double)? in
            guard let q = s as? HKQuantitySample else { return nil }
            let v = q.quantity.doubleValue(for: unit)
            return v > 0 ? (q.endDate.timeIntervalSince1970, v) : nil
        }
        guard let last = xs.last else { return }
        if now.timeIntervalSince1970 - last.0 < 36 * 3600 { out[key] = Int(last.1.rounded()) }
        let older = xs.filter { $0.0 < last.0 - 12 * 3600 }
        if older.count >= 4 { out[key + "14"] = Int((older.map { $0.1 }.reduce(0, +) / Double(older.count)).rounded()) }
    }

    func read() -> [String: Any] {
        var out: [String: Any] = [:]
        let now = Date()
        let cal = Calendar.current
        let t0 = cal.startOfDay(for: now)
        if let v = sum(.stepCount, .count(), t0, now), v > 0 { out["steps"] = Int(v.rounded()) }
        var total = 0.0, days = 0
        for d in 1...7 {   // the 7 full days before today: the average of the days with any steps
            guard let a = cal.date(byAdding: .day, value: -d, to: t0), let b = cal.date(byAdding: .day, value: 1, to: a) else { continue }
            if let v = sum(.stepCount, .count(), a, b), v > 300 { total += v; days += 1; if d == 1 { out["steps1"] = Int(v.rounded()) } }
        }
        if days >= 3 { out["steps7"] = Int((total / Double(days)).rounded()) }
        if let v = sum(.activeEnergyBurned, .kilocalorie(), t0, now), v > 0 { out["kcal"] = Int(v.rounded()) }
        if let type = HKCategoryType.categoryType(forIdentifier: .sleepAnalysis) {   // last night (what ended after 18:00 yesterday, at most 24 h ago) and the one before
            let cut = max(t0.addingTimeInterval(-6 * 3600), now.addingTimeInterval(-86400))
            let all = samples(type, cut.addingTimeInterval(-36 * 3600), now).compactMap { $0 as? HKCategorySample }
            let span = { (s: [HKCategorySample]) in s.reduce(0.0) { $0 + $1.endDate.timeIntervalSince($1.startDate) / 60 } }
            // asleep (1 unspecified, 3 core, 4 deep, 5 REM); only "in bed" (0) when a source gives nothing else; never awake (2)
            let night = { (key: String, ss: [HKCategorySample]) in
                let asleep = ss.filter { [1, 3, 4, 5].contains($0.value) }
                let min = asleep.isEmpty ? span(ss.filter { $0.value == 0 }) : span(asleep)
                if min >= 60 { out[key] = (min / 6).rounded() / 10 }
            }
            night("sleep", all.filter { $0.endDate > cut })
            night("sleep1", all.filter { $0.endDate <= cut && $0.endDate > cut.addingTimeInterval(-86400) })
        }
        latestAndNorm(&out, "rhr", .restingHeartRate, HKUnit.count().unitDivided(by: .minute()), now)
        latestAndNorm(&out, "hrv", .heartRateVariabilitySDNN, .secondUnit(with: .milli), now)
        if let type = HKQuantityType.quantityType(forIdentifier: .bodyMass),
           let w = samples(type, now.addingTimeInterval(-30 * 86400), now).last as? HKQuantitySample {
            out["weight"] = (w.quantity.doubleValue(for: .gramUnit(with: .kilo)) * 10).rounded() / 10
            out["weightAt"] = Int(w.endDate.timeIntervalSince1970 * 1000)
        }
        let ws: [[String: Any]] = samples(HKObjectType.workoutType(), now.addingTimeInterval(-48 * 3600), now).compactMap { s in
            guard let w = s as? HKWorkout else { return nil }
            let min = Int(w.endDate.timeIntervalSince(w.startDate) / 60)
            if min < 5 { return nil }   // as the page: short ones are not a workout
            return ["type": XbArriveCore.typeOf(w.workoutActivityType), "min": min, "end": Int(w.endDate.timeIntervalSince1970 * 1000)]
        }
        if !ws.isEmpty { out["workouts"] = ws }
        return out
    }

    /// units by name — only these (HKUnit(from:) would crash the app on a wrong string)
    static func unit(_ s: String) -> HKUnit? {
        switch s {
        case "count": return .count()
        case "count/min": return HKUnit.count().unitDivided(by: .minute())
        case "kcal": return .kilocalorie()
        case "kg": return .gramUnit(with: .kilo)
        case "g": return .gram()
        case "m": return .meter()
        case "km": return .meterUnit(with: .kilo)
        case "cm": return .meterUnit(with: .centi)
        case "%": return .percent()
        case "ms": return .secondUnit(with: .milli)
        case "s": return .second()
        case "min": return .minute()
        case "degC": return .degreeCelsius()
        case "mL": return .literUnit(with: .milli)
        case "L": return .liter()
        case "mmHg": return .millimeterOfMercury()
        case "mg/dL": return HKUnit.gramUnit(with: .milli).unitDivided(by: .literUnit(with: .deci))
        case "mmol/L": return HKUnit.moleUnit(with: .milli, molarMass: HKUnitMolarMassBloodGlucose).unitDivided(by: .liter())
        case "mL/(kg*min)": return HKUnit.literUnit(with: .milli).unitDivided(by: HKUnit.gramUnit(with: .kilo).unitMultiplied(by: .minute()))
        default: return nil
        }
    }

    /// more of Apple Health by the page's list (cfg.extra): sum (since midnight, or the last `hours`), latest (≤ hours), avg
    func readExtra(_ list: [[String: Any]], into out: inout [String: Any]) {
        let now = Date()
        for x in list.prefix(20) {
            guard let k = x["key"] as? String, k.range(of: "^[a-zA-Z0-9_]{1,24}$", options: .regularExpression) != nil, out[k] == nil,
                  let id = x["type"] as? String, id.hasPrefix("HKQuantityTypeIdentifier"),
                  let type = HKQuantityType.quantityType(forIdentifier: HKQuantityTypeIdentifier(rawValue: id)),
                  let u = XbArriveCore.unit(x["unit"] as? String ?? ""), type.is(compatibleWith: u) else { continue }
            let hours = min(max((x["hours"] as? NSNumber)?.doubleValue ?? 24, 1), 24 * 31)
            let from = now.addingTimeInterval(-hours * 3600)
            let mode = x["mode"] as? String ?? "latest"
            if mode == "sum" {
                guard type.aggregationStyle == .cumulative else { continue }
                let a = x["hours"] == nil ? Calendar.current.startOfDay(for: now) : from
                if let v = sum(HKQuantityTypeIdentifier(rawValue: id), u, a, now), v > 0 { out[k] = (v * 10).rounded() / 10 }
                continue
            }
            let vs = samples(type, from, now).compactMap { ($0 as? HKQuantitySample)?.quantity.doubleValue(for: u) }
            guard !vs.isEmpty else { continue }
            let v = mode == "avg" ? vs.reduce(0, +) / Double(vs.count) : vs[vs.count - 1]
            out[k] = (v * 10).rounded() / 10
        }
    }

    /// Apple's own permission screen for more data types (the page's list; only known types; read only)
    func authorize(_ ids: [String], _ done: @escaping (Bool) -> Void) {
        guard HKHealthStore.isHealthDataAvailable() else { done(false); return }
        var set = Set<HKObjectType>()
        for id in ids.prefix(40) {
            if id.hasPrefix("HKQuantityTypeIdentifier"), let t = HKQuantityType.quantityType(forIdentifier: HKQuantityTypeIdentifier(rawValue: id)) { set.insert(t) }
            if id.hasPrefix("HKCategoryTypeIdentifier"), let t = HKCategoryType.categoryType(forIdentifier: HKCategoryTypeIdentifier(rawValue: id)) { set.insert(t) }
            if id == "HKWorkoutTypeIdentifier" { set.insert(HKObjectType.workoutType()) }
        }
        guard !set.isEmpty else { done(false); return }
        store.requestAuthorization(toShare: nil, read: set) { ok, _ in done(ok) }
    }

    static func typeOf(_ t: HKWorkoutActivityType) -> String {
        switch t {
        case .running: return "running"
        case .walking: return "walking"
        case .cycling: return "cycling"
        case .traditionalStrengthTraining, .functionalStrengthTraining: return "strength"
        case .swimming: return "swimming"
        case .yoga: return "yoga"
        case .highIntensityIntervalTraining: return "hiit"
        default: return "other"
        }
    }
}

/// the page's side: the same calls as Android's XbArrive (status / background / plan / cancel)
@objc(XbArrivePlugin)
public class XbArrivePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "XbArrivePlugin"
    public let jsName = "XbArrive"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "background", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "plan", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "authorize", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sendNow", returnType: CAPPluginReturnPromise),
    ]

    /// Apple never tells an app whether reading is allowed — the Health permission already covers the background
    @objc func status(_ call: CAPPluginCall) {
        // v: what this build can do (2: cfg, extra, authorize, sendNow) — the page asks before it uses something newer
        call.resolve(["available": HKHealthStore.isHealthDataAvailable(), "granted": true, "v": 2])
    }

    @objc func background(_ call: CAPPluginCall) {
        call.resolve(["granted": true])
    }

    /// {url, studio, phone, token, at: [ms, …]} — at = each booked hour − 10 minutes (as on Android)
    @objc func plan(_ call: CAPPluginCall) {
        let at = (call.options["at"] as? [Any] ?? []).compactMap { ($0 as? NSNumber)?.doubleValue }
        let n = XbArriveCore.shared.plan(url: call.getString("url") ?? "", studio: call.getString("studio") ?? "",
                                         phone: call.getString("phone") ?? "", token: call.getString("token") ?? "", at: at,
                                         cfg: call.options["cfg"] as? [String: Any] ?? [:])
        call.resolve(["planned": n])
    }

    /// {read: ["HKQuantityTypeIdentifier…", …]} — Apple's screen for more types (read only)
    @objc func authorize(_ call: CAPPluginCall) {
        let ids = (call.options["read"] as? [Any] ?? []).compactMap { $0 as? String }
        XbArriveCore.shared.authorize(ids) { ok in call.resolve(["ok": ok]) }
    }

    /// the background path once, now (a check from the page; the same window and gap rules)
    @objc func sendNow(_ call: CAPPluginCall) {
        XbArriveCore.shared.maybeSend { call.resolve() }
    }

    @objc func cancel(_ call: CAPPluginCall) {
        XbArriveCore.shared.cancel()
        call.resolve()
    }
}

/// the app's own plugin goes in with the bridge (Main.storyboard points here — add-entitlements.rb / patch-ios.py)
class XbBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(XbArrivePlugin())
    }
}

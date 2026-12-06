import Capacitor
import Foundation
import HealthKit
import UIKit

/**
 * Apple Health: what a diary day adds up to (energy, protein, carbohydrates, fat and
 * a few more) goes to Apple Health as one sample per value spanning that day, behind the switch in
 * Settings → iPhone app (src/lib/client/appleHealth.ts decides what and when).
 *
 * Each sample carries a sync identifier of its own ("opennutrition-<day>-<value>") and a newer
 * sync version on every write, so writing a day again replaces what Apple Health has for it
 * instead of adding to it, and removing a day finds exactly what openNutrition wrote.
 *
 * Behind switches of their own (src/lib/client/healthSync.ts), asked for with requestExtras:
 *  - weigh-ins (bodyMass) are read for the weight history;
 *  - insulin doses logged in openNutrition are written as insulin delivery, and the blood glucose
 *    noted with one as a glucose sample ("opennutrition-insulin-<dose id>", "opennutrition-glucose-…"),
 *    and doses other apps (a pump's, a pen's) wrote are read. openNutrition's own are never read back.
 */
@objc(OnHealthPlugin)
public class OnHealthPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OnHealthPlugin"
    public let jsName = "OnHealth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveDay", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "removeDay", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "capabilities", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestExtras", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readWeights", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readInsulin", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveDoses", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "removeDoses", returnType: CAPPluginReturnPromise),
    ]

    private let store = HKHealthStore()

    /// The payload keys (appleHealth.ts HEALTH_FIELDS) and what they are in Apple Health.
    static let fields: [(key: String, id: HKQuantityTypeIdentifier, unit: HKUnit)] = [
        ("energy", .dietaryEnergyConsumed, .kilocalorie()),
        ("protein", .dietaryProtein, .gram()),
        ("carbohydrate", .dietaryCarbohydrates, .gram()),
        ("fat", .dietaryFatTotal, .gram()),
        ("saturatedFat", .dietaryFatSaturated, .gram()),
        ("sugars", .dietarySugar, .gram()),
        ("fibre", .dietaryFiber, .gram()),
        ("sodium", .dietarySodium, .gramUnit(with: .milli)),
        ("caffeine", .dietaryCaffeine, .gramUnit(with: .milli)),
        ("water", .dietaryWater, .literUnit(with: .milli)),
    ]

    private var types: [HKQuantityType] { OnHealthPlugin.fields.compactMap { HKQuantityType.quantityType(forIdentifier: $0.id) } }
    private var energy: HKQuantityType { HKQuantityType.quantityType(forIdentifier: .dietaryEnergyConsumed)! }

    /// Energy is what the switch is about; a person may still refuse single values in the dialog.
    private var granted: Bool { store.authorizationStatus(for: energy) == .sharingAuthorized }

    @objc func status(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.resolve(["status": "unsupported", "granted": false])
            return
        }
        call.resolve(["status": "available", "granted": granted])
    }

    @objc override public func requestPermissions(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else { call.resolve(["granted": false]); return }
        store.requestAuthorization(toShare: Set(types), read: []) { _, _ in
            call.resolve(["granted": self.granted])
        }
    }

    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let url = URL(string: "x-apple-health://") { UIApplication.shared.open(url) }
            call.resolve()
        }
    }

    /// { date: "YYYY-MM-DD", values: { energy: 2140, protein: 151, ... } }: the day as it is now.
    /// A value the day no longer has (the last entry with fibre deleted) is removed from Apple Health.
    @objc func saveDay(_ call: CAPPluginCall) {
        guard let date = call.getString("date"), let range = OnHealthPlugin.dayRange(date) else {
            call.reject("date must be YYYY-MM-DD", "invalid")
            return
        }
        let (start, end) = range
        let values = call.getObject("values") ?? [:]
        Task {
            do {
                guard self.granted else { throw HKError(.errorAuthorizationDenied) }
                var samples: [HKQuantitySample] = []
                var gone: [(HKQuantityType, String)] = []
                for f in OnHealthPlugin.fields {
                    guard let type = HKQuantityType.quantityType(forIdentifier: f.id) else { continue }
                    let id = OnHealthPlugin.syncId(date, f.key)
                    let raw = values[f.key]
                    guard let v = (raw as? NSNumber)?.doubleValue ?? (raw as? Double), v.isFinite, v > 0 else {
                        gone.append((type, id))
                        continue
                    }
                    // a value refused in the Health dialog is skipped, the others still go in
                    guard self.store.authorizationStatus(for: type) == .sharingAuthorized else { continue }
                    samples.append(HKQuantitySample(type: type, quantity: HKQuantity(unit: f.unit, doubleValue: v),
                                                    start: start, end: end, metadata: OnHealthPlugin.syncMetadata(id)))
                }
                if !samples.isEmpty { try await self.store.save(samples) }
                for (type, id) in gone where self.store.authorizationStatus(for: type) == .sharingAuthorized {
                    try await self.delete(type, ids: [id])
                }
                call.resolve(["saved": samples.count])
            } catch {
                self.fail(call, error)
            }
        }
    }

    /// { date }: everything openNutrition wrote for that day comes out of Apple Health.
    @objc func removeDay(_ call: CAPPluginCall) {
        guard let date = call.getString("date"), OnHealthPlugin.dayRange(date) != nil else {
            call.reject("date must be YYYY-MM-DD", "invalid")
            return
        }
        Task {
            do {
                for f in OnHealthPlugin.fields {
                    guard let type = HKQuantityType.quantityType(forIdentifier: f.id),
                          self.store.authorizationStatus(for: type) == .sharingAuthorized else { continue }
                    try await self.delete(type, ids: [OnHealthPlugin.syncId(date, f.key)])
                }
                call.resolve()
            } catch {
                self.fail(call, error)
            }
        }
    }

    // ------------------------------------------------ weight and insulin --

    private var bodyMass: HKQuantityType { HKQuantityType.quantityType(forIdentifier: .bodyMass)! }
    private var insulin: HKQuantityType { HKQuantityType.quantityType(forIdentifier: .insulinDelivery)! }
    private var glucose: HKQuantityType { HKQuantityType.quantityType(forIdentifier: .bloodGlucose)! }
    static let mgPerDl = HKUnit(from: "mg/dL")

    @objc func capabilities(_ call: CAPPluginCall) {
        let ok = HKHealthStore.isHealthDataAvailable()
        call.resolve(["weight": ok, "insulinWrite": ok, "insulinRead": ok, "glucoseWrite": ok])
    }

    /// { weight?: true, insulin?: true }: Health's dialog for what that needs. Apple Health never says
    /// whether reading was allowed (that is private), so a finished dialog counts as yes; a write
    /// refused there is skipped on every write.
    @objc func requestExtras(_ call: CAPPluginCall) {
        let weight = call.getBool("weight") ?? false
        let ins = call.getBool("insulin") ?? false
        guard HKHealthStore.isHealthDataAvailable(), weight || ins else {
            call.resolve(["weight": false, "insulin": false])
            return
        }
        var share: Set<HKSampleType> = Set(types)
        var read = Set<HKObjectType>()
        if weight { read.insert(bodyMass) }
        if ins {
            share.insert(insulin)
            share.insert(glucose)
            read.insert(insulin)
        }
        store.requestAuthorization(toShare: share, read: read) { ok, _ in
            call.resolve(["weight": weight && ok, "insulin": ins && ok])
        }
    }

    /// { from: ISO time }: every weigh-in since then.
    @objc func readWeights(_ call: CAPPluginCall) {
        guard let from = OnHealthPlugin.date(call.getString("from")) else {
            call.reject("from must be an ISO time", "invalid")
            return
        }
        Task {
            do {
                let items = try await self.samples(self.bodyMass, from: from).map { s -> [String: Any] in
                    ["id": s.uuid.uuidString, "at": OnHealthPlugin.iso(s.startDate), "kg": s.quantity.doubleValue(for: .gramUnit(with: .kilo))]
                }
                call.resolve(["items": items])
            } catch {
                self.fail(call, error)
            }
        }
    }

    /// { from }: insulin doses since then that other apps wrote, with basal or bolus.
    @objc func readInsulin(_ call: CAPPluginCall) {
        guard let from = OnHealthPlugin.date(call.getString("from")) else {
            call.reject("from must be an ISO time", "invalid")
            return
        }
        Task {
            do {
                let items = try await self.samples(self.insulin, from: from).compactMap { s -> [String: Any]? in
                    if let id = s.metadata?[HKMetadataKeySyncIdentifier] as? String, id.hasPrefix("opennutrition-") { return nil }
                    var reason: Any = NSNull()
                    if let raw = (s.metadata?[HKMetadataKeyInsulinDeliveryReason] as? NSNumber)?.intValue,
                       let r = HKInsulinDeliveryReason(rawValue: raw) {
                        reason = r == .basal ? "basal" : "bolus"
                    }
                    return ["id": s.uuid.uuidString, "at": OnHealthPlugin.iso(s.startDate),
                            "units": s.quantity.doubleValue(for: .internationalUnit()), "reason": reason]
                }
                call.resolve(["items": items])
            } catch {
                self.fail(call, error)
            }
        }
    }

    /// { doses: [{ id, at, units, kind, glucose }] }: each dose as it is now, replacing what was
    /// written for it before; a dose without a glucose (any more) has its glucose sample removed.
    @objc func saveDoses(_ call: CAPPluginCall) {
        let doses = (call.getArray("doses") ?? []).compactMap { $0 as? JSObject }
        Task {
            do {
                let canInsulin = self.store.authorizationStatus(for: self.insulin) == .sharingAuthorized
                let canGlucose = self.store.authorizationStatus(for: self.glucose) == .sharingAuthorized
                var samples: [HKQuantitySample] = []
                var gone: [String] = []
                for d in doses {
                    guard let id = d["id"] as? String, let at = OnHealthPlugin.date(d["at"] as? String) else { continue }
                    if canInsulin, let units = OnHealthPlugin.number(d["units"]), units > 0 {
                        let reason: HKInsulinDeliveryReason = (d["kind"] as? String) == "basal" ? .basal : .bolus
                        var meta = OnHealthPlugin.syncMetadata("opennutrition-insulin-\(id)")
                        meta[HKMetadataKeyInsulinDeliveryReason] = NSNumber(value: reason.rawValue)
                        samples.append(HKQuantitySample(type: self.insulin, quantity: HKQuantity(unit: .internationalUnit(), doubleValue: units),
                                                        start: at, end: at, metadata: meta))
                    }
                    if canGlucose {
                        if let mg = OnHealthPlugin.number(d["glucose"]), mg > 0 {
                            samples.append(HKQuantitySample(type: self.glucose, quantity: HKQuantity(unit: OnHealthPlugin.mgPerDl, doubleValue: mg),
                                                            start: at, end: at, metadata: OnHealthPlugin.syncMetadata("opennutrition-glucose-\(id)")))
                        } else {
                            gone.append("opennutrition-glucose-\(id)")
                        }
                    }
                }
                if !samples.isEmpty { try await self.store.save(samples) }
                if !gone.isEmpty { try await self.delete(self.glucose, ids: gone) }
                call.resolve(["saved": samples.count])
            } catch {
                self.fail(call, error)
            }
        }
    }

    /// { ids: [dose id] }: doses deleted in openNutrition leave Apple Health too.
    @objc func removeDoses(_ call: CAPPluginCall) {
        let ids = (call.getArray("ids") ?? []).compactMap { $0 as? String }
        Task {
            do {
                if self.store.authorizationStatus(for: self.insulin) == .sharingAuthorized {
                    try await self.delete(self.insulin, ids: ids.map { "opennutrition-insulin-\($0)" })
                }
                if self.store.authorizationStatus(for: self.glucose) == .sharingAuthorized {
                    try await self.delete(self.glucose, ids: ids.map { "opennutrition-glucose-\($0)" })
                }
                call.resolve()
            } catch {
                self.fail(call, error)
            }
        }
    }

    private func samples(_ type: HKQuantityType, from: Date) async throws -> [HKQuantitySample] {
        let predicate = HKQuery.predicateForSamples(withStart: from, end: nil, options: [])
        let sort = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)
        return try await withCheckedThrowingContinuation { (cont: CheckedContinuation<[HKQuantitySample], Error>) in
            let query = HKSampleQuery(sampleType: type, predicate: predicate, limit: 10000, sortDescriptors: [sort]) { _, results, error in
                if let error = error { cont.resume(throwing: error) } else { cont.resume(returning: (results as? [HKQuantitySample]) ?? []) }
            }
            store.execute(query)
        }
    }

    static func number(_ v: Any?) -> Double? {
        if let n = v as? NSNumber { return n.doubleValue }
        if let d = v as? Double { return d }
        if let i = v as? Int { return Double(i) }
        return nil
    }

    /// ISO 8601 with or without fractions of a second (JavaScript's toISOString has them).
    static func date(_ s: String?) -> Date? {
        guard let s = s else { return nil }
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: s) { return d }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: s)
    }

    static func iso(_ d: Date) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.string(from: d)
    }

    static func syncId(_ date: String, _ key: String) -> String { "opennutrition-\(date)-\(key)" }

    /// Each write a newer version than the last, so Apple Health replaces the one it has.
    static func syncMetadata(_ id: String) -> [String: Any] {
        [HKMetadataKeySyncIdentifier: id, HKMetadataKeySyncVersion: NSNumber(value: Int64(Date().timeIntervalSince1970 * 1000))]
    }

    /// The local calendar day: midnight to midnight on this iPhone, like the diary.
    static func dayRange(_ date: String) -> (Date, Date)? {
        let parts = date.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        var c = DateComponents()
        c.year = parts[0]; c.month = parts[1]; c.day = parts[2]
        let cal = Calendar.current
        guard let start = cal.date(from: c), let next = cal.date(byAdding: .day, value: 1, to: start) else { return nil }
        // Apple Health counts a sample in the day it starts; ending a second early keeps it there.
        return (start, next.addingTimeInterval(-1))
    }

    private func delete(_ type: HKObjectType, ids: [String]) async throws {
        let predicate = HKQuery.predicateForObjects(withMetadataKey: HKMetadataKeySyncIdentifier, allowedValues: ids)
        try await withCheckedThrowingContinuation { (cont: CheckedContinuation<Void, Error>) in
            store.deleteObjects(of: type, predicate: predicate) { _, _, error in
                if let error = error { cont.resume(throwing: error) } else { cont.resume() }
            }
        }
    }

    private func fail(_ call: CAPPluginCall, _ error: Error) {
        if let hk = error as? HKError, hk.code == .errorAuthorizationDenied || hk.code == .errorAuthorizationNotDetermined {
            call.reject("Apple Health permission not granted", "permission")
        } else if !HKHealthStore.isHealthDataAvailable() {
            call.reject("Apple Health is not available", "unavailable")
        } else {
            call.reject(error.localizedDescription, "failed")
        }
    }
}

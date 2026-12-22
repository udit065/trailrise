import Foundation

/// The newest widget JSON from the web app, kept in the App Group so the app and the
/// widget extension can both read it. Same contract as the Android side (docs/architecture.md).
enum WidgetStore {
    static let suiteName = "group.com.trailrise.app"
    static let key = "trailrise.widget.json"

    static func save(_ json: String) {
        UserDefaults(suiteName: suiteName)?.set(json, forKey: key)
    }

    static func load() -> String? {
        UserDefaults(suiteName: suiteName)?.string(forKey: key)
    }
}

/// Parsed copy of the widget data, plus the next-day rule from the contract:
/// same date → today's list; yesterday's date → the "tomorrow" list is today; otherwise ask to open the app.
struct WidgetDay {
    struct Task: Hashable {
        let text: String
        let done: Bool
    }

    struct Goal {
        let title: String
        let n: Int
        let of: Int
        let unit: String
        let pct: Int
    }

    var needsPlan: Bool
    var tasks: [Task]
    var done: Int
    var total: Int
    var goal: Goal?
    var mapReached: Int
    var mapTotal: Int

    static func resolve(json: String?, now: Date = Date()) -> WidgetDay {
        let empty = WidgetDay(needsPlan: true, tasks: [], done: 0, total: 0, goal: nil, mapReached: 0, mapTotal: 0)
        guard let json = json,
              let data = json.data(using: .utf8),
              let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        else { return empty }

        let date = obj["date"] as? String
        let tasks = readTasks(obj["tasks"])
        let tomorrow = readTasks(obj["tomorrow"])

        var goal: Goal?
        if let g = obj["goal"] as? [String: Any] {
            let of = max(0, g["of"] as? Int ?? 0)
            let n = max(0, g["n"] as? Int ?? 0)
            let pct = g["pct"] as? Int ?? (of > 0 ? Int((Double(n) * 100.0 / Double(of)).rounded()) : 0)
            goal = Goal(title: clean(g["t"] as? String ?? ""), n: n, of: of,
                        unit: clean(g["unit"] as? String ?? ""), pct: min(100, max(0, pct)))
        }
        var reached = 0
        var mapTotal = 0
        if let m = obj["map"] as? [String: Any] {
            mapTotal = max(0, m["total"] as? Int ?? 0)
            reached = min(mapTotal, max(0, m["reached"] as? Int ?? 0))
        }

        let todayKey = key(now, offset: 0)
        if date == todayKey {
            let total = max(0, obj["total"] as? Int ?? tasks.count)
            let done = min(total, max(0, obj["done"] as? Int ?? 0))
            return WidgetDay(needsPlan: false, tasks: tasks, done: done, total: total,
                             goal: goal, mapReached: reached, mapTotal: mapTotal)
        }
        if date == key(now, offset: -1) {
            return WidgetDay(needsPlan: false, tasks: tomorrow, done: tomorrow.filter { $0.done }.count,
                             total: tomorrow.count, goal: goal, mapReached: reached, mapTotal: mapTotal)
        }
        return WidgetDay(needsPlan: true, tasks: [], done: 0, total: 0, goal: goal,
                         mapReached: reached, mapTotal: mapTotal)
    }

    private static func readTasks(_ raw: Any?) -> [Task] {
        guard let arr = raw as? [[String: Any]] else { return [] }
        var out: [Task] = []
        for t in arr {
            let text = clean(t["t"] as? String ?? "")
            if text.isEmpty { continue }
            out.append(Task(text: text, done: t["done"] as? Bool ?? false))
            if out.count == 6 { break }
        }
        return out
    }

    private static func clean(_ s: String) -> String {
        s.replacingOccurrences(of: "[\\r\\n\\t]+", with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespaces)
    }

    static func key(_ date: Date, offset: Int) -> String {
        let cal = Calendar.current
        let d = cal.date(byAdding: .day, value: offset, to: date) ?? date
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone.current
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: d)
    }
}

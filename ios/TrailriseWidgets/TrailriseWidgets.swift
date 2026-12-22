import WidgetKit
import SwiftUI

// Palette from docs/architecture.md
private enum Look {
    static let lSkyTop = Color(hex: 0xff9b78), lSkyBottom = Color(hex: 0xffdcc0), lSun = Color(hex: 0xfff3d6)
    static let lRidges = [0xf4b8a2, 0xdb968e, 0x7c5f6f, 0x46566a, 0x1f4a56, 0x0c3239].map { Color(hex: $0) }
    static let lPage = Color(hex: 0xf1f8f7), lInk = Color(hex: 0x0c2f36), lButton = Color(hex: 0x0f5560)
    static let lAccent = Color(hex: 0xc8371b), lRoad = Color(hex: 0xf3dcb4), lRoadEdge = Color(hex: 0xd9b684)

    static let dSkyTop = Color(hex: 0x0a1c33), dSkyBottom = Color(hex: 0x2c6076), dMoon = Color(hex: 0xf3f6e8)
    static let dRidges = [0x3d6b7c, 0x315a6b, 0x264b5b, 0x1c3d4b, 0x143039, 0x0d252d].map { Color(hex: $0) }
    static let dPage = Color(hex: 0x071a1f), dInk = Color(hex: 0xe9f4f2), dButton = Color(hex: 0x8fd6cf)
    static let dAccent = Color(hex: 0xff8f70), dRoad = Color(hex: 0x2d5560), dRoadEdge = Color(hex: 0x1c3c45)

    static let gold = Color(hex: 0xffc93a)
}

extension Color {
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 0xff) / 255, green: Double((hex >> 8) & 0xff) / 255,
                  blue: Double(hex & 0xff) / 255)
    }
}

struct TrailEntry: TimelineEntry {
    let date: Date
    let day: WidgetDay
    let json: String?
}

/// One refresh per day at about 00:05, so the day rolls over without polling.
struct TrailProvider: TimelineProvider {
    func placeholder(in context: Context) -> TrailEntry {
        TrailEntry(date: Date(), day: WidgetDay.resolve(json: nil), json: nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (TrailEntry) -> Void) {
        completion(entry(at: Date()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<TrailEntry>) -> Void) {
        let now = Date()
        let cal = Calendar.current
        let tomorrow = cal.date(byAdding: .day, value: 1, to: now) ?? now.addingTimeInterval(86400)
        let midnight = cal.date(bySettingHour: 0, minute: 5, second: 0, of: tomorrow) ?? tomorrow
        completion(Timeline(entries: [entry(at: now)], policy: .after(midnight)))
    }

    private func entry(at date: Date) -> TrailEntry {
        let json = WidgetStore.load()
        return TrailEntry(date: date, day: WidgetDay.resolve(json: json, now: date), json: json)
    }
}

// MARK: - Scenery

struct Ridges: View {
    let dark: Bool
    let top: CGFloat
    let count: Int
    let amp: CGFloat

    var body: some View {
        Canvas { ctx, size in
            let colours = dark ? Look.dRidges : Look.lRidges
            let n = colours.count
            let from = max(0, n - count * 2)
            let used = n - from
            for k in 0..<used {
                let idx = from + k
                let frac = used <= 1 ? 1 : CGFloat(k) / CGFloat(used - 1)
                let base = size.height * (top + (1 - top) * frac)
                let a = size.height * amp * (0.6 + 0.6 * frac)
                let phase = CGFloat(idx) * 1.7
                var p = Path()
                p.move(to: CGPoint(x: 0, y: size.height))
                let steps = 48
                for i in 0...steps {
                    let x = size.width * CGFloat(i) / CGFloat(steps)
                    let t = CGFloat(i) / CGFloat(steps) * .pi * 2
                    let y = base - a * (0.55 * sin(1.3 * t + phase) + 0.35 * sin(2.9 * t + phase * 0.6) + 0.15)
                    p.addLine(to: CGPoint(x: x, y: y))
                }
                p.addLine(to: CGPoint(x: size.width, y: size.height))
                p.closeSubpath()
                ctx.fill(p, with: .color(colours[idx]))
            }
        }
    }
}

struct Sky: View {
    let dark: Bool
    var body: some View {
        LinearGradient(colors: dark ? [Look.dSkyTop, Look.dSkyBottom] : [Look.lSkyTop, Look.lSkyBottom],
                       startPoint: .top, endPoint: .bottom)
    }
}

// MARK: - Sunrise (small square)

struct SunriseView: View {
    let day: WidgetDay
    @Environment(\.colorScheme) var scheme

    var body: some View {
        let dark = scheme == .dark
        let p: CGFloat = (day.total > 0 && !day.needsPlan) ? CGFloat(day.done) / CGFloat(day.total) : 0
        let ink = dark ? Look.dInk : Look.lInk
        GeometryReader { geo in
            ZStack(alignment: .topLeading) {
                Sky(dark: dark)
                Canvas { ctx, size in
                    let r = min(size.width, size.height) * 0.15
                    let y = size.height * (0.92 - (0.92 - 0.36) * p)
                    let cx = size.width / 2
                    ctx.fill(Path(ellipseIn: CGRect(x: cx - r * 2.6, y: y - r * 2.6, width: r * 5.2, height: r * 5.2)),
                             with: .color((dark ? Look.dMoon : Look.lSun).opacity(0.3 + 0.3 * Double(p))))
                    ctx.fill(Path(ellipseIn: CGRect(x: cx - r, y: y - r, width: r * 2, height: r * 2)),
                             with: .color(dark ? Look.dMoon : Look.lSun))
                }
                Ridges(dark: dark, top: 0.62, count: 2, amp: 0.12)
                VStack(alignment: .leading, spacing: 2) {
                    Text(headline).font(.system(size: 22, weight: .bold)).foregroundColor(ink).lineLimit(1)
                    Text(subline).font(.system(size: 12)).foregroundColor(ink.opacity(0.85)).lineLimit(1)
                }
                .padding(12)
            }
        }
        .containerBackground(for: .widget) { Sky(dark: dark) }
    }

    private var headline: String {
        if day.needsPlan { return "Open" }
        if day.total == 0 { return "No tasks" }
        if day.done == day.total { return "All done" }
        return "\(day.done) of \(day.total)"
    }

    private var subline: String {
        if day.needsPlan { return "Trailrise to plan" }
        if day.total == 0 { return "yet today" }
        if day.done == day.total { return day.total == 1 ? "1 task" : "\(day.total) tasks" }
        return "done today"
    }
}

// MARK: - Today (wide)

struct TodayView: View {
    let day: WidgetDay
    @Environment(\.colorScheme) var scheme

    var body: some View {
        let dark = scheme == .dark
        let ink = dark ? Look.dInk : Look.lInk
        let button = dark ? Look.dButton : Look.lButton
        let page = dark ? Look.dPage : Look.lPage
        VStack(alignment: .leading, spacing: 0) {
            ZStack(alignment: .bottomLeading) {
                Sky(dark: dark)
                Ridges(dark: dark, top: 0.55, count: 1, amp: 0.14)
                VStack(alignment: .leading, spacing: 1) {
                    Text(dateLabel).font(.system(size: 11)).foregroundColor(ink.opacity(0.85))
                    Text(headline).font(.system(size: 17, weight: .bold)).foregroundColor(ink).lineLimit(1)
                }
                .padding(.horizontal, 12)
                .padding(.bottom, 8)
            }
            .frame(height: 58)
            VStack(alignment: .leading, spacing: 4) {
                if day.needsPlan {
                    Text("Your plan for today is in the app.").font(.system(size: 12)).foregroundColor(ink.opacity(0.6))
                } else if day.total == 0 {
                    Text("Open Trailrise and add a few things for today.").font(.system(size: 12)).foregroundColor(ink.opacity(0.6))
                } else {
                    ForEach(Array(day.tasks.prefix(5).enumerated()), id: \.offset) { _, t in
                        HStack(spacing: 7) {
                            ZStack {
                                Circle().stroke(button, lineWidth: 1.6).frame(width: 11, height: 11)
                                if t.done { Circle().fill(button).frame(width: 11, height: 11) }
                            }
                            Text(t.text)
                                .font(.system(size: 13))
                                .strikethrough(t.done)
                                .foregroundColor(t.done ? ink.opacity(0.6) : ink)
                                .lineLimit(1)
                        }
                    }
                    if day.total > min(day.tasks.count, 5) {
                        Text("+\(day.total - min(day.tasks.count, 5)) more in the app")
                            .font(.system(size: 12)).foregroundColor(ink.opacity(0.6))
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 12)
            .padding(.top, 8)
        }
        .containerBackground(for: .widget) { page }
    }

    private var dateLabel: String {
        let f = DateFormatter()
        f.locale = Locale.current
        f.dateFormat = "EEE d MMM"
        return f.string(from: Date())
    }

    private var headline: String {
        if day.needsPlan { return "Open Trailrise to plan today" }
        if day.total == 0 { return "No tasks yet" }
        return "\(day.done) of \(day.total) done"
    }
}

// MARK: - Trail (wide)

struct TrailView: View {
    let day: WidgetDay
    let goal: WidgetDay.Goal?
    let mapReached: Int
    let mapTotal: Int
    @Environment(\.colorScheme) var scheme

    var body: some View {
        let dark = scheme == .dark
        let ink = dark ? Look.dInk : Look.lInk
        let road = dark ? Look.dRoad : Look.lRoad
        let edge = dark ? Look.dRoadEdge : Look.lRoadEdge
        let accent = dark ? Look.dAccent : Look.lAccent
        let page = dark ? Look.dPage : Look.lPage
        GeometryReader { geo in
            ZStack(alignment: .topLeading) {
                Sky(dark: dark)
                Ridges(dark: dark, top: 0.5, count: 3, amp: 0.10)
                Canvas { ctx, size in
                    guard mapTotal > 0 else { return }
                    let nodes = min(mapTotal, 9)
                    let reachedNodes = mapTotal <= nodes ? mapReached : Int((Double(mapReached) * Double(nodes) / Double(mapTotal)).rounded())
                    let left: CGFloat = 20, right = size.width - 20
                    var xs: [CGFloat] = [], ys: [CGFloat] = []
                    for i in 0..<nodes {
                        let t = nodes == 1 ? 0.5 : CGFloat(i) / CGFloat(nodes - 1)
                        xs.append(left + (right - left) * t)
                        let wave = (sin(CGFloat(i) * 1.9 + 0.6) + 1) / 2
                        ys.append(size.height * (0.90 - 0.34 * wave))
                    }
                    var path = Path()
                    path.move(to: CGPoint(x: xs[0] - 10, y: ys[0] + 4))
                    path.addLine(to: CGPoint(x: xs[0], y: ys[0]))
                    for i in 1..<nodes {
                        let mid = CGPoint(x: (xs[i - 1] + xs[i]) / 2, y: (ys[i - 1] + ys[i]) / 2)
                        path.addQuadCurve(to: mid, control: CGPoint(x: xs[i - 1], y: ys[i - 1]))
                    }
                    path.addLine(to: CGPoint(x: xs[nodes - 1], y: ys[nodes - 1]))
                    ctx.stroke(path, with: .color(edge), style: StrokeStyle(lineWidth: 9, lineCap: .round))
                    ctx.stroke(path, with: .color(road), style: StrokeStyle(lineWidth: 5, lineCap: .round))
                    for i in 0..<nodes {
                        let r: CGFloat = 6.5
                        let rect = CGRect(x: xs[i] - r, y: ys[i] - r, width: r * 2, height: r * 2)
                        if i < reachedNodes {
                            ctx.fill(Path(ellipseIn: rect), with: .color(Look.gold))
                            ctx.stroke(Path(ellipseIn: rect), with: .color(edge), lineWidth: 1.5)
                        } else {
                            ctx.fill(Path(ellipseIn: rect), with: .color(page))
                            ctx.stroke(Path(ellipseIn: rect), with: .color(ink), lineWidth: 1.5)
                        }
                        if i == reachedNodes && reachedNodes < nodes {
                            let big = rect.insetBy(dx: -4, dy: -4)
                            ctx.stroke(Path(ellipseIn: big), with: .color(accent), lineWidth: 2)
                        }
                    }
                }
                VStack(alignment: .leading, spacing: 3) {
                    if let g = goal {
                        Text(g.title.isEmpty ? "Your goal" : g.title)
                            .font(.system(size: 15, weight: .bold)).foregroundColor(ink).lineLimit(1)
                        Text(g.of > 0 ? "\(g.n) of \(g.of)\(g.unit.isEmpty ? "" : " " + g.unit)" : "\(g.pct)% there")
                            .font(.system(size: 12)).foregroundColor(ink.opacity(0.8)).lineLimit(1)
                    } else {
                        Text("Set a goal in Trailrise").font(.system(size: 15, weight: .bold)).foregroundColor(ink)
                        Text("Your road starts there").font(.system(size: 12)).foregroundColor(ink.opacity(0.8))
                    }
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                if let g = goal {
                    ZStack {
                        Circle().stroke(ink.opacity(0.25), lineWidth: 4.5)
                        Circle().trim(from: 0, to: CGFloat(g.pct) / 100)
                            .stroke(accent, style: StrokeStyle(lineWidth: 4.5, lineCap: .round))
                            .rotationEffect(.degrees(-90))
                        Text("\(g.pct)%").font(.system(size: 11, weight: .bold)).foregroundColor(ink)
                    }
                    .frame(width: 50, height: 50)
                    .position(x: geo.size.width - 12 - 25, y: 12 + 25)
                }
            }
        }
        .containerBackground(for: .widget) { page }
    }
}

// MARK: - Widgets

struct SunriseWidget: Widget {
    let kind = "TrailriseSunrise"
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: TrailProvider()) { entry in
            SunriseView(day: entry.day)
        }
        .configurationDisplayName("Trailrise Sunrise")
        .description("A small sunrise over the ridges. The sun climbs as you finish today's tasks.")
        .supportedFamilies([.systemSmall])
    }
}

struct TodayWidget: Widget {
    let kind = "TrailriseToday"
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: TrailProvider()) { entry in
            TodayView(day: entry.day)
        }
        .configurationDisplayName("Trailrise Today")
        .description("Today's date, your progress, and up to five tasks with done circles.")
        .supportedFamilies([.systemMedium, .systemLarge])
    }
}

struct TrailWidget: Widget {
    let kind = "TrailriseTrail"
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: TrailProvider()) { entry in
            TrailView(day: entry.day, goal: entry.day.goal, mapReached: entry.day.mapReached, mapTotal: entry.day.mapTotal)
        }
        .configurationDisplayName("Trailrise Trail")
        .description("A winding road with gold milestones, your current goal and how far you are.")
        .supportedFamilies([.systemMedium])
    }
}

@main
struct TrailriseWidgetBundle: WidgetBundle {
    var body: some Widget {
        TodayWidget()
        SunriseWidget()
        TrailWidget()
    }
}

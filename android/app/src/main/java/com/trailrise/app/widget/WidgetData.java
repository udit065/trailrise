package com.trailrise.app.widget;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * The newest data the web app sent (see docs/architecture.md, "widget data shape").
 * Stored as the raw JSON string in private preferences; parsed here when a widget draws.
 */
public final class WidgetData {

    static final String PREFS = "trailrise_widget";
    static final String KEY_JSON = "json";
    static final int MAX_TASKS = 6;

    public static final class Task {
        public final String text;
        public final boolean done;

        Task(String text, boolean done) {
            this.text = text;
            this.done = done;
        }
    }

    public static final class Goal {
        public final String title;
        public final int n;
        public final int of;
        public final String unit;
        public final int pct;

        Goal(String title, int n, int of, String unit, int pct) {
            this.title = title;
            this.n = n;
            this.of = of;
            this.unit = unit;
            this.pct = pct;
        }
    }

    /** What a widget shows for today, after the next-day rollover rule. */
    public static final class Day {
        /** True when the widget should say "Open Trailrise to plan today". */
        public final boolean needsPlan;
        public final List<Task> tasks;
        public final int done;
        public final int total;

        Day(boolean needsPlan, List<Task> tasks, int done, int total) {
            this.needsPlan = needsPlan;
            this.tasks = tasks;
            this.done = done;
            this.total = total;
        }
    }

    final String date;
    final int done;
    final int total;
    final List<Task> tasks;
    final Goal goal;
    final boolean hasMap;
    final int reached;
    final int mapTotal;
    final List<Task> tomorrow;

    private WidgetData(String date, int done, int total, List<Task> tasks, Goal goal,
                       boolean hasMap, int reached, int mapTotal, List<Task> tomorrow) {
        this.date = date;
        this.done = done;
        this.total = total;
        this.tasks = tasks;
        this.goal = goal;
        this.hasMap = hasMap;
        this.reached = reached;
        this.mapTotal = mapTotal;
        this.tomorrow = tomorrow;
    }

    /** Nothing has been sent yet: the app was never opened on this phone. */
    static WidgetData empty() {
        return new WidgetData(null, 0, 0, Collections.<Task>emptyList(), null, false, 0, 0,
                Collections.<Task>emptyList());
    }

    static WidgetData load(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String json = prefs.getString(KEY_JSON, null);
        if (json == null) return empty();
        try {
            return parse(json);
        } catch (JSONException e) {
            return empty();
        }
    }

    public static void save(Context context, String json) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit().putString(KEY_JSON, json).apply();
    }

    static WidgetData parse(String json) throws JSONException {
        JSONObject o = new JSONObject(json);
        String date = o.optString("date", null);
        List<Task> tasks = readTasks(o.optJSONArray("tasks"));
        List<Task> tomorrow = readTasks(o.optJSONArray("tomorrow"));

        Goal goal = null;
        JSONObject g = o.optJSONObject("goal");
        if (g != null) {
            String title = clean(g.optString("t", ""));
            int of = Math.max(0, g.optInt("of", 0));
            int n = Math.max(0, g.optInt("n", 0));
            int pct = g.has("pct") ? clampPct(g.optInt("pct", 0)) : pctOf(n, of);
            goal = new Goal(title, n, of, clean(g.optString("unit", "")), pct);
        }

        boolean hasMap = false;
        int reached = 0;
        int mapTotal = 0;
        JSONObject m = o.optJSONObject("map");
        if (m != null) {
            hasMap = true;
            mapTotal = Math.max(0, m.optInt("total", 0));
            reached = Math.max(0, Math.min(mapTotal, m.optInt("reached", 0)));
        }

        int total = Math.max(0, o.optInt("total", tasks.size()));
        int done = Math.max(0, Math.min(total, o.optInt("done", 0)));
        return new WidgetData(date, done, total, tasks, goal, hasMap, reached, mapTotal, tomorrow);
    }

    private static List<Task> readTasks(JSONArray arr) {
        if (arr == null) return Collections.emptyList();
        List<Task> out = new ArrayList<>();
        for (int i = 0; i < arr.length() && out.size() < MAX_TASKS; i++) {
            JSONObject t = arr.optJSONObject(i);
            if (t == null) continue;
            String text = clean(t.optString("t", ""));
            if (text.isEmpty()) continue;
            out.add(new Task(text, t.optBoolean("done", false)));
        }
        return out;
    }

    /** Single line, trimmed. Long text is ellipsized by the renderer, not here. */
    static String clean(String s) {
        if (s == null) return "";
        return s.replaceAll("[\\r\\n\\t]+", " ").trim();
    }

    static int clampPct(int p) {
        return Math.max(0, Math.min(100, p));
    }

    static int pctOf(int n, int of) {
        if (of <= 0) return 0;
        return clampPct(Math.round(n * 100f / of));
    }

    /**
     * Today's view. Same date: the saved list. Yesterday's date (the phone just passed
     * midnight): the saved "tomorrow" list becomes today. Anything older: ask to open the app.
     */
    Day today(Date now) {
        if (date == null) return new Day(true, Collections.<Task>emptyList(), 0, 0);
        String todayKey = key(now, 0);
        if (date.equals(todayKey)) {
            return new Day(false, tasks, done, total);
        }
        if (date.equals(key(now, -1))) {
            int d = 0;
            for (Task t : tomorrow) if (t.done) d++;
            return new Day(false, tomorrow, d, tomorrow.size());
        }
        return new Day(true, Collections.<Task>emptyList(), 0, 0);
    }

    static String key(Date now, int dayOffset) {
        Calendar c = Calendar.getInstance();
        c.setTime(now);
        c.add(Calendar.DAY_OF_YEAR, dayOffset);
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(c.getTime());
    }
}

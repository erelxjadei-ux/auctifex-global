package com.auctifex.global;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

/** Keeps the user's post reminders on the phone and sets an alarm for each. */
final class Reminders {
    private static final String PREFS = "reminders";
    private static final String KEY = "list";

    private Reminders() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static JSONArray stored(Context c) {
        try {
            return new JSONArray(prefs(c).getString(KEY, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    private static String cut(String text, int max) {
        return text.length() > max ? text.substring(0, max) : text;
    }

    private static PendingIntent intentFor(Context c, String id, JSONObject r) {
        Intent intent = new Intent(c, ReminderReceiver.class);
        if (r != null) {
            intent.putExtra("id", id);
            intent.putExtra("title", r.optString("title"));
            intent.putExtra("text", r.optString("text"));
        }
        return PendingIntent.getBroadcast(c, id.hashCode(), intent,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static void cancelStored(Context c) {
        AlarmManager alarms = c.getSystemService(AlarmManager.class);
        JSONArray list = stored(c);
        for (int i = 0; i < list.length(); i++) {
            String id = list.optJSONObject(i) == null ? "" : list.optJSONObject(i).optString("id");
            if (!id.isEmpty()) alarms.cancel(intentFor(c, id, null));
        }
    }

    /** Replaces everything with the list the app sends. */
    static synchronized void replaceAll(Context c, String json) throws Exception {
        JSONArray incoming = new JSONArray(json);
        cancelStored(c);
        long now = System.currentTimeMillis();
        JSONArray keep = new JSONArray();
        for (int i = 0; i < incoming.length() && keep.length() < 100; i++) {
            JSONObject r = incoming.getJSONObject(i);
            String id = r.getString("id");
            long when = r.getLong("when");
            if (id.isEmpty() || id.length() > 64 || when <= now) continue;
            JSONObject clean = new JSONObject();
            clean.put("id", id);
            clean.put("title", cut(r.optString("title"), 200));
            clean.put("text", cut(r.optString("text"), 200));
            clean.put("when", when);
            keep.put(clean);
        }
        prefs(c).edit().putString(KEY, keep.toString()).apply();
        scheduleAll(c);
    }

    /** Sets the alarms again, for example after the phone restarts. */
    static synchronized void scheduleAll(Context c) {
        AlarmManager alarms = c.getSystemService(AlarmManager.class);
        long now = System.currentTimeMillis();
        JSONArray list = stored(c);
        for (int i = 0; i < list.length(); i++) {
            JSONObject r = list.optJSONObject(i);
            if (r == null || r.optLong("when") <= now) continue;
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, r.optLong("when"),
                    intentFor(c, r.optString("id"), r));
        }
    }

    static synchronized void forget(Context c, String id) {
        JSONArray list = stored(c);
        JSONArray rest = new JSONArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject r = list.optJSONObject(i);
            if (r != null && !id.equals(r.optString("id"))) rest.put(r);
        }
        prefs(c).edit().putString(KEY, rest.toString()).apply();
    }
}

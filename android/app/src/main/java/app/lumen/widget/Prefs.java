package app.lumen.widget;

import android.content.Context;
import android.content.SharedPreferences;

/** Where Lumen is, the personal API key, and the last status shown on the widget (app-private storage). */
final class Prefs {
    static final String DEFAULT_APP = "http://10.0.2.2:5230";
    static final String DEFAULT_API = "http://10.0.2.2:8760";

    private final SharedPreferences p;

    Prefs(Context context) {
        p = context.getSharedPreferences("lumen", Context.MODE_PRIVATE);
    }

    String appUrl() { return p.getString("appUrl", DEFAULT_APP); }
    String apiUrl() { return p.getString("apiUrl", DEFAULT_API); }
    String apiKey() { return p.getString("apiKey", ""); }
    boolean configured() { return apiKey().startsWith("lmn_"); }
    String lastStatus() { return p.getString("lastStatus", ""); }

    void save(String appUrl, String apiUrl, String apiKey) {
        p.edit().putString("appUrl", trimSlash(appUrl)).putString("apiUrl", trimSlash(apiUrl)).putString("apiKey", apiKey).apply();
    }

    void lastStatus(String text) { p.edit().putString("lastStatus", text).apply(); }

    static String trimSlash(String url) {
        String u = url.trim();
        while (u.endsWith("/")) u = u.substring(0, u.length() - 1);
        return u;
    }

    static boolean looksLikeKey(String key) {
        return key.matches("^lmn_[0-9a-f]{8}_[\\w-]{32}$");
    }

    static boolean looksLikeUrl(String url) {
        return url.matches("^https?://[^\\s/]+(/.*)?$");
    }
}

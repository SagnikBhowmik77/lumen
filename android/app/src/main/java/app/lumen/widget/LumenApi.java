package app.lumen.widget;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

/** GET /api/v1/me with the personal API key: the person's name and today's messages left. */
final class LumenApi {
    /** remaining is null when there is no daily limit. error is null on success. */
    static final class Me {
        String name;
        Integer remaining;
        String error; // "refused" | "offline" | "bad_reply"
    }

    private LumenApi() {}

    /** Runs on a background thread (network). */
    static Me me(String apiUrl, String apiKey) {
        Me me = new Me();
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(apiUrl + "/api/v1/me").openConnection();
            c.setConnectTimeout(10_000);
            c.setReadTimeout(15_000);
            c.setRequestProperty("Authorization", "Bearer " + apiKey);
            c.setRequestProperty("Accept", "application/json");
            int code = c.getResponseCode();
            if (code == 401 || code == 403) { me.error = "refused"; return me; }
            if (code != 200) { me.error = "bad_reply"; return me; }
            JSONObject body = new JSONObject(read(c.getInputStream()));
            me.name = body.optString("name", "");
            JSONObject usage = body.optJSONObject("usage");
            me.remaining = usage == null || usage.isNull("remaining") ? null : usage.getInt("remaining");
            return me;
        } catch (IOException e) {
            me.error = "offline";
            return me;
        } catch (JSONException e) {
            me.error = "bad_reply";
            return me;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    static String read(InputStream in) throws IOException {
        try (InputStream s = in; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = s.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }
}

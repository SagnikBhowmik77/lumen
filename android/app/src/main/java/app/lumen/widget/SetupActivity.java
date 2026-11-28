package app.lumen.widget;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;

/** Set-up: paste the personal API key (Lumen, Settings, Developers) and the two addresses. */
public class SetupActivity extends Activity {
    private EditText apiKey;
    private EditText apiUrl;
    private EditText appUrl;
    private TextView status;
    private Button save;
    private int widgetId = AppWidgetManager.INVALID_APPWIDGET_ID;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.activity_setup);
        widgetId = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        // Opened from "add widget": leaving without saving must not add a broken widget.
        if (widgetId != AppWidgetManager.INVALID_APPWIDGET_ID) setResult(RESULT_CANCELED, result());

        Prefs prefs = new Prefs(this);
        apiKey = findViewById(R.id.api_key);
        apiUrl = findViewById(R.id.api_url);
        appUrl = findViewById(R.id.app_url);
        status = findViewById(R.id.status);
        save = findViewById(R.id.save);
        apiKey.setText(prefs.apiKey());
        apiUrl.setText(prefs.apiUrl());
        appUrl.setText(prefs.appUrl());

        save.setOnClickListener(v -> connect());
        findViewById(R.id.get_key).setOnClickListener(v -> openUrl(Prefs.trimSlash(appUrl.getText().toString()) + "/?settings=developers"));
        findViewById(R.id.open).setOnClickListener(v -> openUrl(Prefs.trimSlash(appUrl.getText().toString()) + "/"));
    }

    private Intent result() {
        return new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
    }

    private void show(String text, int colorRes) {
        status.setVisibility(View.VISIBLE);
        status.setText(text);
        status.setTextColor(getColor(colorRes));
    }

    private void openUrl(String url) {
        if (Prefs.looksLikeUrl(url)) startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        else show(getString(R.string.setup_bad_url), R.color.danger);
    }

    private void connect() {
        String key = apiKey.getText().toString().trim();
        String api = Prefs.trimSlash(apiUrl.getText().toString());
        String app = Prefs.trimSlash(appUrl.getText().toString());
        if (!Prefs.looksLikeKey(key)) { show(getString(R.string.setup_bad_key), R.color.danger); return; }
        if (!Prefs.looksLikeUrl(api) || !Prefs.looksLikeUrl(app)) { show(getString(R.string.setup_bad_url), R.color.danger); return; }
        save.setEnabled(false);
        show(getString(R.string.setup_checking), R.color.ink_2);
        new Thread(() -> {
            LumenApi.Me me = LumenApi.me(api, key);
            runOnUiThread(() -> {
                save.setEnabled(true);
                if (me.error != null) {
                    show(getString(me.error.equals("refused") ? R.string.setup_refused : R.string.setup_offline), R.color.danger);
                    return;
                }
                Prefs prefs = new Prefs(this);
                prefs.save(app, api, key);
                prefs.lastStatus(LumenWidget.statusText(this, me));
                LumenWidget.refreshAll(this);
                if (widgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
                    LumenWidget.render(this, AppWidgetManager.getInstance(this), new int[] { widgetId }, prefs.lastStatus());
                    setResult(RESULT_OK, result());
                    finish();
                    return;
                }
                show("Connected as " + me.name + ". " + getString(R.string.setup_widget_hint), R.color.success);
            });
        }).start();
    }
}

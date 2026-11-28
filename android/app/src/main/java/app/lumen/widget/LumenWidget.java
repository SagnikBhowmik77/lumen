package app.lumen.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

/**
 * The home-screen widget. "New chat" opens Lumen; tapping the rest refreshes today's messages left
 * (or opens set-up when no key is saved). Android refreshes it every 30 minutes too.
 */
public class LumenWidget extends AppWidgetProvider {
    static final String ACTION_REFRESH = "app.lumen.widget.REFRESH";

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        render(context, manager, ids, null);
        refresh(context);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (ACTION_REFRESH.equals(intent.getAction())) refresh(context);
    }

    /** Fetches the usage off the main thread, then redraws every Lumen widget. */
    void refresh(Context context) {
        Prefs prefs = new Prefs(context);
        if (!prefs.configured()) return;
        PendingResult pending = goAsync();
        new Thread(() -> {
            try {
                LumenApi.Me me = LumenApi.me(prefs.apiUrl(), prefs.apiKey());
                String status = statusText(context, me);
                prefs.lastStatus(status);
                AppWidgetManager manager = AppWidgetManager.getInstance(context);
                render(context, manager, manager.getAppWidgetIds(new ComponentName(context, LumenWidget.class)), status);
            } finally {
                pending.finish();
            }
        }).start();
    }

    static String statusText(Context context, LumenApi.Me me) {
        if (me.error != null) return context.getString(me.error.equals("refused") ? R.string.widget_set_up : R.string.widget_offline);
        if (me.remaining == null) return context.getString(R.string.widget_no_limit);
        return me.remaining + (me.remaining == 1 ? " message left today" : " messages left today");
    }

    static void render(Context context, AppWidgetManager manager, int[] ids, String status) {
        Prefs prefs = new Prefs(context);
        String text = status != null ? status : !prefs.configured() ? context.getString(R.string.widget_set_up)
            : prefs.lastStatus().isEmpty() ? "…" : prefs.lastStatus();
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(prefs.appUrl() + "/"));
        PendingIntent newChat = PendingIntent.getActivity(context, 1, open, flags);
        PendingIntent body = prefs.configured()
            ? PendingIntent.getBroadcast(context, 2, new Intent(context, LumenWidget.class).setAction(ACTION_REFRESH), flags)
            : PendingIntent.getActivity(context, 3, new Intent(context, SetupActivity.class), flags);

        for (int id : ids) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget);
            views.setTextViewText(R.id.widget_status, text);
            views.setOnClickPendingIntent(R.id.widget_new_chat, newChat);
            views.setOnClickPendingIntent(R.id.widget_root, body);
            manager.updateAppWidget(id, views);
        }
    }

    /** Called after set-up so widgets already on the home screen pick up the new key. */
    static void refreshAll(Context context) {
        context.sendBroadcast(new Intent(context, LumenWidget.class).setAction(ACTION_REFRESH));
    }
}

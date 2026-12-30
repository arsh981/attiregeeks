package com.attiregeeks.loyaltygeeks.clover;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.view.Gravity;
import android.view.LayoutInflater;
import android.view.View;
import android.widget.TextView;
import android.widget.Toast;

import com.clover.sdk.v1.Intents;
import com.clover.sdk.v3.scanner.BarcodeResult;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Runs in the background while staff sell in Register. It hears every scan from the Clover
 * scanner and which order Register has open. When the scan is a LoyaltyGeeks card it attaches
 * that member to the open order, so they earn points when the order is paid.
 */
public class ScanService extends Service {
    private static final String CHANNEL = "loyaltygeeks";
    static volatile String activeOrderId;
    static volatile String lastStatus = "Waiting for a card scan";

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private String lastCode;
    private long lastCodeAt;

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            String action = intent.getAction();
            if (BarcodeResult.INTENT_ACTION.equals(action)) {
                onScan(new BarcodeResult(intent).getBarcode());
            } else if (Intents.ACTION_ACTIVE_REGISTER_ORDER.equals(action) || Intents.ACTION_V1_ACTIVE_PAY_ORDER.equals(action)) {
                activeOrderId = intent.getStringExtra(Intents.EXTRA_ORDER_ID);
            }
        }
    };

    static void start(Context ctx) {
        Intent i = new Intent(ctx, ScanService.class);
        if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i);
        else ctx.startService(i);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        startForeground(1, notification());
        IntentFilter f = new IntentFilter();
        f.addAction(BarcodeResult.INTENT_ACTION);
        f.addAction(Intents.ACTION_ACTIVE_REGISTER_ORDER);
        f.addAction(Intents.ACTION_V1_ACTIVE_PAY_ORDER);
        registerReceiver(receiver, f);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        unregisterReceiver(receiver);
        work.shutdownNow();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void onScan(String raw) {
        if (!CardScan.looksLikeCard(raw)) return; // a product barcode: leave it to Register
        String code = raw.trim();
        long now = System.currentTimeMillis();
        if (code.equals(lastCode) && now - lastCodeAt < 3000) return; // double scan
        lastCode = code;
        lastCodeAt = now;
        final String orderId = activeOrderId;
        work.execute(() -> {
            ScanApi.Result r = ScanApi.send(getApplicationContext(), code, orderId);
            if (r.quiet) return;
            String title;
            String detail;
            if (!r.ok) {
                title = "Card not added";
                detail = r.message;
            } else {
                title = r.name == null || r.name.isEmpty() ? "LoyaltyGeeks member" : r.name;
                detail = r.points + " points" + (r.attached ? " · added to this sale" : " · start a sale, then scan again to earn points");
            }
            lastStatus = title + ": " + detail;
            main.post(() -> show(title, detail, r.ok));
        });
    }

    private void show(String title, String detail, boolean ok) {
        View v = LayoutInflater.from(this).inflate(R.layout.toast_member, null);
        v.setBackgroundResource(ok ? R.drawable.toast_ok : R.drawable.toast_error);
        ((TextView) v.findViewById(R.id.title)).setText(title);
        ((TextView) v.findViewById(R.id.detail)).setText(detail);
        Toast t = new Toast(getApplicationContext());
        t.setView(v);
        t.setDuration(Toast.LENGTH_LONG);
        t.setGravity(Gravity.TOP | Gravity.CENTER_HORIZONTAL, 0, 80);
        t.show();
    }

    private Notification notification() {
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "LoyaltyGeeks card scans", NotificationManager.IMPORTANCE_MIN));
            b = new Notification.Builder(this, CHANNEL);
        } else {
            b = new Notification.Builder(this).setPriority(Notification.PRIORITY_MIN);
        }
        return b.setSmallIcon(R.drawable.ic_notification)
                .setContentTitle("LoyaltyGeeks")
                .setContentText("Scan a member card during a sale to add points")
                .setOngoing(true)
                .build();
    }
}

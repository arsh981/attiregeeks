package com.attiregeeks.loyaltygeeks.clover;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.KeyEvent;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.TextView;

import com.clover.sdk.v1.Intents;
import com.clover.sdk.v3.scanner.BarcodeResult;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Opened from the LoyaltyGeeks button in Register's pay screen. A USB handheld scanner types
 * the card into this screen like a keyboard (ending with Enter); Clover's built-in scanners
 * send a broadcast. Either way the member is added to this order. Staff can also type the
 * member number printed under the code.
 */
public class ScanCardActivity extends Activity {
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private final StringBuilder typed = new StringBuilder();
    private String orderId;
    private EditText input;
    private TextView status;
    private boolean busy;

    private final BroadcastReceiver scans = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            submit(new BarcodeResult(intent).getBarcode());
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_scan);
        orderId = getIntent().getStringExtra(Intents.EXTRA_ORDER_ID);
        if (orderId == null) orderId = ScanService.activeOrderId;
        input = findViewById(R.id.member);
        status = findViewById(R.id.status);
        input.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_DONE || (event != null && isEndKey(event.getKeyCode()))) {
                submit(input.getText().toString());
                return true;
            }
            return false;
        });
        // A scanner set up without an Enter suffix: send once the burst of keys stops.
        input.addTextChangedListener(new android.text.TextWatcher() {
            @Override public void beforeTextChanged(CharSequence c, int a, int b, int d) {}
            @Override public void onTextChanged(CharSequence c, int a, int b, int d) {}
            @Override public void afterTextChanged(android.text.Editable text) {
                idle.removeCallbacksAndMessages(null);
                if (text.length() >= 8) idle.postDelayed(() -> submit(input.getText().toString()), 600);
            }
        });
        findViewById(R.id.add).setOnClickListener(v -> submit(input.getText().toString()));
        findViewById(R.id.cancel).setOnClickListener(v -> finish());
        input.requestFocus();
    }

    @Override
    protected void onResume() {
        super.onResume();
        registerReceiver(scans, new IntentFilter(BarcodeResult.INTENT_ACTION));
    }

    @Override
    protected void onPause() {
        unregisterReceiver(scans);
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        idle.removeCallbacksAndMessages(null);
        work.shutdownNow();
        super.onDestroy();
    }

    private final android.os.Handler idle = new android.os.Handler(android.os.Looper.getMainLooper());

    /** Scanners end a scan with Enter by default; some are set to keypad Enter or Tab. */
    private static boolean isEndKey(int code) {
        return code == KeyEvent.KEYCODE_ENTER || code == KeyEvent.KEYCODE_NUMPAD_ENTER || code == KeyEvent.KEYCODE_TAB;
    }

    /** Keyboard-style scanners: collect characters until Enter, even if the text box lost focus. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        if (input.hasFocus()) return super.dispatchKeyEvent(e);
        if (e.getAction() == KeyEvent.ACTION_DOWN) {
            if (isEndKey(e.getKeyCode())) {
                submit(typed.toString());
                typed.setLength(0);
                return true;
            }
            int ch = e.getUnicodeChar();
            if (ch > 0) {
                typed.append((char) ch);
                return true;
            }
        }
        return super.dispatchKeyEvent(e);
    }

    private void submit(String raw) {
        idle.removeCallbacksAndMessages(null);
        if (busy || raw == null || raw.trim().isEmpty()) return;
        String code = raw.trim();
        if (!CardScan.looksLikeCard(code)) {
            show("That isn't a LoyaltyGeeks card. Scan the code on the customer's card.", false);
            input.setText("");
            return;
        }
        busy = true;
        show("Checking card…", true);
        work.execute(() -> {
            ScanApi.Result r = ScanApi.send(getApplicationContext(), code, orderId);
            main.post(() -> {
                busy = false;
                input.setText("");
                if (!r.ok) {
                    show(r.quiet ? "Card not found for this business." : r.message, false);
                    return;
                }
                String name = r.name == null || r.name.isEmpty() ? "Member" : r.name;
                show(name + " · " + r.points + " points" + (r.attached ? "\nAdded to this order. Points arrive after payment." : ""), true);
                ScanService.lastStatus = name + ": " + r.points + " points";
                if (r.attached) main.postDelayed(this::finish, 1800);
            });
        });
    }

    private void show(String text, boolean ok) {
        status.setVisibility(View.VISIBLE);
        status.setText(text);
        status.setTextColor(ok ? 0xFF6D28D9 : 0xFFB91C1C);
    }
}

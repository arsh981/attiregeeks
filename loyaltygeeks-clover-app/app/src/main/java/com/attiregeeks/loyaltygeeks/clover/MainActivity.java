package com.attiregeeks.loyaltygeeks.clover;

import android.app.Activity;
import android.os.Bundle;
import android.widget.TextView;

/** Opened from the Clover app list: starts scan listening and shows how to use it. */
public class MainActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        ScanService.start(this);
        findViewById(R.id.done).setOnClickListener(v -> finish());
    }

    @Override
    protected void onResume() {
        super.onResume();
        ((TextView) findViewById(R.id.status)).setText(ScanService.lastStatus);
    }
}

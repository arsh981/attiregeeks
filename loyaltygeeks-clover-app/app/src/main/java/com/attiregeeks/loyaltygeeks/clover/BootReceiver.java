package com.attiregeeks.loyaltygeeks.clover;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Starts listening for card scans when the device turns on or the app updates. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String a = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) {
            ScanService.start(context);
        }
    }
}

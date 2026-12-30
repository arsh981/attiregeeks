package com.attiregeeks.loyaltygeeks.clover;

import android.accounts.Account;
import android.content.Context;

import com.clover.sdk.util.CloverAccount;
import com.clover.sdk.util.CloverAuth;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

/** Sends a scanned card to LoyaltyGeeks, signed with this merchant's Clover token. */
final class ScanApi {
    static final class Result {
        final boolean ok;
        final boolean quiet; // not one of our cards: say nothing
        final boolean attached;
        final String name;
        final int points;
        final String message;

        Result(boolean ok, boolean quiet, boolean attached, String name, int points, String message) {
            this.ok = ok;
            this.quiet = quiet;
            this.attached = attached;
            this.name = name;
            this.points = points;
            this.message = message;
        }
    }

    private static CloverAuth.AuthResult auth;

    private ScanApi() {}

    private static synchronized CloverAuth.AuthResult auth(Context ctx, boolean fresh) throws Exception {
        if (auth == null || fresh) {
            Account account = CloverAccount.getAccount(ctx);
            if (account == null) throw new IllegalStateException("No Clover account on this device");
            CloverAuth.AuthResult r = CloverAuth.authenticate(ctx, account, fresh, 30L, TimeUnit.SECONDS);
            if (r == null || r.authToken == null || r.merchantId == null) {
                throw new IllegalStateException(r != null && r.errorMessage != null ? r.errorMessage : "Clover sign-in failed");
            }
            auth = r;
        }
        return auth;
    }

    /** Runs on a background thread. */
    static Result send(Context ctx, String code, String orderId) {
        try {
            Result r = post(ctx, code, orderId, false);
            // Token expired or revoked: get a fresh one and try once more.
            return r != null ? r : post(ctx, code, orderId, true);
        } catch (Exception e) {
            return new Result(false, false, false, null, 0, "LoyaltyGeeks: " + e.getMessage());
        }
    }

    private static Result post(Context ctx, String code, String orderId, boolean freshToken) throws Exception {
        CloverAuth.AuthResult a = auth(ctx, freshToken);
        JSONObject body = new JSONObject();
        body.put("merchantId", a.merchantId);
        body.put("code", code);
        if (orderId != null) body.put("orderId", orderId);

        HttpURLConnection c = (HttpURLConnection) new URL(BuildConfig.API_URL + "/api/clover/scan").openConnection();
        c.setConnectTimeout(8000);
        c.setReadTimeout(15000);
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "application/json");
        c.setRequestProperty("Authorization", "Bearer " + a.authToken);
        try (OutputStream out = c.getOutputStream()) {
            out.write(body.toString().getBytes(StandardCharsets.UTF_8));
        }
        int status = c.getResponseCode();
        InputStream in = status < 400 ? c.getInputStream() : c.getErrorStream();
        JSONObject res = new JSONObject(in == null ? "{}" : read(in));
        c.disconnect();

        if (status == 401 && !freshToken) return null;
        if (status == 200) {
            JSONObject cu = res.optJSONObject("customer");
            return new Result(true, false, res.optBoolean("attached"),
                    cu != null ? cu.optString("name", "") : "", cu != null ? cu.optInt("points") : 0, null);
        }
        String err = res.optString("error");
        boolean quiet = "not_a_card".equals(err);
        return new Result(false, quiet, false, null, 0, res.optString("message", "Couldn't check the card (" + status + ")"));
    }

    private static String read(InputStream in) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
        return b.toString("UTF-8");
    }
}

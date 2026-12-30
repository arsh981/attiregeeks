package com.attiregeeks.loyaltygeeks.clover;

import java.util.regex.Pattern;

/** Quick check on the device, so product barcodes never leave it. Mirrors parseCardScan on the server. */
final class CardScan {
    private static final Pattern MEMBER = Pattern.compile("^[0-9A-Fa-f]{8}$");
    private static final Pattern CARD_LINK =
            Pattern.compile("/(?:scanner/)?c/[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}(?:[/?#]|$)");

    private CardScan() {}

    static boolean looksLikeCard(String raw) {
        if (raw == null) return false;
        String s = raw.trim();
        return MEMBER.matcher(s).matches() || CARD_LINK.matcher(s).find();
    }
}

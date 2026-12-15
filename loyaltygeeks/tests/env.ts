process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://lg:lg@localhost:5432/loyaltygeeks_test";
// Never call real services from tests.
for (const k of ["ANTHROPIC_API_KEY", "RESEND_API_KEY", "TWILIO_ACCOUNT_SID", "STRIPE_SECRET_KEY", "APPLE_PASS_CERT", "GOOGLE_WALLET_SERVICE_ACCOUNT"]) delete process.env[k];

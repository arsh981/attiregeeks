process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://lg:lg@localhost:5432/loyaltygeeks_test";
delete process.env.ANTHROPIC_API_KEY; // never call the real API from tests

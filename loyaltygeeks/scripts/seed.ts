/**
 * Demo data: one café brand with two locations (one a franchise), a menu,
 * customers with history, and a few reviews.
 *   npm run db:seed
 * Log in as owner@demo.test / demo1234
 */
import "dotenv/config";
import { eq } from "drizzle-orm";
import { db, schema } from "../src/db";
import { hashPassword } from "../src/lib/auth-hash";

async function main() {
  const existing = await db.select().from(schema.organizations).where(eq(schema.organizations.slug, "sunny-side-cafe"));
  if (existing.length) {
    console.log("Demo data already exists. Log in as owner@demo.test / demo1234");
    process.exit(0);
  }
  const [org] = await db
    .insert(schema.organizations)
    .values({
      name: "Sunny Side Cafe",
      slug: "sunny-side-cafe",
      taxRateBps: 500,
      googleReviewUrl: "https://g.page/r/example/review",
      brandVoice: "Upbeat, neighbourly and short. We call regulars 'friend'.",
    })
    .returning();
  const [downtown, kits] = await db
    .insert(schema.locations)
    .values([
      { orgId: org.id, name: "Downtown", slug: "downtown", address: "123 Main St" },
      { orgId: org.id, name: "Kitsilano", slug: "kitsilano", address: "456 W 4th Ave", isFranchise: true },
    ])
    .returning();
  const pw = await hashPassword("demo1234");
  const [owner, franchisee] = await db
    .insert(schema.users)
    .values([
      { email: "owner@demo.test", name: "Olivia Owner", passwordHash: pw },
      { email: "kits@demo.test", name: "Frank Franchisee", passwordHash: pw },
    ])
    .returning();
  await db.insert(schema.memberships).values([
    { userId: owner.id, orgId: org.id, role: "owner" },
    { userId: franchisee.id, orgId: org.id, role: "manager", locationId: kits.id },
  ]);
  const [drinks, food] = await db
    .insert(schema.menuCategories)
    .values([
      { orgId: org.id, name: "Drinks", sortOrder: 0 },
      { orgId: org.id, name: "Food", sortOrder: 1 },
    ])
    .returning();
  await db.insert(schema.menuItems).values([
    { orgId: org.id, categoryId: drinks.id, name: "Latte", priceCents: 525, description: "Double shot, steamed milk" },
    { orgId: org.id, categoryId: drinks.id, name: "Cold brew", priceCents: 495 },
    { orgId: org.id, categoryId: drinks.id, name: "Matcha", priceCents: 575 },
    { orgId: org.id, categoryId: food.id, name: "Breakfast sandwich", priceCents: 895, description: "Egg, cheddar, bacon" },
    { orgId: org.id, categoryId: food.id, name: "Avocado toast", priceCents: 1095 },
    { orgId: org.id, categoryId: food.id, name: "Banana bread", priceCents: 395 },
  ]);
  const day = 86400_000;
  await db.insert(schema.customers).values([
    { orgId: org.id, name: "Priya Shah", phone: "+16045550101", email: "priya@example.com", birthday: "1990-12-10", marketingOptIn: true, pointsBalance: 1240, lifetimePoints: 3100, totalSpentCents: 31000, visitCount: 24, lastVisitAt: new Date(Date.now() - 2 * day), homeLocationId: downtown.id, tags: ["vip"] },
    { orgId: org.id, name: "Marcus Lee", phone: "+16045550102", marketingOptIn: true, pointsBalance: 380, lifetimePoints: 380, totalSpentCents: 3800, visitCount: 5, lastVisitAt: new Date(Date.now() - 45 * day), homeLocationId: kits.id },
    { orgId: org.id, name: "Sofia García", email: "sofia@example.com", marketingOptIn: false, pointsBalance: 90, lifetimePoints: 90, totalSpentCents: 900, visitCount: 1, lastVisitAt: new Date(Date.now() - 10 * day), homeLocationId: downtown.id },
  ]);
  await db.insert(schema.reviews).values([
    { orgId: org.id, locationId: downtown.id, source: "google", rating: 5, authorName: "Jamie R.", body: "Best latte in the city and the staff remembered my name!" },
    { orgId: org.id, locationId: kits.id, source: "google", rating: 2, authorName: "Alex P.", body: "Waited 20 minutes for a cold brew on Saturday. Coffee was good but the line was a mess." },
  ]);
  for (const type of ["win_back", "birthday", "review_request"] as const) {
    await db.insert(schema.automations).values({ orgId: org.id, type, enabled: false }).onConflictDoNothing();
  }
  console.log("Seeded. Log in as owner@demo.test / demo1234 (franchisee: kits@demo.test / demo1234)");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

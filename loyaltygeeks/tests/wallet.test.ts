import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createVerify, generateKeyPairSync, randomUUID } from "node:crypto";
import forge from "node-forge";
import { db } from "@/db";
import { createBusiness } from "@/server/onboarding";
import { applyPoints, upsertCustomer } from "@/server/customers";
import {
  appleAuthToken,
  buildApplePass,
  cardSummary,
  cardToken,
  checkAppleAuth,
  getCardData,
  googleSaveUrl,
  registerAppleDevice,
  unregisterAppleDevice,
  updatedApplePasses,
  verifyCardToken,
  walletStatus,
} from "@/server/wallet";

/** A throwaway CA + signer, standing in for Apple's WWDR and a Pass Type ID certificate. */
function testCertificates() {
  const mk = (subject: string, issuer: forge.pki.Certificate | null, issuerKey: forge.pki.rsa.PrivateKey | null) => {
    const keys = forge.pki.rsa.generateKeyPair(2048);
    const cert = forge.pki.createCertificate();
    cert.publicKey = keys.publicKey;
    cert.serialNumber = String(Math.floor(Math.random() * 1e9));
    cert.validity.notBefore = new Date(Date.now() - 86_400_000);
    cert.validity.notAfter = new Date(Date.now() + 86_400_000);
    const attrs = [{ name: "commonName", value: subject }];
    cert.setSubject(attrs);
    cert.setIssuer(issuer ? issuer.subject.attributes : attrs);
    cert.sign(issuerKey ?? keys.privateKey, forge.md.sha256.create());
    return { cert, key: keys.privateKey };
  };
  const ca = mk("Test WWDR", null, null);
  const signer = mk("Pass Type ID: pass.test.loyalty", ca.cert, ca.key);
  return {
    wwdr: forge.pki.certificateToPem(ca.cert),
    cert: forge.pki.certificateToPem(signer.cert),
    key: forge.pki.privateKeyToPem(signer.key),
  };
}

let orgId = "";
let customerId = "";

beforeAll(async () => {
  const r = await createBusiness({ businessName: "Wallet Cafe", locationName: "Main", ownerName: "Wes", email: `w-${randomUUID()}@test.dev`, password: "password123" });
  orgId = r.org.id;
  const c = await upsertCustomer(db, orgId, { name: "Pat", phone: `+1604555${String(Math.floor(Math.random() * 1e4)).padStart(4, "0")}` });
  customerId = c.id;
  await db.transaction((tx) => applyPoints(tx, { orgId, customerId, points: 1250, type: "bonus" }));
});

afterAll(() => {
  for (const k of ["APPLE_PASS_TYPE_ID", "APPLE_TEAM_ID", "APPLE_PASS_CERT", "APPLE_PASS_KEY", "APPLE_WWDR_CERT", "GOOGLE_WALLET_ISSUER_ID", "GOOGLE_WALLET_SERVICE_ACCOUNT"]) delete process.env[k];
});

describe("wallet cards", () => {
  it("signs card links so they can't be guessed", () => {
    expect(verifyCardToken(customerId, cardToken(customerId))).toBe(true);
    expect(verifyCardToken(customerId, "nope")).toBe(false);
    expect(verifyCardToken(randomUUID(), cardToken(customerId))).toBe(false);
    expect(checkAppleAuth(customerId, `ApplePass ${appleAuthToken(customerId)}`)).toBe(true);
    expect(checkAppleAuth(customerId, "ApplePass wrong")).toBe(false);
  });

  it("is off until the keys are set", () => {
    expect(walletStatus()).toEqual({ apple: false, google: false });
  });

  it("shows the balance and progress to the next reward", async () => {
    const s = cardSummary((await getCardData(customerId))!);
    expect(s.balance).toBe(1250);
    expect(s.name).toBe("Pat");
    expect(s.nextReward).toBe("Reward ready!");
  });

  it("builds a signed Apple Wallet pass", async () => {
    const certs = testCertificates();
    process.env.APP_URL = "https://hub.example.com/loyalty";
    process.env.APPLE_PASS_TYPE_ID = "pass.test.loyalty";
    process.env.APPLE_TEAM_ID = "ABCDE12345";
    process.env.APPLE_PASS_CERT = Buffer.from(certs.cert).toString("base64");
    process.env.APPLE_PASS_KEY = certs.key;
    process.env.APPLE_WWDR_CERT = Buffer.from(certs.wwdr).toString("base64");
    expect(walletStatus().apple).toBe(true);

    const pkpass = buildApplePass((await getCardData(customerId))!);
    const text = pkpass.toString("latin1");
    expect(pkpass.subarray(0, 2).toString()).toBe("PK"); // a zip
    for (const f of ["pass.json", "manifest.json", "signature", "icon.png", "logo@2x.png"]) expect(text).toContain(f);
    expect(text).toContain('"webServiceURL":"https://hub.example.com/loyalty/api/wallet/apple"');
    expect(text).toContain('"value":1250');
    // Keep later points changes from trying to reach Apple's push service.
    delete process.env.APPLE_PASS_CERT;
  });

  it("tells an iPhone which cards changed since it last checked", async () => {
    const device = `dev${randomUUID().replace(/-/g, "")}`;
    expect(await registerAppleDevice(device, customerId, "ab".repeat(32))).toBe(201);
    expect(await registerAppleDevice(device, customerId, "cd".repeat(32))).toBe(200);

    const first = await updatedApplePasses(device, null);
    expect(first?.serialNumbers).toEqual([customerId]);
    expect(await updatedApplePasses(device, first!.lastUpdated)).toBeNull();

    await new Promise((r) => setTimeout(r, 5));
    await db.transaction((tx) => applyPoints(tx, { orgId, customerId, points: -1000, type: "redeem" }));
    const second = await updatedApplePasses(device, first!.lastUpdated);
    expect(second?.serialNumbers).toEqual([customerId]);

    await unregisterAppleDevice(device, customerId);
    expect(await updatedApplePasses(device, null)).toBeNull();
  });

  it("makes a Google Wallet save link signed by the service account", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    process.env.GOOGLE_WALLET_ISSUER_ID = "3388000000012345678";
    process.env.GOOGLE_WALLET_SERVICE_ACCOUNT = JSON.stringify({
      client_email: "wallet@test.iam.gserviceaccount.com",
      private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
    });
    const url = googleSaveUrl((await getCardData(customerId))!);
    expect(url.startsWith("https://pay.google.com/gp/v/save/")).toBe(true);
    const [h, p, sig] = url.split("/").pop()!.split(".");
    expect(createVerify("RSA-SHA256").update(`${h}.${p}`).verify(publicKey, Buffer.from(sig, "base64url"))).toBe(true);
    const claims = JSON.parse(Buffer.from(p, "base64url").toString());
    expect(claims).toMatchObject({ aud: "google", typ: "savetowallet", iss: "wallet@test.iam.gserviceaccount.com", origins: ["https://hub.example.com"] });
    const obj = claims.payload.loyaltyObjects[0];
    expect(obj.id).toBe(`3388000000012345678.lg-${customerId}`);
    expect(obj.classId).toBe(`3388000000012345678.lg-${orgId}`);
    expect(obj.loyaltyPoints.balance.int).toBe(250);
    expect(claims.payload.loyaltyClasses[0].programLogo.sourceUri.uri).toBe("https://hub.example.com/loyalty/wallet/program-logo.png");
  });

});

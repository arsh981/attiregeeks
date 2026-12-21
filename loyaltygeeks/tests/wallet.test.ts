import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createVerify, generateKeyPairSync, randomUUID } from "node:crypto";
import forge from "node-forge";
import { db } from "@/db";
import { createBusiness } from "@/server/onboarding";
import { applyPoints, upsertCustomer } from "@/server/customers";
import { imageNamesFor, saveCardDesign } from "@/server/card-design";
import {
  applePassJson,
  appleAuthToken,
  buildApplePass,
  cardSummary,
  cardToken,
  checkAppleAuth,
  getCardData,
  findCustomerByMember,
  googleLoyaltyClass,
  googleLoyaltyObject,
  memberNumber,
  googleSaveUrl,
  refreshAppleCardsForOrg,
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

    const pkpass = await buildApplePass((await getCardData(customerId))!);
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

describe("card design", () => {
  // A valid 1x1 PNG stands in for each resized image.
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const all = (kind: "logo" | "banner") => Object.fromEntries(imageNamesFor(kind).map((n) => [n, `data:image/png;base64,${PNG}`]));
  const colors = { backgroundColor: "#112233", textColor: "#ffffff", labelColor: "#aabbcc" };

  it("rejects bad colors and half-uploaded images", async () => {
    await expect(saveCardDesign(orgId, { colors: { ...colors, backgroundColor: "red" } })).rejects.toThrow(/color/);
    await expect(saveCardDesign(orgId, { colors, images: { "logo.png": PNG } })).rejects.toThrow(/completely/);
    await expect(saveCardDesign(orgId, { colors, images: { ...all("logo"), "logo.png": "bm90IGEgcG5n" } })).rejects.toThrow(/couldn't be read/);
  });

  it("puts the business's colors, logo and banner on Apple and Google cards", async () => {
    await saveCardDesign(orgId, { colors, images: { ...all("logo"), ...all("banner") } });
    const data = (await getCardData(customerId))!;
    expect(data.design?.backgroundColor).toBe("#112233");
    expect(data.design?.images).toContain("strip@2x.png");

    const pass = applePassJson(data, { passTypeId: "pass.test.loyalty", teamId: "ABCDE12345" });
    expect(pass.backgroundColor).toBe("rgb(17, 34, 51)");
    expect(pass.labelColor).toBe("rgb(170, 187, 204)");
    expect("logoText" in pass).toBe(false); // the logo carries the name
    // With a banner, points sit below it instead of on top of the picture.
    expect(pass.storeCard.primaryFields).toEqual([]);
    expect(pass.storeCard.secondaryFields[0].key).toBe("balance");

    const cls = googleLoyaltyClass(data, "3388000000012345678");
    expect(cls.hexBackgroundColor).toBe("#112233");
    expect(cls.programLogo.sourceUri.uri).toContain(`/api/wallet/image/${orgId}/google-logo.png?v=`);
    expect(cls.heroImage?.sourceUri.uri).toContain("hero.png");

    const certs = testCertificates();
    process.env.APPLE_PASS_CERT = Buffer.from(certs.cert).toString("base64");
    process.env.APPLE_PASS_KEY = certs.key;
    process.env.APPLE_WWDR_CERT = Buffer.from(certs.wwdr).toString("base64");
    const pkpass = await buildApplePass(data);
    expect(pkpass.toString("latin1")).toContain("strip@2x.png");
    delete process.env.APPLE_PASS_CERT;
  });

  it("tells iPhones to reload the card after a design change", async () => {
    const device = `dev${randomUUID().replace(/-/g, "")}`;
    await registerAppleDevice(device, customerId, "ef".repeat(32));
    const before = await updatedApplePasses(device, null);
    expect(await updatedApplePasses(device, before!.lastUpdated)).toBeNull();

    await new Promise((r) => setTimeout(r, 5));
    await refreshAppleCardsForOrg(orgId);
    expect((await updatedApplePasses(device, before!.lastUpdated))?.serialNumbers).toEqual([customerId]);
    await unregisterAppleDevice(device, customerId);
  });

  it("can show a barcode instead of a QR code", async () => {
    const cfg = { passTypeId: "pass.test.loyalty", teamId: "ABCDE12345" };
    expect(applePassJson((await getCardData(customerId))!, cfg).barcodes[0].format).toBe("PKBarcodeFormatQR");

    await saveCardDesign(orgId, { colors, barcode: "code128" });
    const data = (await getCardData(customerId))!;
    const [bc] = applePassJson(data, cfg).barcodes;
    expect(bc).toMatchObject({ format: "PKBarcodeFormatCode128", message: memberNumber(customerId) });
    expect(googleLoyaltyObject(data, "3388000000012345678").barcode).toMatchObject({ type: "CODE_128", value: memberNumber(customerId) });
    // Staff scanner finds the customer from the barcode.
    expect(await findCustomerByMember(orgId, memberNumber(customerId))).toBe(customerId);
    expect(await findCustomerByMember(orgId, "00000000")).toBeNull();

    // Saving without a choice keeps it; then back to QR.
    await saveCardDesign(orgId, { colors });
    expect((await getCardData(customerId))!.design?.barcode).toBe("code128");
    await saveCardDesign(orgId, { colors, barcode: "qr" });
    expect((await getCardData(customerId))!.design?.barcode).toBe("qr");
  });

  it("goes back to the default logo when removed", async () => {
    await saveCardDesign(orgId, { colors, remove: ["logo"] });
    const d = (await getCardData(customerId))!.design!;
    expect(d.images.some((n) => n.startsWith("logo"))).toBe(false);
    expect(d.images).toContain("hero.png");
  });

  it("keeps the big points number when there is no banner", async () => {
    await saveCardDesign(orgId, { colors, remove: ["banner"] });
    const pass = applePassJson((await getCardData(customerId))!, { passTypeId: "pass.test.loyalty", teamId: "ABCDE12345" });
    expect(pass.storeCard.primaryFields[0].key).toBe("balance");
  });
});

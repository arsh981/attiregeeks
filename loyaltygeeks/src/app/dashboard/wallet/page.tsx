import Link from "next/link";
import QRCode from "qrcode";
import { requireAuth } from "@/lib/auth";
import { Badge, Card, Flash, Input, PageHeader } from "@/components/ui";
import { flashFrom } from "@/lib/forms";
import { getCardDesign } from "@/server/card-design";
import { CardDesigner } from "./card-designer";
import { appUrl } from "@/server/messaging";
import { cardImageUrl, walletStatus } from "@/server/wallet";

/** Wallet cards: what customers get, the Join rewards link to share, and whether Apple/Google Wallet are on. */
export default async function WalletPage({ searchParams }: PageProps<"/dashboard/wallet">) {
  const auth = await requireAuth("owner");
  const flash = flashFrom(await searchParams);
  const design = await getCardDesign(auth.org.id);
  const org = auth.org;
  const wallet = walletStatus();
  const joinUrl = appUrl(`/s/${org.slug}/join`);
  const qr = await QRCode.toString(joinUrl, { type: "svg", margin: 0, color: { dark: "#1e1b4b", light: "#ffffff" } });
  const anyOn = wallet.apple || wallet.google;

  return (
    <>
      <PageHeader
        title="Wallet cards"
        subtitle="Customers get a free rewards card they can add to Apple Wallet or Google Wallet. Points on it update by themselves."
      />
      <Flash {...flash} />
      <Card title="Card design" className="mb-6">
        <p className="mb-4 text-sm text-slate-600">Make the card yours: your colors, logo and a banner image. This is what customers see in Apple Wallet and Google Wallet.</p>
        <CardDesigner
          orgName={org.name}
          colors={{ backgroundColor: design.backgroundColor, textColor: design.textColor, labelColor: design.labelColor }}
          barcode={design.barcode}
          logoUrl={design.images.includes("logo@2x.png") ? cardImageUrl(org.id, "logo@2x.png", design.version) : null}
          bannerUrl={design.images.includes("strip@2x.png") ? cardImageUrl(org.id, "strip@2x.png", design.version) : null}
        />
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Share your Join rewards page">
          <p className="text-sm text-slate-600">
            Customers sign up here and get their card straight away. Print the QR code for your counter, or share the link.
          </p>
          <div className="mt-4 flex flex-col items-start gap-4 sm:flex-row">
            <div className="w-40 shrink-0 rounded-2xl bg-white p-3 ring-1 ring-slate-200" dangerouslySetInnerHTML={{ __html: qr }} />
            <div className="w-full space-y-2">
              <Input readOnly value={joinUrl} className="font-mono text-xs" aria-label="Join rewards link" />
              <a href={joinUrl} target="_blank" rel="noreferrer" className="text-sm font-medium text-brand-600 hover:underline">
                Open Join rewards page
              </a>
            </div>
          </div>
          <p className="mt-4 text-sm text-slate-600">
            More than one store? Each has its own link and QR code under{" "}
            <Link href="/dashboard/locations" className="font-medium text-brand-600 hover:underline">
              Locations
            </Link>
            , so you can see which store brought people in.
          </p>
          <p className="mt-4 text-xs text-slate-500">
            Customers who order online also get a link to their card. You can text or email any customer their card from their page under
            Customers.
          </p>
        </Card>

        <Card title="Staff scanner">
          <p className="text-sm text-slate-600">
            Your team scans customers&apos; cards with the scanner app to add purchases and redeem rewards. Open it on each staff
            phone, log in, and add it to the home screen.
          </p>
          <Input readOnly value={appUrl("/scanner")} className="mt-3 font-mono text-xs" aria-label="Scanner link" />
          <a href={appUrl("/scanner")} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm font-medium text-brand-600 hover:underline">
            Open scanner
          </a>
        </Card>

        <Card title="Phone wallets">
          <ul className="space-y-2 text-sm">
            <li className="flex items-center justify-between">
              Google Wallet <Badge tone={wallet.google ? "green" : "amber"}>{wallet.google ? "On" : "Not set up"}</Badge>
            </li>
            <li className="flex items-center justify-between">
              Apple Wallet <Badge tone={wallet.apple ? "green" : "amber"}>{wallet.apple ? "On" : "Not set up"}</Badge>
            </li>
          </ul>
          <p className="mt-3 text-sm text-slate-600">
            {anyOn
              ? `Customers see ${[wallet.apple && "Add to Apple Wallet", wallet.google && "Add to Google Wallet"].filter(Boolean).join(" and ")} on their card.`
              : "Until a wallet is switched on, customers still get a web card with their points and QR code. The Add to Wallet buttons appear on it automatically once a wallet is on."}
          </p>
          {auth.isAdmin && (!wallet.google || !wallet.apple) && (
            <div className="mt-4 rounded-xl bg-slate-50 p-4 text-xs text-slate-600 ring-1 ring-slate-200">
              <div className="font-semibold text-slate-800">Platform admin: how to switch these on</div>
              <p className="mt-1">Add these as Secrets on the Cloudflare Worker (Settings &gt; Variables and Secrets), then redeploy.</p>
              {!wallet.google && (
                <p className="mt-2">
                  Google: <code>GOOGLE_WALLET_ISSUER_ID</code> and <code>GOOGLE_WALLET_SERVICE_ACCOUNT</code> (the service account JSON key).
                </p>
              )}
              {!wallet.apple && (
                <p className="mt-2">
                  Apple: <code>APPLE_PASS_TYPE_ID</code>, <code>APPLE_TEAM_ID</code>, <code>APPLE_PASS_CERT</code>, <code>APPLE_PASS_KEY</code>,{" "}
                  <code>APPLE_WWDR_CERT</code> (and <code>APPLE_PASS_KEY_PASSPHRASE</code> if the key has one).
                </p>
              )}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

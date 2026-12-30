import type { Metadata } from "next";
import { LEGAL_UPDATED, legalContact } from "@/lib/legal";

export const metadata: Metadata = { title: "Terms of Use · LoyaltyGeeks" };

export default function TermsPage() {
  const email = legalContact();
  return (
    <>
      <h1>Terms of Use</h1>
      <p className="text-sm text-slate-500">Last updated {LEGAL_UPDATED}</p>
      <p>
        These terms apply to businesses that use LoyaltyGeeks (the &quot;service&quot;), run by AttireGeeks (&quot;we&quot;),
        including through the LoyaltyGeeks app for Clover. By creating an account or connecting the app you agree to them.
      </p>

      <h2>Your account</h2>
      <p>
        Keep your login details safe and give staff access only to what they need. You are responsible for activity on your account
        and for the information you and your staff enter.
      </p>

      <h2>Your customers and their data</h2>
      <p>
        You own your customer data. You are responsible for having a lawful basis to collect it, for getting consent before sending
        marketing messages, and for honouring unsubscribe requests. We handle data as described in our{" "}
        <a className="text-brand-600 underline" href="privacy">Privacy Policy</a>.
      </p>

      <h2>Rewards programs</h2>
      <p>
        You decide your points rate, rewards and tiers, and you are responsible for honouring rewards your customers earn. Points
        have no cash value unless you say otherwise.
      </p>

      <h2>Point-of-sale connections</h2>
      <p>
        When you connect Clover, LoyaltyGeeks reads orders, payments and customers to award points. Points are only given for sales
        that have a customer with a phone number or email attached. You can disconnect at any time.
      </p>

      <h2>Plans and billing</h2>
      <p>
        Paid plans are billed in advance through Stripe and renew until cancelled. Trials end on the date shown in your dashboard.
        You can cancel at any time; access continues until the end of the paid period. Businesses that connect their Clover account
        use LoyaltyGeeks free of charge, and any paid plan they had is cancelled when they connect.
      </p>

      <h2>Acceptable use</h2>
      <p>
        Don&apos;t use the service to send spam, break the law, or interfere with the service or other users. We may suspend accounts
        that do.
      </p>

      <h2>Availability and changes</h2>
      <p>
        We work to keep the service running but can&apos;t promise it will always be available or error-free. We may change features
        and will give notice of important changes.
      </p>

      <h2>Limitation of liability</h2>
      <p>
        The service is provided &quot;as is&quot;. To the extent the law allows, we are not liable for indirect or lost-profit
        damages, and our total liability is limited to the fees you paid us in the 3 months before the claim.
      </p>

      <h2>Ending</h2>
      <p>
        You can stop using the service and close your account at any time. We may end these terms if you seriously breach them.
      </p>

      <h2>Governing law</h2>
      <p>These terms are governed by the laws of British Columbia, Canada.</p>

      <h2>Contact</h2>
      <p>
        {email ? (
          <>
            Questions: <a className="text-brand-600 underline" href={`mailto:${email}`}>{email}</a>.
          </>
        ) : (
          <>Questions: contact us through hub.attiregeeks.com.</>
        )}
      </p>
    </>
  );
}

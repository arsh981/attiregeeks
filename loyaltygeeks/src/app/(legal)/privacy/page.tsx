import type { Metadata } from "next";
import { LEGAL_UPDATED, legalContact } from "@/lib/legal";

export const metadata: Metadata = { title: "Privacy Policy · LoyaltyGeeks" };

export default function PrivacyPage() {
  const email = legalContact();
  return (
    <>
      <h1>Privacy Policy</h1>
      <p className="text-sm text-slate-500">Last updated {LEGAL_UPDATED}</p>
      <p>
        LoyaltyGeeks is a loyalty, online ordering, reviews and customer relationship tool for local businesses, run by AttireGeeks
        (&quot;we&quot;). This policy explains what we collect, why, and the choices you have. It covers business owners and their staff
        who use the LoyaltyGeeks dashboard, and the customers of those businesses who join a rewards program, order online or get a
        rewards card.
      </p>

      <h2>Who is responsible for customer data</h2>
      <p>
        Each business decides how it uses LoyaltyGeeks and is responsible for its customers&apos; data. We process that data on the
        business&apos;s behalf, only to run the service for them. We do not sell personal information and we do not use one
        business&apos;s customer list for any other business.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>Business accounts: name, email, hashed password, business and location details, and billing status.</li>
        <li>
          Customers of a business: name, phone number, email, birthday (if given), marketing choices, points balance, rewards, visits,
          orders and amounts spent at that business.
        </li>
        <li>Reviews and feedback customers leave for a business, and the replies the business sends.</li>
        <li>Basic technical logs (such as request times and errors) to keep the service secure and working.</li>
      </ul>

      <h2>Point-of-sale (Clover) connection</h2>
      <p>
        If a business connects its Clover POS, LoyaltyGeeks reads that merchant&apos;s orders, payments, customers, merchant name
        and, when the business asks to import its menu, items, categories and modifiers
        through Clover&apos;s API, with the permissions the business approves. We use this only to give customers attached to a
        sale their loyalty points, take points back on refunds, show those sales in the business&apos;s dashboard, and copy the menu to
        its online ordering page. If the business
        switches it on, we also add its online orders to Clover, with the customer&apos;s name, phone number and order note, and remove
        them there when they are cancelled. When staff scan a LoyaltyGeeks card during a Clover sale, we also link that sale to the member and, if the business already has them as a Clover customer, show them on the order. We change nothing else in Clover and never see full card numbers. Access tokens are stored encrypted, and the business can disconnect at
        any time from Dashboard &gt; POS integrations or by uninstalling the app in Clover.
      </p>

      <h2>LoyaltyGeeks Scanner phone app</h2>
      <p>
        The staff app uses the phone&apos;s camera to read rewards cards and gift cards and to take receipt photos. Scanning happens
        on the phone and camera video is never saved or sent. Receipt photos are only sent when staff attach one to a purchase. Scans
        made with no connection stay on the phone until they sync. The app has no ads and no tracking.
      </p>

      <h2>How we use information</h2>
      <ul>
        <li>To run rewards programs: track points, tiers and rewards, and show customers their card.</li>
        <li>To take and manage orders, and to process payments through the store&apos;s own Stripe account.</li>
        <li>
          To send messages the business sets up (for example order updates, birthday offers or review requests). Marketing messages
          only go to customers who opted in, and every message has a way to unsubscribe or reply STOP.
        </li>
        <li>To draft review replies with AI when the business asks for one.</li>
        <li>To secure, support and improve the service.</li>
      </ul>

      <h2>Service providers we use</h2>
      <p>
        When you choose delivery, your name, phone number, address, delivery instructions and items are passed to the driver, or to the delivery company
        the business uses (Uber or DoorDash), so the order can reach you.
      </p>
      <p>We share data only with providers that help us run LoyaltyGeeks, and only what they need:</p>
      <ul>
        <li>Cloudflare (hosting) and Neon (database).</li>
        <li>Stripe (card payments and subscription billing).</li>
        <li>Twilio (text messages) and Resend (email).</li>
        <li>Google Wallet and Apple Wallet (rewards cards customers choose to add).</li>
        <li>Anthropic (AI drafts of review replies).</li>
        <li>Clover (only for businesses that connect their Clover POS).</li>
      </ul>

      <h2>How long we keep data</h2>
      <p>
        We keep data while the business&apos;s account is active. When a business closes its account, or asks us to delete a
        customer&apos;s data, we delete it within a reasonable time, except where we must keep records by law.
      </p>

      <h2>Your choices</h2>
      <p>
        Customers can unsubscribe from messages at any time and can ask the business, or us, to see, correct or delete their
        information. Business owners can export or correct their data from the dashboard, or contact us.
      </p>

      <h2>Security</h2>
      <p>
        Data is sent over HTTPS, passwords are hashed, and POS access tokens are encrypted. Staff only see the locations they have
        access to.
      </p>

      <h2>Changes</h2>
      <p>We will update this page if our practices change and show the new date at the top.</p>

      <h2>Contact</h2>
      <p>
        {email ? (
          <>
            Questions or requests: <a className="text-brand-600 underline" href={`mailto:${email}`}>{email}</a>.
          </>
        ) : (
          <>Questions or requests: contact us through hub.attiregeeks.com.</>
        )}
      </p>
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { SUPPORT_EMAIL, SUPPORT_PHONE } from "@/lib/legal";

export const metadata: Metadata = { title: "Support · LoyaltyGeeks" };

const faqs: { q: string; a: React.ReactNode }[] = [
  {
    q: "How do I connect my Clover POS?",
    a: (
      <>
        Install LoyaltyGeeks from the Clover App Market, or open it from your Clover dashboard. New to LoyaltyGeeks? You&apos;ll get a
        sign-up form already filled in from your Clover account; choose a password and Clover connects to your first location. Already
        have an account? Log in, or go to Dashboard &gt; POS integrations and press Connect Clover on the location that uses that
        Clover account.
      </>
    ),
  },
  {
    q: "How do customers earn points on Clover sales?",
    a: "At the register, add the customer to the order in Clover by phone number or email, as you normally would. When the order is paid, points land on their LoyaltyGeeks account and rewards card within seconds. People new to your program get an account automatically.",
  },
  {
    q: "How are points worked out?",
    a: "On the amount paid before tax, with tips left out, at your points rate (for example 10 points per $1) plus any VIP tier bonus. You set the rate, tiers and rewards under Loyalty program.",
  },
  {
    q: "Can I bring my Clover menu into online ordering?",
    a: "Yes. Go to Dashboard > Menu, press Import menu and pick the Clover store. You see every item before anything is saved. Menus from other apps can be uploaded as a CSV file on the same page.",
  },
  {
    q: "What happens with refunds?",
    a: "A refund on Clover takes the matching points back automatically. Points never go below zero.",
  },
  {
    q: "What does LoyaltyGeeks read from Clover?",
    a: "Your merchant name, orders, payments, the customer attached to an order and, when you import your menu, your items, all read-only. The only thing we add to Clover is your online orders, if you switch that on. We never see card numbers.",
  },
  {
    q: "I have several locations. How does that work?",
    a: "Each location connects its own Clover account under Dashboard > POS integrations. Customers share one points balance across all your locations.",
  },
  {
    q: "How do customers see their points?",
    a: "On a rewards card for Google Wallet or Apple Wallet, or on their card page. It updates by itself after every visit, and staff can redeem rewards with the scanner app.",
  },
  {
    q: "How do I disconnect or uninstall?",
    a: "Press Disconnect on the location under Dashboard > POS integrations, or uninstall the app in Clover. Points already earned stay with your customers.",
  },
];

export default function SupportPage() {
  return (
    <>
      <h1>Support</h1>
      <p>We&apos;re here to help with LoyaltyGeeks, including the LoyaltyGeeks app for Clover.</p>
      <ul>
        <li>
          Email: <a className="text-brand-600 underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
        </li>
        <li>
          Phone: <a className="text-brand-600 underline" href={`tel:+1${SUPPORT_PHONE.replace(/\D/g, "")}`}>{SUPPORT_PHONE}</a>
        </li>
      </ul>

      <h2>Frequently asked questions</h2>
      {faqs.map((f) => (
        <div key={f.q}>
          <h3 className="mt-6 font-semibold text-slate-900">{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <h2>Policies</h2>
      <p>
        Read our <Link className="text-brand-600 underline" href="/privacy">Privacy Policy</Link> and{" "}
        <Link className="text-brand-600 underline" href="/terms">Terms of Service</Link>.
      </p>
    </>
  );
}

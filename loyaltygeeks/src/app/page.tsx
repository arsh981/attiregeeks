import Link from "next/link";
import { CounterScene } from "@/components/counter-scene";
import { HubBar } from "@/components/hub-bar";
import { SiteFooter, SiteHeader, siteBtn } from "@/components/site";
import { PLANS, PLAN_IDS } from "@/lib/plans";
import { lux } from "./lux";

const FEATURES = [
  ["Online ordering", "Every location gets its own ordering page, in your colors and with your logo."],
  ["Points and rewards", "Customers earn the same points online and at the counter. You set the reward levels."],
  ["Apple and Google Wallet cards", "The card sits on the customer's phone and the points stay up to date."],
  ["One customer list", "Every order, visit, point and review lands on a single profile."],
  ["AI review replies", "Ask customers for a review, then get a reply drafted for each one."],
  ["Automations", "Win back quiet regulars and send birthday treats by email and text."],
];

const COUNTER = [
  ["Staff scanner", "Staff scan a customer's card from any phone to add points or redeem a reward."],
  ["Daily sales", "See what each store sold today, last week or over any dates you pick."],
  ["Locations and franchises", "Give each franchise owner a login, while cards and points work at every store."],
];

const BOARD = [
  { title: "New", orders: [["#128", "Maya", "2 × Latte, 1 × Muffin", "$13.45"], ["#127", "Jon", "1 × Club sandwich", "$11.95"]] },
  { title: "Preparing", orders: [["#126", "Priya", "1 × Tomato soup, 1 × Iced tea", "$11.00"]] },
  { title: "Ready", orders: [["#125", "Sam", "3 × Matcha", "$16.50"], ["#124", "Lee", "1 × Garden salad", "$9.75"]] },
];

function List({ items, light = false }: { items: string[][]; light?: boolean }) {
  return (
    <dl className="grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
      {items.map(([title, body]) => (
        <div key={title} className={`border-t pt-5 pb-7 ${light ? "border-[#a3628a]" : "border-slate-200"}`}>
          <dt className="font-display text-[23px] leading-tight">{title}</dt>
          <dd className={`mt-2 ${light ? "text-[#f3dfea]" : "text-slate-500"}`}>{body}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Example of the staff order board. */
function Board() {
  return (
    <div role="img" aria-label="Example of the order board staff see, with orders under New, Preparing and Ready" className="rounded-[10px] bg-plum-dark p-2.5 shadow-[0_26px_50px_rgb(27_11_34/0.45)]">
      <div className="grid grid-cols-2 gap-3 rounded-[3px] bg-[#fffaf0] p-4 text-plum sm:grid-cols-3 sm:gap-5 sm:p-6">
        {BOARD.map((c, i) => (
          <div key={c.title} className={i === 1 ? "hidden sm:block" : ""}>
            <div className="font-display border-b border-[#d9c6a4] pb-2 text-2xl">{c.title}</div>
            {c.orders.map(([no, name, items, total]) => (
              <div key={no} className="mt-3 rounded-md bg-white p-3 text-sm shadow-[0_1px_4px_rgb(74_21_59/0.14)]">
                <div className="flex justify-between font-semibold">
                  <span>{name}</span>
                  <span className="text-slate-500">{no}</span>
                </div>
                <p className="mt-1 text-slate-600">{items}</p>
                <p className="mt-2 font-semibold tabular-nums">{total}</p>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <div className={`${lux} bg-white text-[17px]`}>
      <HubBar />
      <SiteHeader />
      <main>
        <section className="overflow-hidden border-b-[26px] border-plum-dark bg-[linear-gradient(#2b1233,#54234f_82%,#7d3557)] text-white">
          <div className="mx-auto grid max-w-6xl items-end gap-x-12 px-5 lg:grid-cols-[1fr_1.05fr]">
            <div className="self-center pt-12 pb-4 lg:py-16">
              <h1 className="text-[clamp(38px,4.6vw,60px)] leading-[1.08]">Give your regulars a reason to come back</h1>
              <p className="mt-5 mb-8 max-w-[32em] text-[19px] text-[#eadcec]">
                LoyaltyGeeks takes online orders, adds points to every sale and keeps one customer list, for one shop or a whole franchise.
              </p>
              <div className="flex flex-col gap-3 sm:flex-row">
                <Link href="/signup" className={siteBtn.gold}>
                  Start free
                </Link>
                <Link href="#pricing" className={siteBtn.line}>
                  See prices
                </Link>
              </div>
            </div>
            <CounterScene lamp className="mx-auto mt-6 block w-full max-w-[620px] lg:mt-28" />
          </div>
        </section>

        <section id="features" className="scroll-mt-20 py-16 md:py-28">
          <div className="mx-auto max-w-6xl px-5">
            <h2 className="mb-10 max-w-[16em] text-[clamp(34px,4vw,52px)] leading-[1.08]">Orders, points and customers in one login</h2>
            <List items={FEATURES} />
          </div>
        </section>

        <section className="bg-berry py-16 text-white md:py-28">
          <div className="mx-auto max-w-6xl px-5">
            <div className="mb-14 grid items-center gap-x-16 gap-y-10 lg:grid-cols-[5fr_7fr]">
              <div>
                <h2 className="text-[clamp(34px,4vw,52px)] leading-[1.08]">Made for a busy counter</h2>
                <p className="mt-4 text-xl text-[#f3dfea]">Online orders arrive on a live board. Staff move each one along until it&apos;s ready to collect.</p>
              </div>
              <Board />
            </div>
            <List items={COUNTER} light />
          </div>
        </section>

        <section id="pricing" className="scroll-mt-16 bg-[#f6f0f7] py-16 md:py-28">
          <div className="mx-auto max-w-6xl px-5">
            <h2 className="text-[clamp(34px,4vw,52px)] leading-[1.08]">Pricing</h2>
            <p className="mt-3 text-slate-500">Per location, billed monthly in Canadian dollars.</p>
            <div className="mt-10 grid gap-x-10 gap-y-12 md:grid-cols-3">
              {PLAN_IDS.map((id) => {
                const p = PLANS[id];
                return (
                  <div key={id} className="border-t-2 border-plum pt-5">
                    <h3 className="font-display text-[28px]">{p.name}</h3>
                    <p className="font-display mt-2 text-[52px] leading-none">${p.priceCents / 100}</p>
                    <p className="mt-4 min-h-[3em] text-slate-600">{p.blurb}</p>
                    <ul className="mt-4 border-b border-slate-300">
                      {p.features.map((f) => (
                        <li key={f} className="border-t border-slate-300 py-2.5">
                          {f}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
            <Link href="/signup" className={`${siteBtn.dark} mt-10`}>
              Start free
            </Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

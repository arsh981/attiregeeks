import type { FeatureKey } from "@/lib/features";
import type { IconName } from "@/components/icons";

/** Names and one-line explanations, in the order they show on the Features page. */
export const FEATURE_INFO: Record<FeatureKey, { title: string; blurb: string; icon: IconName }> = {
  offers: { title: "Offers", icon: "message", blurb: "Send a deal like “$5 off this week” to everyone or one group. It shows on their card, and staff mark it used." },
  ai_offers: { title: "AI offer ideas", icon: "sparkle", blurb: "AI looks at your visit numbers and suggests who to send an offer to, what to offer and when. You check it before anything is sent." },
  referrals: { title: "Refer a friend", icon: "users", blurb: "Customers share a link. When the friend makes a first purchase, both get points." },
  double_points: { title: "Double points days", icon: "zap", blurb: "Give extra points on slow days or hours to bring people in." },
  challenges: { title: "Challenges and streaks", icon: "chart", blurb: "Bonus points for a goal, like four visits this month or three weeks in a row." },
  stamps: { title: "Stamp card", icon: "check", blurb: "Buy 9, get 1 free. Each purchase adds a stamp by itself, next to normal points." },
  vip: { title: "VIP membership", icon: "star", blurb: "Customers pay you for extra points and perks. You take the payment at your till, then start it in the staff scanner." },
  birthday: { title: "Birthday discount", icon: "gift", blurb: "Give customers a percentage off on their birthday. It shows on their card, and staff use it once in the staff scanner." },
  nearby: { title: "Nearby reminders", icon: "pin", blurb: "The wallet card comes up on a customer's phone when they're close to your store." },
  monthly_report: { title: "Monthly report email", icon: "mail", blurb: "On the 1st, last month's report is emailed to owners and managers. Someone who runs one store only gets that store's numbers." },
};

import "server-only";

/**
 * Text-message (SMS) alerts to the owner through Twilio.
 * Off unless TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM and SMS_ALERTS_TO are set.
 * Costs a little per text, so only short, urgent alerts use it.
 */
export type SmsResult = "sent" | "off" | "failed";

const digits = (v?: string) => (v ?? "").replace(/[^\d+]/g, "");
const e164 = (v?: string) => {
  const d = digits(v).replace(/^\+/, "");
  if (!d) return "";
  return `+${d.length === 10 ? `1${d}` : d}`;
};

export function smsRecipients() {
  return (process.env.SMS_ALERTS_TO ?? "").split(",").map(e164).filter(Boolean);
}

export function smsEnabled() {
  return !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM && smsRecipients().length);
}

/** One SMS segment is 160 characters; keep alerts to a couple of segments. */
export function smsBody(text: string, max = 300) {
  const flat = text.replace(/\*/g, "").replace(/\n{2,}/g, "\n").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

export async function sendSms(text: string): Promise<SmsResult> {
  if (!smsEnabled()) return "off";
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const auth = btoa(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`);
  let ok = true;
  for (const to of smsRecipients()) {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: { authorization: `Basic ${auth}`, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ To: to, From: e164(process.env.TWILIO_FROM), Body: smsBody(text) }),
    });
    if (!res.ok) {
      ok = false;
      console.error("SMS failed", res.status, await res.text());
    }
  }
  return ok ? "sent" : "failed";
}

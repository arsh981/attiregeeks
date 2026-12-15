"use client";

import { useEffect, useRef, useState } from "react";

type Turn = { role: "user" | "assistant"; content: string };

const STORAGE_KEY = "ag-chat";
const QUICK = ["How long is shipping?", "Can I return or exchange?", "Which size should I get?", "Where's my order?"];

/** Turn bare URLs in a reply into links; everything else stays plain text. */
function Linked({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s)]+)/g);
  return (
    <>
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p.replace(/[.,]$/, "")} className="text-neon-sky underline break-words">
            {p.replace(/^https?:\/\/[^/]+/, "") || p}
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

/**
 * The shop's own AI assistant: a chat bubble bottom right. Answers come from
 * /api/chat. "Talk to a person" opens WhatsApp (or the contact page).
 */
export function SupportChat({ brandName, whatsapp }: { brandName: string; whatsapp: string | null }) {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore this tab's chat after a page change
      if (saved) setTurns(JSON.parse(saved));
    } catch {}
  }, []);
  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(turns.slice(-20)));
    } catch {}
    end.current?.scrollIntoView({ block: "end" });
  }, [turns, open]);

  async function send(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const next: Turn[] = [...turns, { role: "user", content: q.slice(0, 600) }];
    setTurns(next);
    setText("");
    setBusy(true);
    let reply = 'Sorry, I couldn\'t answer just now. Tap "Talk to a person" and our team will help.';
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: next.slice(-8) }),
      });
      if (res.ok) reply = ((await res.json()) as { reply?: string }).reply || reply;
    } catch {}
    setTurns([...next, { role: "assistant", content: reply }]);
    setBusy(false);
  }

  const person = whatsapp ?? "/pages/contact";

  return (
    <>
      {open && (
        <div
          role="dialog"
          aria-label="Ayra, AI shopping assistant"
          className="panel-neon fixed right-3 bottom-20 md:bottom-24 z-50 bg-night-950/95 backdrop-blur flex max-h-[min(560px,calc(100dvh-7rem))] w-[min(380px,calc(100vw-1.5rem))] flex-col overflow-hidden text-sm"
        >
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-neon-cyan to-neon-purple font-display text-base font-black text-night-950 shadow-[0_0_14px_rgb(79_195_255/0.55)]">
                A
              </span>
              <div>
                <div className="font-display font-bold text-white">Ayra</div>
                <div className="text-xs text-white/60">{brandName}&apos;s AI assistant · a person is one tap away</div>
              </div>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close chat" className="rounded-full p-1.5 text-white/70 hover:text-white">
              ✕
            </button>
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3" aria-live="polite">
            <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-white/10 px-3 py-2 text-white/90">
              Hi, I&apos;m Ayra, {brandName}&apos;s AI assistant. Ask me about products, sizes, shipping, returns or your order.
            </div>
            {turns.map((t, i) => (
              <div
                key={i}
                className={
                  t.role === "user"
                    ? "ml-auto max-w-[85%] rounded-2xl rounded-tr-sm bg-gradient-to-r from-neon-cyan to-neon-purple px-3 py-2 whitespace-pre-wrap text-white"
                    : "max-w-[85%] rounded-2xl rounded-tl-sm bg-white/10 px-3 py-2 whitespace-pre-wrap text-white/90"
                }
              >
                {t.role === "assistant" ? <Linked text={t.content} /> : t.content}
              </div>
            ))}
            {busy && <div className="w-12 rounded-2xl bg-white/10 px-3 py-2 text-white/70">…</div>}
            {!turns.length && (
              <div className="flex flex-wrap gap-2 pt-1">
                {QUICK.map((q) => (
                  <button key={q} type="button" onClick={() => send(q)} className="btn-outline-neon px-3 py-1.5 text-xs">
                    {q}
                  </button>
                ))}
              </div>
            )}
            <div ref={end} />
          </div>
          <form
            className="flex gap-2 border-t border-white/10 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              send(text);
            }}
          >
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={600}
              placeholder="Ask Ayra…"
              aria-label="Your message"
              className="field-dark min-w-0 flex-1 px-3 py-2"
            />
            <button disabled={busy || !text.trim()} className="btn-neon px-4 py-2">
              Send
            </button>
          </form>
          <a href={person} target={whatsapp ? "_blank" : undefined} rel="noreferrer" className="border-t border-white/10 px-4 py-2.5 text-center text-xs text-white/70 hover:text-white">
            Talk to a person{whatsapp ? " on WhatsApp" : ""} →
          </a>
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={open ? "Close chat" : "Ask Ayra, our AI assistant"}
        title={open ? "Close chat" : "Ask Ayra, our AI assistant"}
        className="ayra-orb fixed right-4 bottom-4 z-50 grid h-14 w-14 place-items-center rounded-full text-white md:h-16 md:w-16"
      >
        {open ? (
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" className="h-7 w-7 md:h-8 md:w-8" fill="currentColor" aria-hidden="true">
            <path d="M10 2.5l1.6 4.6a3 3 0 0 0 1.8 1.8L18 10.5l-4.6 1.6a3 3 0 0 0-1.8 1.8L10 18.5l-1.6-4.6a3 3 0 0 0-1.8-1.8L2 10.5l4.6-1.6a3 3 0 0 0 1.8-1.8L10 2.5Z" />
            <path d="M18.5 14l.8 2.2a1.5 1.5 0 0 0 .9.9l2.3.8-2.3.8a1.5 1.5 0 0 0-.9.9l-.8 2.3-.8-2.3a1.5 1.5 0 0 0-.9-.9l-2.3-.8 2.3-.8a1.5 1.5 0 0 0 .9-.9l.8-2.2Z" opacity="0.85" />
          </svg>
        )}
        <span className="sr-only">{open ? "Close chat" : "Ask Ayra"}</span>
      </button>
    </>
  );
}

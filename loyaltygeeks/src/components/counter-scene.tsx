const BARS = [3, 1, 2, 1, 1, 3, 2, 1, 1, 2, 3, 1, 1, 2, 1, 3, 1, 2, 2, 1, 1, 3, 1, 2, 1, 1, 3, 2, 1, 2];

/** Drawing of an order receipt and the customer's rewards card. Sits on the bottom edge of its box. */
export function CounterScene({ className, lamp = false }: { className?: string; lamp?: boolean }) {
  const bars = BARS.map((w, i) => ({ w, x: 454 + BARS.slice(0, i).reduce((a, b) => a + b + 3.2, 0) }));
  return (
    <svg viewBox="60 60 620 440" className={`overflow-visible ${className ?? ""}`} role="img" aria-label="An order receipt showing points earned, next to a phone with the customer's rewards card">
      <defs>
        <linearGradient id="cs-pass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7a2a63" />
          <stop offset="1" stopColor="#45194f" />
        </linearGradient>
        <linearGradient id="cs-metal" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#c9974a" />
          <stop offset=".45" stopColor="#f3dca6" />
          <stop offset="1" stopColor="#c9974a" />
        </linearGradient>
      </defs>

      {/* hanging lamp; its cord runs off the top, so only where nothing sits above the drawing */}
      {lamp && (
        <g className="hidden lg:block">
      <path d="M196 116H284L410 500H70Z" fill="#f0cc83" opacity=".1" />
      <path d="M240 -400V70" stroke="#e2b866" strokeWidth="3" />
      <path d="M190 116a50 50 0 0 1 100 0Z" fill="url(#cs-metal)" />
      <ellipse cx="240" cy="117" rx="30" ry="7" fill="#fff4d2" />
        </g>
      )}

      {/* receipt printer */}
      <path d="M120 434H344a16 16 0 0 1 16 16V500H104V450a16 16 0 0 1 16-16Z" fill="#1b0b22" />
      <path d="M134 446H330" stroke="#5b3d66" strokeWidth="4" strokeLinecap="round" />
      <circle cx="334" cy="476" r="5" fill="#e2b866" />
      <path d="M144 446V160l11-9 11 9 11-9 11 9 11-9 11 9 11-9 11 9 11-9 11 9 11-9 11 9 11-9 11 9 11-9 11 9V446Z" fill="#fffaf0" />
      <g fill="#24102b" fontSize="15">
        <text x="232" y="202" textAnchor="middle" fontSize="25" style={{ fontFamily: "var(--font-marcellus), Georgia, serif" }}>
          Your shop
        </text>
        <text x="232" y="223" textAnchor="middle" fontSize="13" fill="#64536b">
          Pickup order
        </text>
        <path d="M160 240H304" stroke="#d9c6a4" strokeWidth="1.5" />
        <text x="160" y="266">2 × Latte</text>
        <text x="304" y="266" textAnchor="end">9.50</text>
        <text x="160" y="291">1 × Muffin</text>
        <text x="304" y="291" textAnchor="end">3.95</text>
        <path d="M160 308H304" stroke="#d9c6a4" strokeWidth="1.5" />
        <g fontWeight="700">
          <text x="160" y="334">Total</text>
          <text x="304" y="334" textAnchor="end">$13.45</text>
        </g>
      </g>
      <rect x="160" y="354" width="144" height="58" rx="4" fill="#6b2150" />
      <text x="232" y="379" textAnchor="middle" fontSize="13" fill="#f3dfea">
        You earned
      </text>
      <text x="232" y="400" textAnchor="middle" fontSize="17" fontWeight="700" fill="#f0cc83">
        134 points
      </text>

      {/* phone */}
      <ellipse cx="528" cy="502" rx="136" ry="7" fill="#1b0b22" opacity=".55" />
      <rect x="414" y="70" width="228" height="430" rx="34" fill="#1b0b22" />
      <rect x="417" y="73" width="222" height="424" rx="31" fill="none" stroke="#7a5a86" strokeWidth="1.5" />
      <rect x="424" y="80" width="208" height="410" rx="25" fill="#fbf7fc" />
      <rect x="497" y="90" width="62" height="14" rx="7" fill="#1b0b22" />
      <rect x="436" y="120" width="184" height="246" rx="14" fill="url(#cs-pass)" />
      <text x="454" y="150" fontSize="15" fontWeight="600" fill="#fff">
        Your shop
      </text>
      <path d="M598 135l3.6 7.6 8.4 1-6.200 5.700 1.600 8.200-7.400-4.100-7.400 4.100 1.600-8.200-6.200-5.700 8.400-1Z" fill="#e2b866" />
      <text x="454" y="211" fontSize="52" fill="#fff" style={{ fontFamily: "var(--font-marcellus), Georgia, serif" }}>
        820
      </text>
      <text x="454" y="232" fontSize="14" fill="#eadcec">
        points
      </text>
      <rect x="454" y="246" width="148" height="7" rx="3.500" fill="#fff" opacity=".25" />
      <rect x="454" y="246" width="121" height="7" rx="3.500" fill="#e2b866" />
      <text x="454" y="273" fontSize="13" fill="#eadcec">
        180 to your next reward
      </text>
      <rect x="446" y="290" width="164" height="60" rx="6" fill="#fff" />
      {bars.map((b) => (
        <rect key={b.x} x={b.x} y="298" width={b.w} height="44" fill="#24102b" />
      ))}
      <text x="436" y="398" fontSize="15" fontWeight="700" fill="#24102b">
        Next reward
      </text>
      <text x="436" y="420" fontSize="14" fill="#64536b">
        Free latte at 1,000 points
      </text>
      <rect x="436" y="438" width="184" height="38" rx="8" fill="#2b1233" />
      <text x="528" y="462" textAnchor="middle" fontSize="14" fontWeight="600" fill="#fff">
        Order again
      </text>
    </svg>
  );
}

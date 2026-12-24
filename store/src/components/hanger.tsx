/**
 * A coat hanger, drawn behind the garment: a steel hook over the rail and, for garments with a collar,
 * the wooden bar just showing at the neck. The rail's middle is at y = HOOK_Y, the garment's top at y = NECK_Y.
 */
export const HOOK_Y = 7;
export const NECK_Y = 28;

const HOOK = "M50 40V24.5c0-5.2 7.6-5.4 7.6-13A7.6 7.6 0 0 0 42.4 11.5";

export function Hanger({ wood, className }: { wood: boolean; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 100 60" fill="none" strokeLinecap="round" aria-hidden="true">
      {wood && (
        <>
          <path d="M50 29.5C42 29.5 38 35 26 40M50 29.5C58 29.5 62 35 74 40" stroke="#7b5b3c" strokeWidth="7" />
          <path d="M50 27.7C42 27.7 38 33.2 26 38.2M50 27.7C58 27.7 62 33.2 74 38.2" stroke="#b08a62" strokeWidth="2.4" />
          <path d="M47.4 25.6h5.2" stroke="#8d8f93" strokeWidth="2.4" />
        </>
      )}
      {/* Steel wire: dark edge, body, highlight. */}
      <path d={HOOK} stroke="#5f6266" strokeWidth="2.7" />
      <path d={HOOK} stroke="#a9adb2" strokeWidth="1.7" />
      <path d={HOOK} stroke="#f4f5f6" strokeWidth="0.6" transform="translate(-0.35 -0.3)" />
    </svg>
  );
}

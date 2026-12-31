export function BrandMark() {
  return <span className="brand-mark" aria-hidden>
    <svg viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="3.7" strokeLinecap="round">
      <path d="M7 18v4m6.5-10v16M20 6v28m6.5-21v14M33 17v6" />
    </svg>
  </span>;
}

// Decorative sound contours. Geometry stays static during a call.
export function SoundContours() {
  return <svg aria-hidden className="sound-contours" viewBox="0 0 1200 400" preserveAspectRatio="none" fill="none" stroke="currentColor">
    {Array.from({ length: 24 }, (_, n) => <path key={n}
      d={`M -10 ${200 + n * 5} C 210 ${-190 + n * 21}, 180 ${500 - n * 10}, 410 ${205 + n}
        S 790 ${-20 + n * 22}, 920 ${165 + n * 5} S 1110 ${500 - n * 20}, 1210 ${170 - n * 3}`} />)}
  </svg>;
}

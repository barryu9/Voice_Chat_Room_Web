import watch from '../assets/inspect-wristwatch.webp';

// 12 o'clock is up. Keep the story times independent of the player's device clock.
function Hands({ minute }: { minute:number }) {
  return <g stroke="#261719" strokeLinecap="round">
    <path d="M0 1V-12" strokeWidth="2.5" transform={`rotate(${9*30 + minute/2})`} />
    <path d="M0 2V-18" strokeWidth="1.65" transform={`rotate(${minute*6})`} />
    <circle r="1.8" fill="#b68a43" />
  </g>;
}

export function Watch({ faceUp = true }: { faceUp?:boolean }) {
  return <span className="dr-wristwatch" data-face={faceUp ? 'dial' : 'back'}
    style={{ backgroundImage:'url("' + watch + '")' }}>
    {faceUp && <svg viewBox="0 0 100 100"><g transform="translate(48.3 49.2)"><Hands minute={10} /></g></svg>}
  </span>;
}

export function LobbyClock() {
  // The illustration is set at the 21:20 closing of the cinema.
  return <svg className="dr-lobby-dial" viewBox="-24 -24 48 48" preserveAspectRatio="none">
    <Hands minute={20} />
  </svg>;
}

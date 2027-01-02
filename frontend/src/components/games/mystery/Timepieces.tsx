import watch from '../assets/inspect-wristwatch.webp';

// Both painted hands pivot on the brass rivet. The clue times stay fixed.
function Hands({ minute }: { minute:number }) {
  return <>
    <span className="dr-clock-hand dr-hour" style={{ transform:`rotate(${9*30 + minute/2}deg)` }} />
    <span className="dr-clock-hand dr-minute" style={{ transform:`rotate(${minute*6}deg)` }} />
  </>;
}

export function Watch({ faceUp = true }: { faceUp?:boolean }) {
  return <span className="dr-wristwatch" data-face={faceUp ? 'dial' : 'back'}
    style={{ backgroundImage:'url("' + watch + '")' }}>
    {faceUp && <span className="dr-watch-face"><Hands minute={10} /></span>}
  </span>;
}

export function LobbyClock() {
  return <span className="dr-lobby-dial"><Hands minute={20} /></span>;
}

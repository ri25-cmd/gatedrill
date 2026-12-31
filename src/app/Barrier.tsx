/** The gate itself. The arm lifts only when the server says this judge holds authority. */
export function Barrier({ open, busy }: { open: boolean; busy: boolean }) {
  return <svg className={`barrier ${open ? 'open' : ''} ${busy ? 'busy' : ''}`} viewBox="0 -70 520 450" role="img" aria-label={open ? 'The gate is open' : 'The gate is closed'}>
    <defs><pattern id="stripe" width="56" height="40" patternUnits="userSpaceOnUse" patternTransform="skewX(-28)"><rect width="56" height="40" fill="#fff" /><rect width="28" height="40" fill="#ffcf33" /></pattern></defs>
    <path d="M0 318H520V380H0z" fill="#1a289c" /><path d="M0 318H520V324H0z" fill="#4a5ae6" />
    <ellipse cx="430" cy="322" rx="66" ry="9" fill="#111c78" />
    <g className="arm"><rect x="114" y="150" width="310" height="30" rx="6" fill="url(#stripe)" /><rect x="114" y="170" width="310" height="10" rx="5" fill="#14162b" opacity=".16" />
      <circle cx="130" cy="165" r="9" className="lamp" /></g>
    <rect x="392" y="120" width="76" height="200" rx="10" fill="#f4f5fb" /><path d="M444 120h14a10 10 0 0 1 10 10v180a10 10 0 0 1-10 10h-14z" fill="#cdd2ee" />
    <circle cx="424" cy="165" r="19" fill="#14162b" /><circle cx="424" cy="165" r="7" fill="#8f96c4" />
    <rect x="406" y="214" width="36" height="58" rx="6" fill="#14162b" /><circle cx="424" cy="230" r="8" className="red" /><circle cx="424" cy="255" r="8" className="green" />
    <rect x="380" y="312" width="100" height="12" rx="4" fill="#14162b" />
  </svg>;
}

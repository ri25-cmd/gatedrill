/** The gate itself. The arm lifts only when the server says this judge holds authority. */
export function Barrier({ open, busy }: { open: boolean; busy: boolean }) {
  return <svg className={`barrier ${open ? 'open' : ''} ${busy ? 'busy' : ''}`} viewBox="60 -70 440 394" role="img" aria-label={open ? 'The gate is open' : 'The gate is closed'}>
    <defs><pattern id="stripe" width="56" height="40" patternUnits="userSpaceOnUse" patternTransform="skewX(-28)"><rect width="56" height="40" fill="#fff" /><rect width="28" height="40" fill="#d0211c" /></pattern></defs>
    <ellipse cx="430" cy="322" rx="66" ry="9" fill="#0d0e0f" />
    <g className="arm"><rect x="114" y="150" width="310" height="30" rx="6" fill="url(#stripe)" /><rect x="114" y="170" width="310" height="10" rx="5" fill="#17191b" opacity=".16" />
      <circle cx="130" cy="165" r="9" className="lamp" /></g>
    <rect x="392" y="120" width="76" height="200" rx="3" fill="#f4f4f1" /><path d="M444 120h21a3 3 0 0 1 3 3v194a3 3 0 0 1-3 3h-21z" fill="#c9c9c3" />
    <circle cx="424" cy="165" r="19" fill="#17191b" /><circle cx="424" cy="165" r="7" fill="#9a9a94" />
    <rect x="406" y="214" width="36" height="58" rx="6" fill="#17191b" /><circle cx="424" cy="230" r="8" className="red" /><circle cx="424" cy="255" r="8" className="green" />
    <rect x="380" y="312" width="100" height="12" rx="4" fill="#17191b" />
  </svg>;
}

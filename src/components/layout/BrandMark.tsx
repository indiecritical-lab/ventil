/** The Ventil logo: a white coin sliced into pockets, on a green tile (same drawing as docs/logo.svg). */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 256 256" className={`shrink-0 ${className ?? ""}`} role="img" aria-label="Ventil">
      <rect width="256" height="256" rx="56" fill="#017363" />
      <g transform="translate(128 124) scale(0.68) translate(-128 -138)" fill="#fff">
        <path
          className="brand-slice"
          style={{ animationDelay: "0ms" }}
          d="M24 128.00 A104 104 0 0 1 100 27.84 L100 228.16 A104 104 0 0 1 24 128.00 Z"
        />
        <path
          className="brand-slice"
          style={{ animationDelay: "70ms" }}
          d="M112 45.24 A104 104 0 0 1 152 46.81 L152 249.19 A104 104 0 0 1 112 250.76 Z"
        />
        <path
          className="brand-slice"
          style={{ animationDelay: "140ms" }}
          d="M164 50.43 A104 104 0 0 1 196 69.31 L196 226.69 A104 104 0 0 1 164 245.57 Z"
        />
        <path
          className="brand-slice"
          style={{ animationDelay: "210ms" }}
          d="M208 81.55 A104 104 0 0 1 232 148.00 L232 148.00 A104 104 0 0 1 208 214.45 Z"
        />
      </g>
    </svg>
  );
}

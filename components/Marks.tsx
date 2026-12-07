/** The height-clearance road sign: two arrows and the gap you have to fit through. */
export function Logo() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7" />
      <path d="M9 6h14l-7 8zM9 26h14l-7-8z" fill="#ffcd00" />
    </svg>
  );
}

export function Warning() {
  return (
    <svg viewBox="0 0 44 44" aria-hidden="true">
      <rect x="7" y="7" width="30" height="30" rx="4" transform="rotate(45 22 22)" />
      <path d="M20 12h4l-.7 13h-2.6zM20 28h4v4h-4z" fill="#ffcd00" />
    </svg>
  );
}

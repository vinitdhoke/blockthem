export function buildLogoSVG(size = 38): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <rect x="1.5" y="1.5" width="5.5" height="5.5" rx="1.6" fill="#C8553D" />
    <rect x="9" y="9" width="5.5" height="5.5" rx="1.6" fill="#2A6F7B" />
    <rect x="1.5" y="9.8" width="6" height="2.6" rx="1.1" fill="#4A3425" />
    <rect x="9.8" y="1.5" width="2.6" height="6" rx="1.1" fill="#4A3425" />
  </svg>`;
}

// Iconos SVG en línea (sin fuentes ni dependencias externas).
const P = {
  surtidor: "<path d='M3 21h12V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v16Z'/><path d='M3 12h12'/><path d='M15 8h2.5L20 11v8a1.5 1.5 0 0 1-3 0v-2'/>",
  grafico: "<path d='M3 3v18h18'/><path d='m7 14 4-4 3 3 5-6'/>",
  euro: "<path d='M17 6a7 7 0 1 0 0 12'/><path d='M4 10h9'/><path d='M4 14h9'/>",
  calendario: "<rect x='3' y='5' width='18' height='16' rx='2'/><path d='M16 3v4M8 3v4M3 11h18'/>",
  gota: "<path d='M12 3s6 6.5 6 10.5a6 6 0 0 1-12 0C6 9.5 12 3 12 3Z'/>",
  ranking: "<path d='M4 20h4v-7H4zM10 20h4V4h-4zM16 20h4v-11h-4z'/>",
  reloj: "<circle cx='12' cy='12' r='9'/><path d='M12 7v5l3 2'/>",
  balanza: "<path d='M12 3v18M5 7h14'/><path d='m5 7-3 6a3 3 0 0 0 6 0Z'/><path d='m19 7-3 6a3 3 0 0 0 6 0Z'/>",
  lupa: "<circle cx='11' cy='11' r='7'/><path d='m20 20-3.5-3.5'/>",
  pin: "<path d='M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z'/><circle cx='12' cy='9.5' r='2.5'/>",
  estrella: "<path d='m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z'/>",
  ajustes: "<circle cx='12' cy='12' r='3'/><path d='M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z'/>",
  usuarios: "<path d='M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2'/><circle cx='9' cy='7' r='4'/><path d='M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8'/>",
  salir: "<path d='M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4'/><path d='m16 17 5-5-5-5'/><path d='M21 12H9'/>",
  panel: "<rect x='3' y='3' width='7' height='9' rx='1.5'/><rect x='14' y='3' width='7' height='5' rx='1.5'/><rect x='14' y='12' width='7' height='9' rx='1.5'/><rect x='3' y='16' width='7' height='5' rx='1.5'/>",
  coche: "<path d='M5 17h14v-5l-2-5H7l-2 5v5Z'/><path d='M5 12h14'/><circle cx='8' cy='17' r='2'/><circle cx='16' cy='17' r='2'/>",
  campana: "<path d='M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9'/><path d='M10.3 21a1.9 1.9 0 0 0 3.4 0'/>",
  candado: "<rect x='4' y='11' width='16' height='10' rx='2'/><path d='M8 11V7a4 4 0 0 1 8 0v4'/>",
  persona: "<circle cx='12' cy='8' r='4'/><path d='M4 21a8 8 0 0 1 16 0'/>",
  mas: "<path d='M12 5v14M5 12h14'/>",
  check: "<path d='M20 6 9 17l-5-5'/>",
  flecha: "<path d='M5 12h14'/><path d='m13 6 6 6-6 6'/>",
};

export function icon(name, size = 16, color = 'currentColor', cls = 'ico') {
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || "<circle cx='12' cy='12' r='9'/>"}</svg>`;
}

export const LOGO = `<span class="n-mark"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#06121f" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21h12V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v16Z"/><path d="M3 13h12"/><path d="M15 8h2.5L20 11v8a2 2 0 0 1-2 2h0a2 2 0 0 1-2-2v-2"/><path d="M18 6V3"/></svg></span>`;

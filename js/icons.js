// Ícones desenhados em canvas: marcadores por categoria, números da rota, nomes de
// distritos e setas. Nada aqui usa imagens do jogo.
export const PR = 2; // pixel ratio das imagens (nítidas em telas retina)
export const DISPLAY_FONT = '"Barlow Condensed", "Arial Narrow", "Roboto Condensed", sans-serif';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w); c.height = Math.ceil(h);
  return c;
}

function shapePath(ctx, shape, cx, cy, r) {
  ctx.beginPath();
  switch (shape) {
    case 'card': {
      const w = r * 1.35, h = r * 1.85, rad = r * 0.28;
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.2);
      ctx.roundRect(-w / 2, -h / 2, w, h, rad);
      ctx.restore();
      break;
    }
    case 'diamond':
      ctx.moveTo(cx, cy - r * 1.15); ctx.lineTo(cx + r * 1.15, cy); ctx.lineTo(cx, cy + r * 1.15); ctx.lineTo(cx - r * 1.15, cy); ctx.closePath();
      break;
    case 'triangle':
      ctx.moveTo(cx, cy - r * 1.15); ctx.lineTo(cx + r * 1.12, cy + r * 0.85); ctx.lineTo(cx - r * 1.12, cy + r * 0.85); ctx.closePath();
      break;
    case 'square':
      ctx.roundRect(cx - r * 0.92, cy - r * 0.92, r * 1.84, r * 1.84, r * 0.35);
      break;
    case 'star': {
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.55 : r * 1.2;
        const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath();
      break;
    }
    case 'hexagon':
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 6 + (i * Math.PI) / 3;
        const x = cx + Math.cos(a) * r * 1.08, y = cy + Math.sin(a) * r * 1.08;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath();
      break;
    default:
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
  }
}

/** Marcador de categoria. size = diâmetro em px CSS. */
export function categoryIcon(shape, color, size = 24, ratio = PR) {
  const pad = 5;
  const S = (size + pad * 2) * ratio;
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  ctx.scale(ratio, ratio);
  const cx = size / 2 + pad, cy = size / 2 + pad, r = size * 0.42;
  ctx.shadowColor = 'rgba(0,0,0,.55)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1;
  shapePath(ctx, shape, cx, cy, r);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  // detalhe interno
  ctx.fillStyle = 'rgba(255,255,255,.92)';
  if (shape === 'card') {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.2);
    ctx.beginPath(); ctx.moveTo(0, -r * 0.45); ctx.lineTo(r * 0.3, 0); ctx.lineTo(0, r * 0.45); ctx.lineTo(-r * 0.3, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
  } else {
    ctx.beginPath(); ctx.arc(cx, cy + (shape === 'triangle' ? r * 0.2 : 0), r * 0.26, 0, Math.PI * 2); ctx.fill();
  }
  return c;
}

export function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Marcador com o blip do jogo: círculo na cor da categoria e o ícone por cima. */
export function blipIcon(img, color, size = 26, ratio = PR) {
  const pad = 4;
  const S = (size + pad * 2) * ratio;
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  ctx.scale(ratio, ratio);
  const cx = size / 2 + pad, cy = size / 2 + pad, r = size / 2;
  ctx.shadowColor = 'rgba(0,0,0,.55)';
  ctx.shadowBlur = 3;
  ctx.shadowOffsetY = 1;
  ctx.beginPath(); ctx.arc(cx, cy, r - 1, 0, Math.PI * 2);
  ctx.fillStyle = color; ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.stroke();
  const g = size * 0.74;
  ctx.drawImage(img, cx - g / 2, cy - g / 2, g, g);
  return c;
}

/** Selo verde de "coletado". */
export function checkIcon(ratio = PR) {
  const s = 14;
  const c = canvas(s * ratio, s * ratio);
  const ctx = c.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.beginPath(); ctx.arc(s / 2, s / 2, s / 2 - 1, 0, Math.PI * 2);
  ctx.fillStyle = '#16a34a'; ctx.fill();
  ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(3.8, 7.2); ctx.lineTo(6.1, 9.4); ctx.lineTo(10.4, 4.8);
  ctx.lineWidth = 1.9; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
  return c;
}

/** Estrela rosa: item que está na "minha lista" da rota. */
export function pickIcon(ratio = PR) {
  const s = 14;
  const c = canvas(s * ratio, s * ratio);
  const ctx = c.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.beginPath(); ctx.arc(s / 2, s / 2, s / 2 - 1, 0, Math.PI * 2);
  ctx.fillStyle = '#ff4fa3'; ctx.fill();
  ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 1.75 : 4.1;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = s / 2 + r * Math.cos(a), y = s / 2 + 0.3 + r * Math.sin(a);
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.fill();
  return c;
}

const BADGE = {
  p: { bg: '#141021', fg: '#fff', border: '#ff4fa3' },
  c: { bg: '#ff4fa3', fg: '#fff', border: '#fff' },
  d: { bg: '#3b3f4a', fg: '#b8bcc6', border: '#6b7280' },
};

/** Número da parada na rota (state: p = pendente, c = atual, d = feita). */
export function numberBadge(n, state = 'p', ratio = PR) {
  const st = BADGE[state] || BADGE.p;
  const text = String(n);
  const h = 17, fs = 13;
  const m = canvas(1, 1).getContext('2d');
  m.font = `700 ${fs}px ${DISPLAY_FONT}`;
  const w = Math.max(h, Math.ceil(m.measureText(text).width) + 9);
  const c = canvas((w + 2) * ratio, (h + 2) * ratio);
  const ctx = c.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.beginPath(); ctx.roundRect(1, 1, w, h, h / 2);
  ctx.fillStyle = st.bg; ctx.fill();
  ctx.lineWidth = 1.5; ctx.strokeStyle = st.border; ctx.stroke();
  ctx.fillStyle = st.fg;
  ctx.font = `700 ${fs}px ${DISPLAY_FONT}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 1 + w / 2, 1 + h / 2 + 0.5);
  return c;
}

/** Nome de distrito (variant: 'onDark' = texto claro, 'onLight' = texto escuro). */
export function labelImage(text, imp, variant, ratio = PR) {
  const size = imp === 'major' ? 19 : imp === 'regional' ? 15 : 12.5;
  const spacing = imp === 'major' ? 2.2 : 1.2;
  const t = text.toUpperCase();
  const m = canvas(1, 1).getContext('2d');
  m.font = `700 ${size}px ${DISPLAY_FONT}`;
  let w = 0;
  for (const ch of t) w += m.measureText(ch).width + spacing;
  const pad = 4;
  const c = canvas((w + pad * 2) * ratio, (size + pad * 2) * ratio);
  const ctx = c.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.font = `700 ${size}px ${DISPLAY_FONT}`;
  ctx.textBaseline = 'middle';
  const dark = variant === 'onLight';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = dark ? 'rgba(255,255,255,.9)' : 'rgba(8,10,24,.78)';
  ctx.fillStyle = dark ? '#1f2433' : imp === 'major' ? '#fff' : 'rgba(255,255,255,.93)';
  let x = pad;
  for (const ch of t) {
    ctx.strokeText(ch, x, pad + size / 2);
    ctx.fillText(ch, x, pad + size / 2);
    x += m.measureText(ch).width + spacing;
  }
  return c;
}

/** Seta de direção da rota (aponta para +x). */
export function arrowIcon(ratio = PR) {
  const w = 12, h = 12;
  const c = canvas(w * ratio, h * ratio);
  const ctx = c.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.beginPath(); ctx.moveTo(3, 2.5); ctx.lineTo(9, 6); ctx.lineTo(3, 9.5);
  ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.stroke();
  ctx.lineWidth = 1.6; ctx.strokeStyle = '#fff'; ctx.stroke();
  return c;
}

export function toImageData(c) {
  return c.getContext('2d').getImageData(0, 0, c.width, c.height);
}

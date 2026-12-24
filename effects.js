/* Залипалки: все эффекты рисуются на canvas в зоне (x,y,w,h).
   draw(ctx, x, y, w, h, t, s, progress)
   t — время в секундах (уже умножено на скорость снаружи частично),
   s — настройки {count, speed, size, color1, color2, bg},
   progress — 0..1 прогресс ролика. */
(function () {
  'use strict';

  function hexRgb(hex) {
    const n = parseInt(hex.replace('#', ''), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgba(hex, a) {
    const c = hexRgb(hex);
    return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  }
  function mix(h1, h2, k) {
    const a = hexRgb(h1), b = hexRgb(h2);
    return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(',')})`;
  }
  // детерминированный псевдо-рандом по индексу, чтобы частицы не прыгали между кадрами
  function rnd(i, salt) {
    let x = Math.sin(i * 127.1 + (salt || 0) * 311.7) * 43758.5453;
    return x - Math.floor(x);
  }
  function zoneBg(ctx, x, y, w, h, s) {
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, s.bg);
    g.addColorStop(1, mix(s.bg, s.color2, 0.18));
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  }

  /* 1. Падающие шарики с отскоком */
  function balls(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const n = Math.round(s.count);
    for (let i = 0; i < n; i++) {
      const r = (14 + rnd(i, 1) * 34) * s.size;
      const period = 2.2 + rnd(i, 2) * 2.4;
      const ph = ((t / period) + rnd(i, 3)) % 1;
      // парабола отскока: вниз-вверх
      const bounce = 1 - Math.pow(Math.abs(ph * 2 - 1), 1.6);
      const bx = x + rnd(i, 4) * w + Math.sin(t * 0.7 + i) * 14 * s.size;
      const by = y + r + bounce * (h - r * 2.2);
      const squash = bounce > 0.97 ? 0.78 : 1;
      const col = mix(s.color1, s.color2, rnd(i, 5));
      const g = ctx.createRadialGradient(bx - r * 0.35, by - r * 0.4, r * 0.15, bx, by, r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.35, col);
      g.addColorStop(1, rgba(s.color1, 0.9));
      ctx.save();
      ctx.translate(bx, by);
      ctx.scale(1 / squash, squash);
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = g; ctx.fill();
      ctx.restore();
      // тень
      ctx.beginPath();
      ctx.ellipse(bx, y + h - 8, r * (0.5 + bounce * 0.5), 7 * s.size, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fill();
    }
  }

  /* 2. Спираль / гипно-круги */
  function spiral(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const cx = x + w / 2, cy = y + h / 2;
    const maxR = Math.hypot(w, h) / 2;
    const arms = Math.max(2, Math.round(s.count / 10));
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    for (let a = 0; a < arms; a++) {
      ctx.beginPath();
      for (let k = 0; k <= 140; k++) {
        const p = k / 140;
        const ang = a * (Math.PI * 2 / arms) + p * Math.PI * 7 - t * 1.6;
        const r = p * maxR;
        const px = cx + Math.cos(ang) * r, py = cy + Math.sin(ang) * r;
        k === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      }
      ctx.strokeStyle = mix(s.color1, s.color2, a / arms);
      ctx.lineWidth = 16 * s.size;
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.9;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // пульсирующие кольца поверх
    for (let i = 0; i < 5; i++) {
      const p = ((t * 0.35) + i / 5) % 1;
      ctx.beginPath();
      ctx.arc(cx, cy, p * maxR * 0.75, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(i % 2 ? s.color1 : s.color2, (1 - p) * 0.55);
      ctx.lineWidth = 5 * s.size;
      ctx.stroke();
    }
    ctx.restore();
  }

  /* 3. Переливающаяся жидкость / волны */
  function waves(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const layers = Math.max(3, Math.min(9, Math.round(s.count / 8)));
    for (let L = 0; L < layers; L++) {
      const k = L / (layers - 1 || 1);
      const baseY = y + h * (0.22 + k * 0.72);
      const amp = (26 + L * 9) * s.size;
      ctx.beginPath();
      ctx.moveTo(x, y + h);
      for (let px = 0; px <= w; px += 12) {
        const py = baseY
          + Math.sin(px * 0.008 + t * (1.1 + L * 0.22) + L * 1.7) * amp
          + Math.sin(px * 0.021 - t * 1.7 + L) * amp * 0.35;
        ctx.lineTo(x + px, py);
      }
      ctx.lineTo(x + w, y + h);
      ctx.closePath();
      ctx.fillStyle = rgba(L % 2 ? s.color2 : s.color1, 0.32 + k * 0.55);
      ctx.fill();
    }
    // пузырьки
    const n = Math.round(s.count * 0.8);
    for (let i = 0; i < n; i++) {
      const r = (4 + rnd(i, 11) * 13) * s.size;
      const speed = 0.05 + rnd(i, 12) * 0.1;
      const p = ((t * speed) + rnd(i, 13)) % 1;
      const bx = x + rnd(i, 14) * w + Math.sin(t * 2 + i * 2.3) * 12;
      const by = y + h - p * h;
      ctx.beginPath(); ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath(); ctx.arc(bx - r * 0.3, by - r * 0.3, r * 0.25, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fill();
    }
  }

  /* 4. Шарик по лестнице с нотами */
  function stairs(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const steps = Math.max(5, Math.min(16, Math.round(s.count / 5)));
    const sw = w / steps, sh = (h * 0.78) / steps;
    const topY = y + h * 0.1;
    for (let i = 0; i < steps; i++) {
      const sx = x + i * sw, sy = topY + i * sh;
      ctx.fillStyle = mix(s.color2, s.color1, i / steps);
      ctx.globalAlpha = 0.9;
      roundRect(ctx, sx + 3, sy, sw - 6, 20 * s.size, 8);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // шарик катится/прыгает по ступеням, цикл слева направо
    const cycle = steps * 0.42;
    const p = (t % cycle) / cycle;
    const pos = p * steps;
    const idx = Math.min(steps - 1, Math.floor(pos));
    const frac = pos - idx;
    const r = 30 * s.size;
    const bx = x + (idx + frac) * sw + sw / 2;
    const stepY = topY + idx * sh;
    const hop = Math.sin(frac * Math.PI) * sh * 1.15;
    const by = stepY - r - hop + 6;
    const g = ctx.createRadialGradient(bx - r * 0.35, by - r * 0.4, r * 0.15, bx, by, r);
    g.addColorStop(0, '#fff'); g.addColorStop(0.4, s.color1); g.addColorStop(1, s.color2);
    ctx.beginPath(); ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fillStyle = g; ctx.fill();
    // ноты при приземлении на ступень
    ctx.font = `bold ${Math.round(44 * s.size)}px Arial`;
    ctx.textAlign = 'center';
    for (let i = 0; i < steps; i++) {
      const since = (pos - i);
      if (since > 0 && since < 1.6) {
        const a = 1 - since / 1.6;
        ctx.fillStyle = rgba(s.color2, a);
        ctx.fillText(i % 2 ? '♪' : '♫', x + i * sw + sw / 2, topY + i * sh - 50 * s.size - since * 46);
      }
    }
  }

  /* 5. Фрактал / калейдоскоп узоров */
  function fractal(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const cx = x + w / 2, cy = y + h / 2;
    const sectors = Math.max(4, Math.min(16, Math.round(s.count / 5)));
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.translate(cx, cy);
    for (let i = 0; i < sectors; i++) {
      ctx.save();
      ctx.rotate((i / sectors) * Math.PI * 2 + t * 0.18);
      if (i % 2) ctx.scale(1, -1);
      for (let k = 0; k < 7; k++) {
        const d = 40 + k * 62 * s.size;
        const px = d + Math.sin(t * 1.3 + k * 1.4) * 26;
        const py = Math.sin(t * 0.9 + k * 2.1) * 60 * s.size;
        const r = (30 - k * 2.6) * s.size * (1 + Math.sin(t * 2 + k) * 0.18);
        ctx.beginPath(); ctx.arc(px, py, Math.max(4, r), 0, Math.PI * 2);
        ctx.fillStyle = rgba(k % 2 ? s.color1 : s.color2, 0.75);
        ctx.fill();
        ctx.beginPath(); ctx.arc(px, py, Math.max(3, r * 0.45), 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill();
      }
      ctx.restore();
    }
    ctx.beginPath(); ctx.arc(0, 0, 34 * s.size * (1 + Math.sin(t * 3) * 0.12), 0, Math.PI * 2);
    ctx.fillStyle = s.color1; ctx.fill();
    ctx.restore();
  }

  /* 6. Песок / частицы */
  function sand(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const n = Math.round(s.count * 4);
    for (let i = 0; i < n; i++) {
      const fallSpeed = 0.1 + rnd(i, 21) * 0.28;
      const p = ((t * fallSpeed) + rnd(i, 22)) % 1;
      const sway = Math.sin(t * (1 + rnd(i, 23)) + i) * 30 * s.size;
      const px = x + rnd(i, 24) * w + sway;
      const py = y + p * h;
      const r = (2.5 + rnd(i, 25) * 6) * s.size;
      ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = rgba(rnd(i, 26) > 0.5 ? s.color1 : s.color2, 0.55 + rnd(i, 27) * 0.45);
      ctx.fill();
    }
    // холмик песка внизу, дышит волной
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    for (let px = 0; px <= w; px += 14) {
      ctx.lineTo(x + px, y + h - 46 * s.size - Math.sin(px * 0.006 + t * 1.4) * 22 * s.size);
    }
    ctx.lineTo(x + w, y + h); ctx.closePath();
    ctx.fillStyle = rgba(s.color1, 0.5); ctx.fill();
  }

  /* 7. Слайсер: нож режет предметы */
  function slicer(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const items = Math.max(3, Math.min(10, Math.round(s.count / 8)));
    const emojis = ['🍉', '🍎', '🍋', '🥑', '🍓', '🍊', '🥝', '🍍', '🍑', '🍇'];
    const cycle = 1.15;
    for (let i = 0; i < items; i++) {
      const local = (t + i * (cycle / items) * 2.2) % (cycle * 2.2);
      const p = local / (cycle * 2.2);
      const ix = x + w * (0.16 + 0.68 * ((i * 0.37) % 1));
      const size = 92 * s.size;
      ctx.font = `${Math.round(size)}px Arial`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (p < 0.45) {
        // предмет падает на доску
        const fall = p / 0.45;
        const iy = y + h * 0.16 + fall * fall * h * 0.52;
        ctx.fillText(emojis[i % emojis.length], ix, iy);
      } else {
        // разрезан: две половинки разлетаются
        const q = (p - 0.45) / 0.55;
        const iy = y + h * 0.68 + q * q * h * 0.24;
        ctx.save();
        ctx.globalAlpha = 1 - q * 0.7;
        ctx.translate(ix - q * 90 * s.size, iy);
        ctx.rotate(-q * 0.9);
        ctx.fillText(emojis[i % emojis.length], 0, 0);
        ctx.restore();
        ctx.save();
        ctx.globalAlpha = 1 - q * 0.7;
        ctx.translate(ix + q * 90 * s.size, iy);
        ctx.rotate(q * 0.9);
        ctx.fillText(emojis[(i + 3) % emojis.length], 0, 0);
        ctx.restore();
        ctx.globalAlpha = 1;
      }
    }
    // доска
    ctx.fillStyle = mix(s.color2, '#8a5a2b', 0.55);
    roundRect(ctx, x + w * 0.07, y + h * 0.76, w * 0.86, 30 * s.size, 12);
    ctx.fill();
    // нож рубит сверху вниз
    const chop = Math.abs(Math.sin(t * Math.PI / cycle));
    const kx = x + w / 2, ky = y + h * 0.14 + chop * h * 0.42;
    ctx.save();
    ctx.translate(kx, ky);
    ctx.rotate(-0.5 + chop * 0.35);
    ctx.fillStyle = '#e8edf7';
    ctx.beginPath();
    ctx.moveTo(-150 * s.size, 0);
    ctx.lineTo(90 * s.size, -16 * s.size);
    ctx.quadraticCurveTo(150 * s.size, 4 * s.size, 90 * s.size, 22 * s.size);
    ctx.lineTo(-150 * s.size, 26 * s.size);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = s.color1;
    roundRect(ctx, -238 * s.size, -4 * s.size, 92 * s.size, 34 * s.size, 14 * s.size);
    ctx.fill();
    ctx.restore();
    ctx.textBaseline = 'alphabetic';
  }

  /* 8. Прогресс-бар + счётчик */
  function progressFx(ctx, x, y, w, h, t, s, progress) {
    zoneBg(ctx, x, y, w, h, s);
    const p = Math.max(0, Math.min(1, progress || 0));
    const cx = x + w / 2;
    // большое кольцо
    const R = Math.min(w, h) * 0.34 * s.size;
    const cy = y + h * 0.44;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 30 * s.size; ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2);
    const g = ctx.createLinearGradient(cx - R, cy, cx + R, cy);
    g.addColorStop(0, s.color1); g.addColorStop(1, s.color2);
    ctx.strokeStyle = g;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = `800 ${Math.round(R * 0.72)}px Arial`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(Math.round(p * 100) + '%', cx, cy);
    // полоска внизу
    const bw = w * 0.84, bx = x + (w - bw) / 2, by = y + h * 0.86;
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    roundRect(ctx, bx, by, bw, 26 * s.size, 13 * s.size); ctx.fill();
    ctx.fillStyle = g;
    if (p > 0.01) { roundRect(ctx, bx, by, bw * p, 26 * s.size, 13 * s.size); ctx.fill(); }
    // бегущие точки
    const n = Math.round(s.count);
    for (let i = 0; i < n; i++) {
      const px = x + ((rnd(i, 31) + t * 0.03 * (0.5 + rnd(i, 32))) % 1) * w;
      const py = y + rnd(i, 33) * h;
      ctx.beginPath(); ctx.arc(px, py, 4 * s.size, 0, Math.PI * 2);
      ctx.fillStyle = rgba(i % 2 ? s.color1 : s.color2, 0.5); ctx.fill();
    }
    ctx.textBaseline = 'alphabetic';
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  window.FX = {
    list: [
      { id: 'balls',    name: 'Шарики',        icon: '🟠', draw: balls },
      { id: 'spiral',   name: 'Спираль',       icon: '🌀', draw: spiral },
      { id: 'waves',    name: 'Жидкость',      icon: '🌊', draw: waves },
      { id: 'stairs',   name: 'Лестница ♪',    icon: '🎹', draw: stairs },
      { id: 'fractal',  name: 'Калейдоскоп',   icon: '🔮', draw: fractal },
      { id: 'sand',     name: 'Песок',         icon: '✨', draw: sand },
      { id: 'slicer',   name: 'Слайсер',       icon: '🔪', draw: slicer },
      { id: 'progress', name: 'Прогресс %',    icon: '⏳', draw: progressFx },
    ],
    draw(id, ctx, x, y, w, h, t, s, progress) {
      const fx = this.list.find(f => f.id === id) || this.list[0];
      ctx.save();
      ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      fx.draw(ctx, x, y, w, h, t, s, progress);
      ctx.restore();
    },
  };
})();

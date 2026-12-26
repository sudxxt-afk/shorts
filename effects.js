/* Мультяшные physics-залипалки в стиле TikTok:
   побег из колец, удвоение шариков, столкновения, разрушение, закрашивание и т.д.
   draw(ctx, x, y, w, h, t, s, progress)
   t — время в секундах (скорость уже применена снаружи),
   s — {count, speed, size, color1, color2, bg}, progress — 0..1.
   Эффекты с состоянием: физика шагает по dt между кадрами, сброс при смене
   настроек/размера зоны или откате времени. */
(function () {
  'use strict';

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, k) => a + (b - a) * k;

  function hexRgb(hex) {
    const n = parseInt(String(hex || '#000000').replace('#', ''), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgba(hex, a) {
    const c = hexRgb(hex);
    return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  }
  function hexHue(hex) {
    const [r, g, b] = hexRgb(hex).map(v => v / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (!d) return 0;
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  }
  const hslCache = new Map();
  function hsl(h, s, l, a) {
    // квантуем и кэшируем: эффекты просят тысячи цветов на кадр, а каждая
    // новая строка — мусор для GC и микропаузы на слабом железе
    const hh = Math.round(((h % 360) + 360) % 360);
    const ss = Math.round(s), ll = Math.round(l);
    const aa = a === undefined ? 20 : Math.round(Math.max(0, Math.min(1, a)) * 20);
    const key = ((hh * 128 + ss) * 128 + ll) * 32 + aa;
    let v = hslCache.get(key);
    if (v === undefined) {
      if (hslCache.size > 6000) hslCache.clear();
      v = `hsla(${hh},${ss}%,${ll}%,${aa / 20})`;
      hslCache.set(key, v);
    }
    return v;
  }
  function angDiff(a, b) {
    let d = (a - b) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return d;
  }
  function mulberry(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------- производительность ----------
     Предпросмотр рисуется в уменьшенном разрешении и с урезанным glow/
     частицами/трейлами, экспорт — в полном качестве. Приложение выставляет
     режим через FX.setPerf(); значения по умолчанию = экспортные. */
  const PERF = { glowScale: 1, particleCap: 700, particleScale: 1, trailMax: 20, ballScale: 1, detail: 1 };
  function setPerf(p) {
    if (!p) { Object.assign(PERF, { glowScale: 1, particleCap: 700, particleScale: 1, trailMax: 20, ballScale: 1, detail: 1 }); return; }
    if (p.glowScale !== undefined) PERF.glowScale = p.glowScale;
    if (p.particleCap !== undefined) PERF.particleCap = p.particleCap;
    if (p.particleScale !== undefined) PERF.particleScale = p.particleScale;
    if (p.trailMax !== undefined) PERF.trailMax = p.trailMax;
    if (p.ballScale !== undefined) PERF.ballScale = p.ballScale;
    if (p.detail !== undefined) PERF.detail = p.detail;
  }
  // shadowBlur — самая дорогая операция растеризации: в Chromium она часто
  // программная и на слабом ноутбуке один кадр с сотнями теней вешает вкладку.
  // Поэтому тени живут только в экспортном качестве (glowScale >= 1), в
  // предпросмотре свечение дают спрайты шариков и широкие прозрачные линии.
  function shadowVal(v) { return PERF.glowScale >= 1 ? v : 0; }

  // Звуковые события: приложение подписывается через FX.onSound.
  function emit(type, pitch) {
    try { if (window.FX && window.FX.onSound) window.FX.onSound(type, pitch); } catch (e) {}
  }

  /* ---------- состояние эффектов ---------- */
  const states = {};
  function getState(id, w, h, s, t, init) {
    const key = [Math.round(w), Math.round(h), Math.round(s.count), Math.round(s.multiplier || 0), Math.round(s.size * 20)].join('|');
    let st = states[id];
    if (!st || st.key !== key || t < st.lastT - 0.001) {
      st = init(w, h, s);
      st.key = key;
      st.lastT = t;
      st.parts = st.parts || [];
      st.rand = st.rand || mulberry(1234567 + id.length * 99991);
      activeState = states[id] = st;
      return [st, 0];
    }
    activeState = st;
    const dt = clamp(t - st.lastT, 0, 0.05);
    st.lastT = t;
    return [st, dt];
  }

  /* ---------- общие рисовалки ---------- */
  // Фон зоны кэшируется в офскрин: градиент + ~280 точек сетки каждый кадр
  // были заметной статьёй расхода. При мутации палитры цвет ползёт плавно,
  // поэтому кэш обновляем не чаще раза в 250 мс — глазу незаметно.
  let zoneBgCache = null;
  function zoneBg(ctx, x, y, w, h, s) {
    const now = performance.now();
    // кэш в разрешении предпросмотра, а не логическом: иначе даунскейл
    // полноразмерной картинки каждый кадр съедает выигрыш
    const sc = Math.round(clamp(Math.abs(ctx.getTransform().a) || 1, 0.25, 1) * 20) / 20;
    const c = zoneBgCache;
    if (!c || c.w !== w || c.h !== h || c.sc !== sc || (c.bg !== s.bg && now - c.at > 250)) {
      // переиспользуем тот же канвас: мутации палитры обновляют фон каждые
      // 250 мс, и новые канвасы на каждый апдейт — лишняя нагрузка на GC/GPU
      const cv = (c && c.cv) || document.createElement('canvas');
      const cw = Math.max(2, Math.round(w * sc)), ch = Math.max(2, Math.round(h * sc));
      if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
      const g2 = cv.getContext('2d');
      g2.setTransform(sc, 0, 0, sc, 0, 0);
      const g = g2.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, Math.max(w, h) * 0.75);
      g.addColorStop(0, s.bg);
      g.addColorStop(0.55, '#05050c');
      g.addColorStop(1, '#000000');
      g2.fillStyle = g;
      g2.fillRect(0, 0, w, h);
      g2.fillStyle = 'rgba(255,255,255,0.05)';
      const step = 54;
      for (let px = step / 2; px < w; px += step) {
        for (let py = step / 2; py < h; py += step) {
          g2.beginPath(); g2.arc(px, py, 2.2, 0, TAU); g2.fill();
        }
      }
      zoneBgCache = { cv, w, h, sc, bg: s.bg, at: now };
    }
    ctx.drawImage(zoneBgCache.cv, x, y, w, h);
  }


  function bigCounter(ctx, cx, cy, text, color, size) {
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `900 ${size || 120}px Arial, sans-serif`;
    if (PERF.glowScale >= 1) { ctx.shadowColor = color; ctx.shadowBlur = 34; }
    else { ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.strokeText(text, cx, cy); }
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.92;
    ctx.fillText(text, cx, cy);
    ctx.restore();
  }

  const partPool = [];
  function burst(st, px, py, hue, n, power) {
    n = Math.max(1, Math.round(n * PERF.particleScale));
    for (let i = 0; i < n; i++) {
      const a = st.rand() * TAU;
      const v = (0.25 + st.rand() * 0.95) * (power || 380);
      const p = partPool.pop() || {};
      p.x = px; p.y = py;
      p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v - 90;
      p.life = 0.55 + st.rand() * 0.65; p.age = 0;
      p.r = 3 + st.rand() * 7;
      p.hue = hue + (st.rand() - 0.5) * 70;
      p.rect = st.rand() > 0.55;
      p.rot = st.rand() * TAU; p.vr = (st.rand() - 0.5) * 16;
      st.parts.push(p);
    }
    if (st.parts.length > PERF.particleCap) {
      const drop = st.parts.splice(0, st.parts.length - PERF.particleCap);
      for (const p of drop) if (partPool.length < 900) partPool.push(p);
    }
  }
  // точка трейла без аллокации: переиспользуем самую старую
  function pushTrail(b, px, py) {
    if (PERF.trailMax <= 0) { if (b.trail.length) b.trail.length = 0; return; }
    if (b.trail.length >= PERF.trailMax) {
      const p = b.trail.shift();
      p.x = px; p.y = py;
      b.trail.push(p);
    } else {
      b.trail.push({ x: px, y: py });
    }
  }

  function drawParts(ctx, st, dt) {
    for (let i = st.parts.length - 1; i >= 0; i--) {
      const p = st.parts[i];
      p.age += dt;
      if (p.age >= p.life) {
        st.parts.splice(i, 1);
        if (partPool.length < 900) partPool.push(p);
        continue;
      }
      p.vy += 780 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.rot += p.vr * dt;
      const a = 1 - p.age / p.life;
      ctx.save();
      ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillStyle = hsl(p.hue, 100, 64, a);
      ctx.shadowColor = hsl(p.hue, 100, 60, a); ctx.shadowBlur = shadowVal(10);
      if (p.rect) ctx.fillRect(-p.r, -p.r * 0.45, p.r * 2, p.r * 0.9);
      else { ctx.beginPath(); ctx.arc(0, 0, p.r * 0.72, 0, TAU); ctx.fill(); }
      ctx.restore();
    }
  }

  function makeBall(px, py, vx, vy, r, hue) {
    return { x: px, y: py, vx, vy, r, hue, trail: [], squash: 0, squashAng: 0, cool: 0, flash: 0, age: 0, alpha: 1, fading: 0 };
  }

  function stepBall(b, dt, gravity) {
    b.age += dt;
    if (b.fading > 0) {
      b.fading += dt;
      b.alpha = clamp(1 - b.fading / 0.65, 0, 1);
    } else if (b.alpha < 1) {
      b.alpha = clamp(b.alpha + dt * 2.2, 0, 1); // мягкое появление
    }
    b.vy += (gravity || 0) * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.cool = Math.max(0, b.cool - dt);
    b.squash = Math.max(0, b.squash - dt * 7);
    b.flash = Math.max(0, b.flash - dt * 5);
    pushTrail(b, b.x, b.y);
  }

  // Спрайт шарика кэшируется по оттенку: градиент + блик + мягкое свечение
  // запечены в картинку. Раньше на каждый шарик каждый кадр создавался
  // radial-градиент и рисовался shadowBlur — главный пожиратель в эффектах
  // с десятками шариков.
  const ballSprites = new Map();
  function ballSprite(hue) {
    const key = Math.round(((hue % 360) + 360) % 360 / 6); // бакеты по 6 градусов
    let cv = ballSprites.get(key);
    if (cv) return cv;
    const h = key * 6, S = 160, c = S / 2, R = 52; // R — радиус тела, остальное свечение
    cv = document.createElement('canvas'); cv.width = S; cv.height = S;
    const g2 = cv.getContext('2d');
    const glow = g2.createRadialGradient(c, c, R * 0.7, c, c, c);
    glow.addColorStop(0, hsl(h, 100, 62, 0.55));
    glow.addColorStop(0.55, hsl(h, 100, 58, 0.18));
    glow.addColorStop(1, hsl(h, 100, 55, 0));
    g2.fillStyle = glow; g2.fillRect(0, 0, S, S);
    const body = g2.createRadialGradient(c - R * 0.38, c - R * 0.42, R * 0.12, c, c, R);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.32, hsl(h, 100, 72));
    body.addColorStop(1, hsl(h, 96, 48));
    g2.beginPath(); g2.arc(c, c, R, 0, TAU); g2.fillStyle = body; g2.fill();
    g2.beginPath(); g2.arc(c - R * 0.36, c - R * 0.42, R * 0.2, 0, TAU);
    g2.fillStyle = 'rgba(255,255,255,0.95)'; g2.fill();
    if (ballSprites.size > 80) ballSprites.clear();
    ballSprites.set(key, cv);
    return cv;
  }

  function drawSpriteBall(ctx, px, py, r, hue) {
    if (PERF.glowScale >= 1) {
      const d = r * 160 / 52;
      ctx.drawImage(ballSprite(hue), px - d / 2, py - d / 2, d, d);
    } else {
      const body = r * 2.7;
      ctx.drawImage(ballSprite(hue), 18, 18, 124, 124, px - body / 2, py - body / 2, body, body);
    }
  }

  function drawBall(ctx, b, withTrail) {
    const alpha = b.alpha === undefined ? 1 : b.alpha;
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (withTrail !== false && b.trail.length > 2) {
      const step = PERF.trailMax > 12 ? 1 : 2; // в предпросмотре точки реже
      for (let i = 0; i < b.trail.length; i += step) {
        const p = b.trail[i];
        const k = i / b.trail.length;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1.5, b.r * 0.62 * k), 0, TAU);
        ctx.fillStyle = hsl(b.hue + (1 - k) * 90, 100, 62, k * 0.34);
        ctx.fill();
      }
    }
    const sq = b.squash * 0.34;
    ctx.translate(b.x, b.y);
    ctx.rotate(b.squashAng);
    ctx.scale(1 - sq, 1 + sq * 0.72);
    // спрайт 160px, тело радиусом 52: масштаб под радиус шарика
    if (PERF.glowScale >= 1) {
      const d = b.r * 160 / 52;
      ctx.drawImage(ballSprite(b.hue), -d / 2, -d / 2, d, d);
    } else {
      // предпросмотр: спрайт обрезан по телу с небольшим ореолом —
      // полное свечение на сотне шариков даёт огромный overdraw
      const body = b.r * 2.7;
      ctx.drawImage(ballSprite(b.hue), 18, 18, 124, 124, -body / 2, -body / 2, body, body);
    }
    if (b.flash > 0.03) {
      ctx.beginPath(); ctx.arc(0, 0, b.r, 0, TAU);
      ctx.fillStyle = `rgba(255,255,255,${(b.flash * 0.45).toFixed(3)})`; ctx.fill();
    }
    ctx.restore();
  }

  // Мягкий лимит шариков: при переполнении самые старые растворяются,
  // поток рождений не останавливается никогда.
  function recycleBalls(st, cap, dt) {
    cap = Math.max(14, Math.round(cap * PERF.ballScale));
    // filter+sort по всем шарикам каждый кадр — аллокации и O(n log n) ради
    // редкого события; проверяем переполнение 4 раза в секунду
    st.recycleT = (st.recycleT || 0) - (dt || 0.033);
    if (st.recycleT <= 0) {
      st.recycleT = 0.25;
      let alive = 0;
      for (const b of st.balls) if (!b.fading) alive++;
      if (alive > cap) {
        let excess = alive - cap;
        // самые старые — в начале массива: растворяем с начала, без сортировки
        for (const b of st.balls) {
          if (excess <= 0) break;
          if (!b.fading) { b.fading = 0.0001; excess--; }
        }
      }
    }
    for (let i = st.balls.length - 1; i >= 0; i--) {
      if (st.balls[i].fading > 0.7) st.balls.splice(i, 1);
    }
  }

  // Кольцо с прорезью. gapAng — центр прорези, gapHalf — полуширина в радианах.
  function drawRing(ctx, cx, cy, R, gapAng, gapHalf, width, color, glow) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, gapAng + gapHalf, gapAng - gapHalf + TAU);
    ctx.lineCap = 'round';
    if (glow && PERF.glowScale >= 1) {
      ctx.strokeStyle = color; ctx.lineWidth = width;
      ctx.shadowColor = color; ctx.shadowBlur = glow;
      ctx.stroke();
    } else {
      if (glow) { // дешёвое свечение: широкая прозрачная линия под основной
        ctx.strokeStyle = color; ctx.lineWidth = width * 2.6;
        ctx.globalAlpha = 0.16; ctx.stroke(); ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, R, gapAng + gapHalf, gapAng - gapHalf + TAU);
      }
      ctx.strokeStyle = color; ctx.lineWidth = width;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Столкновение шарика с внутренней стенкой кольца.
  // Возвращает 'escape' если вылетел через прорезь, 'bounce' при отскоке, null если внутри.
  function collideRing(st, b, cx, cy, R, gapAng, gapHalf, restitution) {
    const dx = b.x - cx, dy = b.y - cy;
    const dist = Math.hypot(dx, dy) || 0.0001;
    if (dist + b.r < R) return null;
    const nx = dx / dist, ny = dy / dist;
    const ang = Math.atan2(dy, dx);
    const radialVel = b.vx * nx + b.vy * ny;
    if (gapHalf > 0 && Math.abs(angDiff(ang, gapAng)) < gapHalf && radialVel > 0) {
      emit('escape', (b.hue % 360) / 360);
      return 'escape';
    }
    // вернуть внутрь и отразить скорость
    b.x = cx + nx * (R - b.r);
    b.y = cy + ny * (R - b.r);
    if (radialVel > 0) {
      const rest = restitution === undefined ? 0.94 : restitution;
      b.vx -= (1 + rest) * radialVel * nx;
      b.vy -= (1 + rest) * radialVel * ny;
      b.squash = 1;
      b.squashAng = ang;
      b.flash = 1;
      if (st) burst(st, cx + nx * R, cy + ny * R, b.hue, 5, 210);
      emit('bounce', (b.hue % 360) / 360);
      return 'bounce';
    }
    return null;
  }

  function keepSpeed(b, min, max) {
    const v = Math.hypot(b.vx, b.vy) || 0.0001;
    if (v < min) { b.vx *= min / v; b.vy *= min / v; }
    else if (v > max) { b.vx *= max / v; b.vy *= max / v; }
  }

  /* ================= 1. Побег из колец ================= */
  function ringEscape(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const cx = x + w / 2, cy = y + h * 0.52;
    const [st, dt] = getState('ringEscape', w, h, s, t, () => {
      const rand = mulberry(424242);
      const batch = clamp(Math.round(s.count), 8, 120);
      return {
        rand, batch, rings: [], base: 0, current: 0, escaped: 0, shift: 0,
        ball: makeBall(cx - 40, cy - 60, 330, -160, 20 * s.size, 330),
      };
    });
    const R0 = Math.min(w, h) * 0.235;      // радиус текущего кольца (камера)
    const spacing = 21;
    const visible = Math.floor((Math.min(w, h) * 0.44 - R0) / spacing);
    // Кольца генерируются бесконечно по мере побега: снаружи всегда есть новые.
    const ringAt = idx => {
      while (st.base + st.rings.length <= idx) {
        const i = st.base + st.rings.length;
        st.rings.push({
          gap: st.rand() * TAU,
          speed: (0.65 + st.rand() * 1.05) * (i % 2 ? -1 : 1),
          hue: (i * 37) % 360,
        });
      }
      return st.rings[idx - st.base];
    };
    ringAt(st.current + visible + 2);
    // старые кольца выбрасываем, чтобы за 10 минут массив не рос
    if (st.current - st.base > 160) {
      const drop = st.current - st.base - 8;
      st.rings.splice(0, drop);
      st.base += drop;
    }

    if (dt > 0) {
      st.rings.forEach(r => { r.gap += r.speed * dt * (1 + .6*s.stage); });
      const cur = ringAt(st.current);
      if (cur) {
        const ba = Math.atan2(st.ball.y - cy, st.ball.x - cx);
        cur.gap += clamp(angDiff(ba, cur.gap), -1.45 * dt, 1.45 * dt);
      }
      st.shift = Math.max(0, st.shift - dt * 2.6);
      const sub = 3, sdt = dt / sub;
      for (let k = 0; k < sub; k++) {
        stepBall(st.ball, sdt, 880);
        keepSpeed(st.ball, 440, 860);
        const ring = ringAt(st.current);
        const gapHalf = Math.atan2(st.ball.r * 4.2, R0);
        const res = collideRing(st, st.ball, cx, cy, R0, ring.gap, gapHalf, 0.95);
        if (res === 'escape') {
          burst(st, st.ball.x, st.ball.y, ring.hue, 46, 520);
          st.escaped++;
          st.current++;
          st.shift = 1;
          st.ball.hue = (st.ball.hue + 47) % 360;
          if (st.escaped % st.batch === 0) burst(st, cx, cy, 50, 90, 680);
          // шарик теперь внутри следующего кольца того же экранного радиуса:
          // подтянуть его к центру, сохранив направление полёта
          const dx = st.ball.x - cx, dy = st.ball.y - cy;
          const d = Math.hypot(dx, dy) || 1;
          const target = R0 - st.ball.r - 6;
          st.ball.x = cx + dx / d * target;
          st.ball.y = cy + dy / d * target;
        }
      }
    }

    // кольца: текущее + следующие, с анимацией сдвига камеры
    for (let i = visible; i >= 0; i--) {
      const idx = st.current + i;
      const ring = ringAt(idx);
      const R = R0 + (i + st.shift) * spacing;
      const gapHalf = Math.atan2(st.ball.r * 4.2, R);
      const alpha = i === 0 ? 1 : clamp(1 - i / (visible + 1), 0.25, 0.9);
      drawRing(ctx, cx, cy, R, ring.gap, gapHalf, i === 0 ? 11 : 8,
        hsl(ring.hue, 100, 62, alpha), i === 0 ? 22 : 10);
    }
    drawBall(ctx, st.ball);
    drawParts(ctx, st, dt);
    if (!s.story) bigCounter(ctx, cx, y + h - 62, String(st.escaped), '#ffffff', 58);
  }

  /* ================= 2. Удвоение ×2 на кольце ================= */
  function doubler(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const cx = x + w / 2, cy = y + h * 0.52;
    const R = Math.min(w, h) * 0.37;
    const [st, dt] = getState('doubler', w, h, s, t, () => ({
      rand: mulberry(777),
      balls: [makeBall(cx - 60, cy - 90, 360, -120, 20 * s.size, 320)],
      gate: -Math.PI / 2, doubles: 0, total: 1,
      cap: clamp(Math.round(s.count) * 3, 24, 180),
    }));
    const gateHalf = .72 + .23*Math.sin(t*1.9);

    if (dt > 0) {
      st.gate += dt * 0.3;
      const leader = st.balls.find(b => !b.fading);
      if (leader) {
        const ba = Math.atan2(leader.y - cy, leader.x - cx);
        st.gate += clamp(angDiff(ba, st.gate), -1.15 * dt, 1.15 * dt);
      }
      const newborn = [];
      st.balls.forEach(b => {
        stepBall(b, dt, 920);
        keepSpeed(b, 430, 840);
        const dx = b.x - cx, dy = b.y - cy;
        const dist = Math.hypot(dx, dy) || 0.0001;
        if (dist + b.r >= R) {
          const ang = Math.atan2(dy, dx);
          const inGate = Math.abs(angDiff(ang, st.gate)) < gateHalf;
          const res = collideRing(st, b, cx, cy, R, 0, 0, 0.96);
          if (res === 'bounce' && inGate && b.cool <= 0 && !b.fading &&
              st.balls.length + newborn.length < st.cap + 24) {
            const clone = makeBall(b.x, b.y, 0, 0, b.r, (b.hue + 55) % 360);
            const sp = Math.hypot(b.vx, b.vy);
            const baseAng = Math.atan2(b.vy, b.vx);
            const spread = 0.55 + st.rand() * 0.4;
            clone.vx = Math.cos(baseAng + spread) * sp;
            clone.vy = Math.sin(baseAng + spread) * sp;
            b.vx = Math.cos(baseAng - spread * 0.6) * sp;
            b.vy = Math.sin(baseAng - spread * 0.6) * sp;
            b.cool = 0.25; clone.cool = 0.25;
            newborn.push(clone);
            st.doubles++; st.total++; emit('double', 0.5);
            burst(st, cx + Math.cos(ang) * R, cy + Math.sin(ang) * R, 130, 16, 340);
          }
        }
      });
      st.balls.push(...newborn);
      // столкновения шариков между собой (пока их немного)
      if (st.balls.length <= 80) collidePairs(st.balls);
      // лимит мягкий: старые растворяются, удвоение идёт вечно
      recycleBalls(st, st.cap, dt);
    }

    drawRing(ctx, cx, cy, R, 0, 0, 10, rgba(s.color2, 0.95), 20);
    // ворота ×2
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, st.gate - gateHalf, st.gate + gateHalf);
    ctx.strokeStyle = '#22ff88'; ctx.lineWidth = 17; ctx.lineCap = 'round';
    ctx.shadowColor = '#22ff88'; ctx.shadowBlur = shadowVal(30);
    ctx.stroke();
    ctx.restore();
    const gx = cx + Math.cos(st.gate) * (R + 44), gy = cy + Math.sin(st.gate) * (R + 44);
    bigCounter(ctx, clamp(gx, x + 70, x + w - 70), clamp(gy, y + 60, y + h - 40), '×2', '#22ff88', 62);

    st.balls.forEach((b, i) => drawBall(ctx, b, i < 26));
    drawParts(ctx, st, dt);
    if (!s.story) bigCounter(ctx, cx, y + h - 58, String(st.total), '#ffffff', 58);
  }

  function collidePairs(balls) {
    for (let i = 0; i < balls.length; i++) {
      for (let j = i + 1; j < balls.length; j++) {
        const a = balls[i], b = balls[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const min = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min || d2 === 0) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
        const overlap = (min - d) / 2;
        a.x -= nx * overlap; a.y -= ny * overlap;
        b.x += nx * overlap; b.y += ny * overlap;
        const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
        const rel = rvx * nx + rvy * ny;
        if (rel < 0) {
          a.vx += rel * nx; a.vy += rel * ny;
          b.vx -= rel * nx; b.vy -= rel * ny;
          a.squash = b.squash = 0.7;
          a.squashAng = b.squashAng = Math.atan2(ny, nx);
        }
      }
    }
  }

  /* ================= 3. Ворота ×2 / ×5 / ×10 ================= */
  function gates(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const [st, dt] = getState('gates', w, h, s, t, () => ({
      rand: mulberry(31337), balls: [], spawnT: 0, produced: 0,
      cap: clamp(Math.round(s.count) * 2, 50, 130),
    }));
    const rows = [
      { y: y + h * 0.36, segs: [{ to: 0.5, mult: 2, hue: 130 }, { to: 1, mult: 5, hue: 45 }] },
      { y: y + h * 0.62, segs: [{ to: 0.45 + .18*Math.sin(t*1.6), mult: 2, hue: 130 }, { to: 0.56 + .18*Math.sin(t*1.6), mult: 10, hue: 330 }, { to: 1, mult: 5, hue: 45 }] },
      { y: y + h * 0.87, segs: [{ to: 0.5, mult: 2, hue: 280 }, { to: 1, mult: 2, hue: 200 }] },
    ];

    if (dt > 0) {
      st.spawnT -= dt;
      const interval = clamp(24 / Math.max(8, s.count), 0.3, 1.0);
      if (st.spawnT <= 0 && st.balls.length < st.cap) {
        st.spawnT = interval;
        const b = makeBall(x + w * (0.3 + st.rand() * 0.4), y + 118, (st.rand() - 0.5) * 160, 60,
          15 * s.size, st.rand() * 360);
        b.stage = 0;
        st.balls.push(b);
        st.produced++;
      }
      const newborn = [];
      for (let i = st.balls.length - 1; i >= 0; i--) {
        const b = st.balls[i];
        const prevY = b.y;
        stepBall(b, dt, 980);
        if (b.x - b.r < x + 14) { b.x = x + 14 + b.r; b.vx = Math.abs(b.vx) * 0.92; }
        if (b.x + b.r > x + w - 14) { b.x = x + w - 14 - b.r; b.vx = -Math.abs(b.vx) * 0.92; }
        // прохождение ворот
        if (b.stage < rows.length) {
          const row = rows[b.stage];
          if (prevY < row.y && b.y >= row.y && b.vy > 0) {
            const frac = (b.x - x) / w;
            const seg = row.segs.find(sg => frac <= sg.to) || row.segs[row.segs.length - 1];
            b.stage++;
            const room = st.cap - st.balls.length - newborn.length;
            const clones = Math.min(seg.mult - 1, Math.max(0, room));
            for (let k = 0; k < clones; k++) {
              const c = makeBall(b.x, b.y, b.vx + (st.rand() - 0.5) * 760,
                b.vy * (0.75 + st.rand() * 0.4), b.r, (b.hue + 40 + st.rand() * 80) % 360);
              c.stage = b.stage;
              newborn.push(c);
              st.produced++;
            }
            if (clones > 0) { burst(st, b.x, row.y, seg.hue, 12 + seg.mult * 2, 300); emit('double', seg.mult / 10); }
          }
        }
        if (b.y - b.r > y + h + 30) st.balls.splice(i, 1);
      }
      st.balls.push(...newborn);
    }

    // ворота
    rows.forEach(row => {
      let from = 0;
      row.segs.forEach(seg => {
        const sx = x + 20 + from * (w - 40), ex = x + 20 + seg.to * (w - 40);
        ctx.save();
        ctx.strokeStyle = hsl(seg.hue, 100, 60);
        ctx.lineWidth = 13; ctx.lineCap = 'round';
        ctx.shadowColor = hsl(seg.hue, 100, 60); ctx.shadowBlur = shadowVal(22);
        ctx.beginPath(); ctx.moveTo(sx + 8, row.y); ctx.lineTo(ex - 8, row.y); ctx.stroke();
        ctx.restore();
        bigCounter(ctx, (sx + ex) / 2, row.y - 40, '×'+seg.mult, hsl(seg.hue, 100, 68), 52);
        from = seg.to;
      });
    });
    st.balls.forEach((b, i) => drawBall(ctx, b, i < 20));
    drawParts(ctx, st, dt);
    if (!s.story) bigCounter(ctx, x + w / 2, y + 150, String(st.produced), '#ffffff', 64);
  }

  /* ================= 4. Столкновения рождают шарики ================= */
  function collision(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const m = 30, ax = x + m, ay = y + 132, aw = w - m * 2, ah = h - 132 - 96;
    const [st, dt] = getState('collision', w, h, s, t, () => {
      const rand = mulberry(9090);
      const balls = [];
      for (let i = 0; i < 4; i++) {
        const a = rand() * TAU;
        balls.push(makeBall(ax + aw * (0.25 + rand() * 0.5), ay + ah * (0.25 + rand() * 0.5),
          Math.cos(a) * 540, Math.sin(a) * 540, 21 * s.size, rand() * 360));
      }
      return { rand, balls, hits: 0, total: balls.length, spawnCool: 0, cap: clamp(Math.round(s.count) * 2, 20, 110) };
    });

    if (dt > 0) {
      st.spawnCool = Math.max(0, st.spawnCool - dt);
      st.balls.forEach(b => {
        stepBall(b, dt, 0);
        keepSpeed(b, 500+175*s.stage, 640+175*s.stage);
        if (b.x - b.r < ax) { b.x = ax + b.r; b.vx = Math.abs(b.vx); b.squash = 1; b.squashAng = 0; }
        if (b.x + b.r > ax + aw) { b.x = ax + aw - b.r; b.vx = -Math.abs(b.vx); b.squash = 1; b.squashAng = 0; }
        if (b.y - b.r < ay) { b.y = ay + b.r; b.vy = Math.abs(b.vy); b.squash = 1; b.squashAng = Math.PI / 2; }
        if (b.y + b.r > ay + ah) { b.y = ay + ah - b.r; b.vy = -Math.abs(b.vy); b.squash = 1; b.squashAng = Math.PI / 2; }
      });
      // пары: столкновение = новый шарик
      const newborn = [];
      for (let i = 0; i < st.balls.length; i++) {
        for (let j = i + 1; j < st.balls.length; j++) {
          const a = st.balls[i], b = st.balls[j];
          const dx = b.x - a.x, dy = b.y - a.y;
          const min = a.r + b.r, d2 = dx * dx + dy * dy;
          if (d2 >= min * min || d2 === 0) continue;
          const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
          const ov = (min - d) / 2;
          a.x -= nx * ov; a.y -= ny * ov; b.x += nx * ov; b.y += ny * ov;
          const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (rel < 0) {
            a.vx += rel * nx; a.vy += rel * ny;
            b.vx -= rel * nx; b.vy -= rel * ny;
            a.squash = b.squash = 1;
            a.squashAng = b.squashAng = Math.atan2(ny, nx);
            a.flash = b.flash = 1;
            if (st.spawnCool <= 0) {
              st.hits++;
              burst(st, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.hue + b.hue) / 2, 10, 300);
            }
            if (st.spawnCool <= 0 && !a.fading && !b.fading && st.balls.length + newborn.length < st.cap + 20) {
              st.spawnCool = 0.34;
              const ang = st.rand() * TAU;
              newborn.push(makeBall((a.x + b.x) / 2, (a.y + b.y) / 2,
                Math.cos(ang) * 550, Math.sin(ang) * 550, a.r, st.rand() * 360));
              st.total++; emit('double', 0.4);
            }
          }
        }
      }
      st.balls.push(...newborn);
      // лимит мягкий: старые растворяются, каскад продолжается вечно
      recycleBalls(st, st.cap, dt);
    }

    ctx.save();
    ctx.strokeStyle = rgba(s.color2, 0.9); ctx.lineWidth = 8;
    ctx.shadowColor = s.color2; ctx.shadowBlur = shadowVal(18);
    roundRectPath(ctx, ax, ay, aw, ah, 42); ctx.stroke();
    ctx.restore();
    st.balls.forEach((b, i) => drawBall(ctx, b, i < 30));
    drawParts(ctx, st, dt);
    if (!s.story) bigCounter(ctx, x + w / 2, y + h - 52, String(st.total), '#ffffff', 50);
  }

  function roundRectPath(ctx, px, py, pw, ph, r) {
    ctx.beginPath();
    ctx.moveTo(px + r, py);
    ctx.arcTo(px + pw, py, px + pw, py + ph, r);
    ctx.arcTo(px + pw, py + ph, px, py + ph, r);
    ctx.arcTo(px, py + ph, px, py, r);
    ctx.arcTo(px, py, px + pw, py, r);
    ctx.closePath();
  }

  /* ================= 5. Растущий шарик ================= */
  function grow(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const cx = x + w / 2, cy = y + h * 0.52;
    const R = Math.min(w, h) * 0.37;
    const [st, dt] = getState('grow', w, h, s, t, () => ({
      rand: mulberry(5150), bounces: 0, cycles: 0, phase: 'grow', phaseT: 0, fromR: 0,
      ball: makeBall(cx - 80, cy - 120, 380, -80, 18 * s.size, 200),
    }));
    const startR = Math.min(18*s.size,R*.26), maxR = R*.70;
    if (s.story) st.ball.r = lerp(startR,maxR,s.stage);
    if (dt > 0) {
      if (st.phase === 'deflate') {
        // предел достигнут: шарик плавно сдувается обратно, полёт не прерывается
        st.phaseT += dt;
        const k = clamp(st.phaseT / 1.1, 0, 1);
        const ease = k * k * (3 - 2 * k);
        st.ball.r = lerp(st.fromR, startR, ease);
        if (k >= 1) { st.phase = 'grow'; st.phaseT = 0; }
      }
      const sub = 3, sdt = dt / sub;
      for (let k = 0; k < sub; k++) {
        stepBall(st.ball, sdt, 820);
        keepSpeed(st.ball, 340, 780);
        const res = collideRing(st, st.ball, cx, cy, R, 0, 0, 0.97);
        if (res === 'bounce') {
          st.bounces++;
          st.ball.hue = (st.ball.hue + 24) % 360;
          if (!s.story && st.phase === 'grow') {
            st.ball.r = Math.min(maxR, st.ball.r * 1.095 + 1.1);
            if (st.ball.r >= maxR) {
              st.phase = 'deflate'; st.phaseT = 0; st.fromR = st.ball.r;
              st.cycles++;
              burst(st, st.ball.x, st.ball.y, st.ball.hue, 130, 740);
            }
          }
        }
      }
    }
    if (!s.finale) drawRing(ctx, cx, cy, R, 0, 0, 10, rgba(s.color2, 0.95), 20);
    const pct = st.pct = Math.min(100,Math.round(st.ball.r / maxR * 100));
    if(s.story && s.stage>.72) {
      for(let j=0;j<12;j++) {
        const a=j*TAU/12;
        const d = R+12+(s.stage-.72)*85+s.finale*(200+j%3*70);
        drawRing(ctx,cx,cy,d,a+s.finale*.45,Math.PI-.17,9,hsl(40+j*4,100,65,1-s.finale),8);
      }
    }
    if (!s.story) bigCounter(ctx, cx, cy, pct + '%', 'rgba(255,255,255,0.20)', 150);
    drawBall(ctx, st.ball);
    drawParts(ctx, st, dt);
    if (!s.story) bigCounter(ctx, cx, y + h - 56, String(st.bounces), '#ffffff', 56);
  }

  /* ================= 6. Уменьшающийся шарик ================= */
  function shrink(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const cx = x + w / 2, cy = y + h * 0.52;
    const R = Math.min(w, h) * 0.37;
    const [st, dt] = getState('shrink', w, h, s, t, () => ({
      rand: mulberry(6161), bounces: 0, cycles: 0, phase: 'shrink', phaseT: 0, fromR: 0, rot: 0,
      ball: makeBall(cx, cy - R * 0.3, 300, 0, R * 0.5 * Math.min(1.4, s.size), 280),
    }));
    const startR = R * 0.5 * Math.min(1.4, s.size);
    if(s.story) st.ball.r=lerp(startR,13,s.stage);
    if (dt > 0) {
      st.rot += dt * 0.5;
      if (st.phase === 'inflate') {
        // минимум достигнут: шарик плавно надувается обратно, полёт не прерывается
        st.phaseT += dt;
        const k = clamp(st.phaseT / 1.1, 0, 1);
        const ease = k * k * (3 - 2 * k);
        st.ball.r = lerp(st.fromR, startR, ease);
        if (k >= 1) { st.phase = 'shrink'; st.phaseT = 0; }
      }
      const sub = 3, sdt = dt / sub;
      for (let k = 0; k < sub; k++) {
        stepBall(st.ball, sdt, 760);
        keepSpeed(st.ball, 320, 860);
        const res = collideRing(st, st.ball, cx, cy, R, 0, 0, 0.97);
        if (res === 'bounce') {
          st.bounces++;
          st.ball.hue = (st.ball.hue + 19) % 360;
          if (!s.story && st.phase === 'shrink') {
            st.ball.r *= 0.945;
            if (st.ball.r < 13) {
              st.phase = 'inflate'; st.phaseT = 0; st.fromR = st.ball.r;
              st.cycles++;
              burst(st, st.ball.x, st.ball.y, st.ball.hue, 90, 620);
            }
          }
        }
      }
    }
    // декоративные вращающиеся кольца внутри
    for (let i = 1; i <= 3; i++) {
      drawRing(ctx, cx, cy, R * (1 - i * 0.22), st.rot * (i % 2 ? 1 : -1) + i, 0.5, 5,
        hsl(280 + i * 40, 100, 62, 0.35), 8);
    }
    drawRing(ctx, cx, cy, R, 0, 0, 10, rgba(s.color1, 0.95), 20);
    drawBall(ctx, st.ball);
    drawParts(ctx, st, dt);
    const pct = st.pct = Math.max(0, Math.round((st.ball.r-13) / Math.max(1,startR-13) * 100));
    if (!s.story) bigCounter(ctx, cx, cy, pct + '%', 'rgba(255,255,255,0.20)', 130);
    if (!s.story) bigCounter(ctx, cx, y + h - 56, String(st.bounces), '#ffffff', 52);
  }

  /* ================= 7. Разрушение сегментов ================= */
  function shatter(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const cx = x + w / 2, cy = y + h * 0.52;
    const R0 = Math.min(w, h) * 0.24;
    const SEG = 16;
    const [st, dt] = getState('shatter', w, h, s, t, () => {
      const rand = mulberry(20240);
      return {
        rand, current: 0, destroyed: 0, rot: 0,
        segs: freshSegs(rand, SEG),
        ball: makeBall(cx - 30, cy - 50, 380, -140, 20 * s.size, 15),
      };
    });
    function freshSegs(rand, n) {
      const arr = [];
      for (let i = 0; i < n; i++) arr.push(rand() > 0.38 ? 1 : 2); // HP сегментов
      return arr;
    }

    if (dt > 0) {
      st.rot += dt * (.22+.38*s.stage);
      const sub = 3, sdt = dt / sub;
      for (let k = 0; k < sub; k++) {
        stepBall(st.ball, sdt, 860);
        keepSpeed(st.ball, 470, 880);
        const dx = st.ball.x - cx, dy = st.ball.y - cy;
        const dist = Math.hypot(dx, dy) || 0.0001;
        if (dist + st.ball.r >= R0) {
          const ang = Math.atan2(dy, dx);
          const segIdx = Math.floor(((ang - st.rot) % TAU + TAU) % TAU / TAU * SEG) % SEG;
          const radialVel = (st.ball.vx * dx + st.ball.vy * dy) / dist;
          if (st.segs[segIdx] <= 0 && radialVel > 0) {
            // дыра: вырвался в следующее кольцо
            burst(st, st.ball.x, st.ball.y, 45, 40, 500);
            st.current++;
            st.segs = freshSegs(st.rand, SEG);
            const target = R0 - st.ball.r - 8;
            st.ball.x = cx + dx / dist * target;
            st.ball.y = cy + dy / dist * target;
            st.ball.hue = (st.ball.hue + 41) % 360;
          } else {
            const res = collideRing(st, st.ball, cx, cy, R0, 0, 0, 0.96);
            if (res === 'bounce' && st.segs[segIdx] > 0) {
              st.segs[segIdx]--;
              if (st.segs[segIdx] <= 0) {
                st.destroyed++; emit('break', 0.5);
                burst(st, cx + Math.cos(ang) * R0, cy + Math.sin(ang) * R0, 25, 26, 460);
              } else {
                burst(st, cx + Math.cos(ang) * R0, cy + Math.sin(ang) * R0, 45, 8, 280);
                emit('break', 0.25);
              }
            }
          }
        }
      }
    }

    // внешние кольца (следующие уровни)
    for (let lvl = Math.ceil(4*Math.min(1,(1-s.stage)*5)); lvl >= 1; lvl--) {
      const R = R0 + lvl * 24;
      for (let i = 0; i < SEG; i++) {
        const a0 = st.rot * (lvl % 2 ? -0.7 : 0.7) + i / SEG * TAU;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, R, a0 + 0.02, a0 + TAU / SEG - 0.02);
        ctx.strokeStyle = hsl((st.current + lvl) * 41 + i * 4, 90, 58, 0.4);
        ctx.lineWidth = 9; ctx.lineCap = 'round';
        ctx.stroke();
        ctx.restore();
      }
    }
    // текущее кольцо по сегментам с HP
    for (let i = 0; i < SEG; i++) {
      if (st.segs[i] <= 0) continue;
      const a0 = st.rot + i / SEG * TAU;
      const hue = st.segs[i] >= 2 ? 200 : 18;
      ctx.save();
      ctx.beginPath();
      const flight = (s.finale||0)*(280+i%4*120);
      ctx.arc(cx, cy, R0+flight, a0 + 0.025, a0 + TAU / SEG - 0.025);
      ctx.strokeStyle = hsl(hue, 100, st.segs[i] >= 2 ? 60 : 56);
      ctx.lineWidth = 15; ctx.lineCap = 'round';
      ctx.shadowColor = hsl(hue, 100, 60); ctx.shadowBlur = shadowVal(16);
      ctx.stroke();
      ctx.restore();
    }
    drawBall(ctx, st.ball);
    drawParts(ctx, st, dt);
    if (!s.story) bigCounter(ctx, cx, y + h - 56, String(st.current + 1), '#ffffff', 50);
  }

  /* ================= 8. Сжимающееся кольцо ================= */
  function shrinkRing(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const cx = x + w / 2, cy = y + h * 0.52;
    const Rmax = Math.min(w, h) * 0.37;
    const [st, dt] = getState('shrinkRing', w, h, s, t, () => ({
      rand: mulberry(8080), score: 0, rounds: 0, roundT: 0, gap: -Math.PI / 2, flash: 0, flashHue: 130,
      ball: makeBall(cx - 70, cy - 90, 360, -100, 20 * s.size, 190),
    }));
    const roundDur = clamp(16 - s.count * 0.12, 7, 15); // секунд на раунд
    const k = clamp(st.roundT / roundDur, 0, 1);
    const R = lerp(Rmax, Rmax * 0.34, k);
    const pct = Math.round(R / Rmax * 100);

    if (dt > 0) {
      st.roundT += dt;
      st.gap += dt * (0.55 + k * 0.7) * (st.rounds%2 ? -1 : 1);
      st.flash = Math.max(0, st.flash - dt * 2);
      const gapHalf = Math.atan2(st.ball.r * 1.7, Math.max(R, 40));
      const sub = 3, sdt = dt / sub;
      let escaped = false;
      for (let i = 0; i < sub; i++) {
        stepBall(st.ball, sdt, 860);
        keepSpeed(st.ball, 320, 780);
        const res = collideRing(st, st.ball, cx, cy, R, st.gap, gapHalf, 0.96);
        if (res === 'escape') { escaped = true; break; }
      }
      if (escaped || R <= st.ball.r * 2.3 || k >= 1) {
        // раунд завершён — сразу следующий, без паузы и финального кадра
        if (escaped) st.score++;
        st.rounds++;
        st.flash = 1; st.flashHue = escaped ? 130 : 0;
        burst(st, escaped ? st.ball.x : cx, escaped ? st.ball.y : cy,
          escaped ? 130 : 0, 70, 600);
        st.roundT = 0;
        st.ball = makeBall(cx - 70, cy - 90, 360, -100, 20 * s.size, (st.ball.hue + 60) % 360);
        st.ball.alpha = 0; // новый шарик мягко проявляется
      }
    }

    if (!s.story) bigCounter(ctx, cx, cy, pct + '%', k > 0.72 ? 'rgba(255,60,60,0.34)' : 'rgba(255,255,255,0.20)', 170);
    const gapHalf = Math.atan2(st.ball.r * 1.7, Math.max(R, 40));
    drawRing(ctx, cx, cy, R, st.gap, gapHalf, 13,
      hsl(lerp(190, 0, k), 100, 60), 26);
    drawBall(ctx, st.ball);
    drawParts(ctx, st, dt);
    if (st.flash > 0) {
      ctx.save();
      ctx.globalAlpha = st.flash * 0.22;
      ctx.fillStyle = hsl(st.flashHue, 100, 55);
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    }
    if (!s.story) bigCounter(ctx, cx, y + h - 56, String(st.rounds), '#ffffff', 58);
  }

  /* ================= 9. Паутина линий ================= */
  function web(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const m = 30, ax = x + m, ay = y + 132, aw = w - m * 2, ah = h - 132 - 96;
    const [st, dt] = getState('web', w, h, s, t, () => {
      const rand = mulberry(12121);
      const a = rand() * TAU;
      return {
        rand, points: [], bounces: 0,
        maxPoints: clamp(Math.round(s.count) * 3, 40, 240),
        ball: makeBall(ax + aw / 2, ay + ah / 2, Math.cos(a) * 760, Math.sin(a) * 760, 18 * s.size, 265),
      };
    });
    if (dt > 0) {
      const sub = 2, sdt = dt / sub;
      for (let k = 0; k < sub; k++) {
        stepBall(st.ball, sdt, 0);
        keepSpeed(st.ball, 740, 790);
        let hit = false;
        if (st.ball.x - st.ball.r < ax) { st.ball.x = ax + st.ball.r; st.ball.vx = Math.abs(st.ball.vx); hit = true; }
        if (st.ball.x + st.ball.r > ax + aw) { st.ball.x = ax + aw - st.ball.r; st.ball.vx = -Math.abs(st.ball.vx); hit = true; }
        if (st.ball.y - st.ball.r < ay) { st.ball.y = ay + st.ball.r; st.ball.vy = Math.abs(st.ball.vy); hit = true; }
        if (st.ball.y + st.ball.r > ay + ah) { st.ball.y = ay + ah - st.ball.r; st.ball.vy = -Math.abs(st.ball.vy); hit = true; }
        if (hit) {
          st.bounces++;
          if (st.bounces % 12 === 0) {
            // лёгкий поворот траектории: узор никогда не повторяется дословно
            const va = Math.atan2(st.ball.vy, st.ball.vx) + 0.37;
            const sp = Math.hypot(st.ball.vx, st.ball.vy);
            st.ball.vx = Math.cos(va) * sp;
            st.ball.vy = Math.sin(va) * sp;
          }
          st.ball.squash = 1;
          st.ball.hue = (st.ball.hue + 23) % 360;
          st.points.push({ x: st.ball.x, y: st.ball.y, hue: st.ball.hue });
          if (st.points.length > st.maxPoints) st.points.shift();
          burst(st, st.ball.x, st.ball.y, st.ball.hue, 6, 240);
        }
      }
    }
    ctx.save();
    ctx.strokeStyle = rgba(s.color2, 0.85); ctx.lineWidth = 7;
    ctx.shadowColor = s.color2; ctx.shadowBlur = shadowVal(16);
    roundRectPath(ctx, ax, ay, aw, ah, 42); ctx.stroke();
    ctx.restore();
    // линии паутины
    const pts = st.points;
    ctx.save();
    ctx.lineCap = 'round';
    const lineStep = PERF.detail >= 1 ? 1 : 2;
    for (let i = lineStep; i < pts.length; i += lineStep) {
      const a = i / pts.length;
      ctx.beginPath();
      ctx.moveTo(pts[i - lineStep].x, pts[i - lineStep].y);
      ctx.lineTo(pts[i].x, pts[i].y);
      ctx.strokeStyle = hsl(pts[i].hue, 100, 64, 0.16 + a * 0.8);
      ctx.lineWidth = 2.5 + a * 3.5;
      ctx.shadowColor = hsl(pts[i].hue, 100, 62, a); ctx.shadowBlur = shadowVal(8);
      ctx.stroke();
      if (i >= 6 && PERF.detail >= 0.6) { // хорды через несколько точек — геометрическая паутина
        ctx.beginPath();
        ctx.moveTo(pts[i - 6].x, pts[i - 6].y);
        ctx.lineTo(pts[i].x, pts[i].y);
        ctx.strokeStyle = hsl(pts[i].hue + 60, 100, 64, a * 0.28);
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    ctx.restore();
    pts.forEach((p, i) => {
      ctx.beginPath(); ctx.arc(p.x, p.y, 4.5, 0, TAU);
      ctx.fillStyle = hsl(p.hue, 100, 68, 0.35 + 0.65 * i / Math.max(1, pts.length));
      ctx.fill();
    });
    drawBall(ctx, st.ball);
    drawParts(ctx, st, dt);
    if (!s.story) bigCounter(ctx, x + w / 2, y + h - 52, String(st.bounces), '#ffffff', 54);
  }

  /* ================= 10. Радужное закрашивание ================= */
  function paint(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const cx = x + w / 2, cy = y + h * 0.52;
    const R = Math.min(w, h) * 0.37;
    const cell = 27;
    const [st, dt] = getState('paint', w, h, s, t, () => {
      const rand = mulberry(34343);
      let total = 0;
      for (let gy = -R; gy <= R; gy += cell) {
        for (let gx = -R; gx <= R; gx += cell) {
          if (Math.hypot(gx, gy) < R - 8) total++;
        }
      }
      return {
        rand, cells: new Map(), total, cycles: 0, dissolving: false,
        ball: makeBall(cx - 90, cy - 110, 420, -60, 21 * s.size, 0),
      };
    });

    if (dt > 0) {
      const sub = 3, sdt = dt / sub;
      for (let k = 0; k < sub; k++) {
        stepBall(st.ball, sdt, 700);
        keepSpeed(st.ball, 430, 820);
        collideRing(st, st.ball, cx, cy, R, 0, 0, 0.98);
        st.ball.hue = (st.ball.hue + sdt * 130) % 360;
        // штамп краски по траектории
        const gx = Math.round((st.ball.x - cx) / cell), gy = Math.round((st.ball.y - cy) / cell);
        const rad = Math.max(1, Math.round(st.ball.r / cell*(1+s.stage*1.5)));
        for (let oy = -rad; oy <= rad; oy++) {
          for (let ox = -rad; ox <= rad; ox++) {
            if (ox * ox + oy * oy > rad * rad + 1) continue;
            const px = (gx + ox) * cell, py = (gy + oy) * cell;
            if (Math.hypot(px, py) < R - 6) st.cells.set((gx + ox + 64) * 128 + (gy + oy + 64), st.ball.hue);
          }
        }
      }
      // круг закрашен — старые клетки мягко растворяются, шарик красит заново
      if (!s.story && !st.dissolving && st.cells.size / st.total > 0.93) {
        st.dissolving = true;
        st.cycles++;
        burst(st, cx, cy, 300, 110, 680);
      }
      if (st.dissolving) {
        let n = Math.ceil(st.total * dt * 0.55);
        for (const key of st.cells.keys()) {
          if (n-- <= 0) break;
          st.cells.delete(key);
        }
        if (st.cells.size / st.total < 0.3) st.dissolving = false;
      }
    }

    if(s.story && s.stage>.85) {
      const r=R*(s.stage-.85)/.15;
      for(let gx=-Math.ceil(r/cell);gx<=r/cell;gx++) {
        for(let gy=-Math.ceil(r/cell);gy<=r/cell;gy++) {
          const d=Math.hypot(gx,gy)*cell;
          if(d<r) st.cells.set((gx+64)*128+gy+64,d*1.6);
        }
      }
    }
    // закрашенные клетки
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.clip();
    st.cells.forEach((hue, key) => {
      const gx = Math.floor(key / 128) - 64, gy = (key % 128) - 64;
      ctx.beginPath();
      ctx.arc(cx + gx * cell, cy + gy * cell, cell * 0.72, 0, TAU);
      ctx.fillStyle = hsl(hue, 96, 56, 0.92);
      ctx.fill();
    });
    ctx.restore();
    drawRing(ctx, cx, cy, R, 0, 0, 10, 'rgba(255,255,255,0.92)', 20);
    drawBall(ctx, st.ball);
    drawParts(ctx, st, dt);
    const pct = Math.min(100, Math.round(st.cells.size / st.total * 100));
    if (!s.story) bigCounter(ctx, cx, y + h - 56, pct + '%', '#ffffff', 66);
  }

  /* ================= 11. Спираль к центру ================= */
  function spiralRun(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const cx = x + w / 2, cy = y + h * 0.52;
    const maxR = Math.min(w, h) * 0.40;
    const turns = 4.5;
    const [st, dt] = getState('spiralRun', w, h, s, t, () => {
      const rand = mulberry(56565);
      const n = clamp(Math.round(s.count / 8), 1, 12);
      const balls = [];
      for (let i = 0; i < n; i++) {
        balls.push({ p: i / n, hue: rand() * 360, trail: [], r: 19 * s.size, squash: 0, squashAng: 0, flash: 0, x: cx, y: cy, vx: 0, vy: 0, cool: 0 });
      }
      return { rand, balls, laps: 0 };
    });
    const pos = p => {
      const ang = p * turns * TAU - Math.PI / 2;
      const r = lerp(maxR, 34, p);
      return [cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, ang];
    };

    if (dt > 0) {
      st.balls.forEach(b => {
        const prev = b.p;
        b.p += dt * (0.055 + b.p * 0.075); // к центру ускоряется
        [0.25, 0.5, 0.75].forEach((gate, gi) => {
          if (prev < gate && b.p >= gate) {
            const [gx, gy] = pos(gate);
            burst(st, gx, gy, 90 + gi * 90, 20, 360);
            b.flash = 1; emit('gate', gate);
            st.points = (st.points||0) + [2,5,10][gi];
          }
        });
        if (b.p >= 1) {
          b.p -= 1;
          st.laps++;
          burst(st, cx, cy, b.hue, 46, 520);
          b.hue = (b.hue + 70) % 360;
          b.trail = [];
        }
        const [px, py] = pos(b.p);
        b.x = px; b.y = py;
        b.flash = Math.max(0, b.flash - dt * 4);
        pushTrail(b, px, py);
      });
    }

    // трек спирали
    ctx.save();
    ctx.lineCap = 'round';
    const steps = 260;
    for (let i = 1; i <= steps; i++) {
      const p0 = (i - 1) / steps, p1 = i / steps;
      const [x0, y0] = pos(p0), [x1, y1] = pos(p1);
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
      ctx.strokeStyle = hsl(p1 * 360, 100, 60, 0.85);
      ctx.lineWidth = 13;
      ctx.shadowColor = hsl(p1 * 360, 100, 60); ctx.shadowBlur = shadowVal(12);
      ctx.stroke();
    }
    ctx.restore();
    // ворота-множители на треке
    [[0.25, '2', 90], [0.5, '5', 180], [0.75, '10', 270]].forEach(([p, label, hue]) => {
      const [gx, gy] = pos(p);
      ctx.save();
      ctx.beginPath(); ctx.arc(gx, gy, 34, 0, TAU);
      ctx.fillStyle = 'rgba(0,0,0,0.72)'; ctx.fill();
      ctx.strokeStyle = hsl(hue, 100, 62); ctx.lineWidth = 5;
      ctx.shadowColor = hsl(hue, 100, 62); ctx.shadowBlur = shadowVal(16);
      ctx.stroke();
      ctx.restore();
      bigCounter(ctx, gx, gy, label, hsl(hue, 100, 72), 34);
    });
    // центр-портал
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, 30 + Math.sin(t * 5) * 4, 0, TAU);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#ffffff'; ctx.shadowBlur = shadowVal(42);
    ctx.fill();
    ctx.restore();

    st.balls.forEach(b => drawBall(ctx, b));
    drawParts(ctx, st, dt);
    if (!s.story) bigCounter(ctx, cx, y + h - 56, String(st.laps), '#ffffff', 56);
  }

  /* ================= 12. Спираль ×N: умножение в конце трека ================= */
  function spiralMultiply(ctx, x, y, w, h, t, s) {
    // чёрный фон как в исходном TikTok-формате: градиент кэшируем по размеру
    if (!spiralMultiply._bg || spiralMultiply._bgW !== w || spiralMultiply._bgH !== h) {
      const bg = ctx.createRadialGradient(x + w / 2, y + h / 2, 30, x + w / 2, y + h / 2, Math.max(w, h) * 0.72);
      bg.addColorStop(0, '#070707');
      bg.addColorStop(0.62, '#020202');
      bg.addColorStop(1, '#000000');
      spiralMultiply._bg = bg; spiralMultiply._bgW = w; spiralMultiply._bgH = h;
    }
    ctx.fillStyle = spiralMultiply._bg;
    ctx.fillRect(x, y, w, h);

    const mult = clamp(Math.round(s.multiplier ?? s.count) || 3, 2, 10);
    const cx = x + w / 2, cy = y + h * 0.52;
    // эллиптическая спираль почти на всю ширину зоны 1080×768
    const maxRx = w * 0.465, maxRy = h * 0.442;
    const innerRx = Math.max(72, maxRx * 0.19), innerRy = Math.max(52, maxRy * 0.2);
    const turns = 2;
    const startAng = -Math.PI / 2;
    const lapDur = 8.2-2.8*s.stage;
    const baseHues = [hexHue(s.color1 || '#ff2020'), hexHue(s.color2 || '#22d3ee')];

    const pos = (p, lane) => {
      const pp = clamp(p, 0, 1);
      const ang = startAng + pp * turns * TAU;
      const rx = lerp(innerRx, maxRx, pp), ry = lerp(innerRy, maxRy, pp);
      const px = cx + Math.cos(ang) * rx, py = cy + Math.sin(ang) * ry;
      const toCx = cx - px, toCy = cy - py;
      const dist = Math.hypot(toCx, toCy) || 1;
      const inward = -(lane || 0); // отрицательный lane = шарик внутри трека
      return [px + toCx / dist * inward, py + toCy / dist * inward, ang, dist];
    };
    const makeSpiralBall = (st, p, generation, hueOffset, base) => {
      const r = clamp(18 * s.size, 10, 30);
      const b = makeBall(cx, cy, 0, 0, r, baseHues[base] + hueOffset);
      b.p = p;
      b.speedFactor = 0.88 + st.rand() * 0.24;
      b.vp = (1 / lapDur) * b.speedFactor;
      b.laneJitter = (st.rand() - 0.5) * 22;
      b.generation = generation;
      b.hueOffset = hueOffset;
      b.base = base;
      b.roll = st.rand() * TAU;
      b.pushCool = 0;
      b.alpha = p < 0 ? 0 : 1;
      const [px, py] = pos(p, -r * 0.68 + b.laneJitter);
      b.x = px; b.y = py;
      return b;
    };

    const [st, dt] = getState('spiralMultiply', w, h, s, t, () => {
      const rand = mulberry(20261225);
      const state = { rand, balls: [], multiplies: 0, plankAng: startAng + 0.42 };
      state.balls.push(makeSpiralBall(state, 0.025, 0, 0, 0));
      return state;
    });

    if (dt > 0) {
      const plankSpeed = turns * TAU / lapDur;
      st.plankAng = (st.plankAng + plankSpeed * dt) % TAU;
      const additions = [];
      const densityScale = st.balls.length > 70 ? 0.72 : st.balls.length > 42 ? 0.84 : st.balls.length > 24 ? 0.92 : 1;
      const targetR = clamp(18 * s.size * densityScale, 9, 30);

      for (let i = st.balls.length - 1; i >= 0; i--) {
        const b = st.balls[i];
        b.age += dt;
        b.cool = Math.max(0, b.cool - dt);
        b.pushCool = Math.max(0, b.pushCool - dt);
        b.squash = Math.max(0, b.squash - dt * 7);
        b.flash = Math.max(0, b.flash - dt * 5);
        b.r += (targetR - b.r) * Math.min(1, dt * 3.2);
        b.hue = baseHues[b.base] + b.hueOffset;

        if (b.fading > 0) {
          b.fading += dt;
          b.alpha = clamp(1 - b.fading / 0.65, 0, 1);
        } else if (b.p < 0) {
          b.alpha = clamp(1 + b.p / 0.028, 0, 1);
        } else {
          b.alpha = clamp(b.alpha + dt * 2.4, 0, 1);
        }

        const pp = clamp(b.p, 0, 1);
        const [px0, py0] = pos(pp, -b.r * 0.68 + b.laneJitter);
        const [px1, py1] = pos(Math.min(1, pp + 0.002), -b.r * 0.68 + b.laneJitter);
        const ds = Math.max(0.001, Math.hypot(px1 - px0, py1 - py0));
        const dsDp = ds / 0.002;
        // касательная составляющая гравитации: вниз по спирали быстрее, вверх медленнее
        const gravityAcc = -96 * ((py1 - py0) / ds) / dsDp;
        const targetVp = (1 / lapDur) * b.speedFactor * (0.92 + pp * 0.16);
        b.vp += ((targetVp - b.vp) * 1.12 + gravityAcc) * dt;

        // вращающаяся планка догоняет шарик и мягко подталкивает его по треку
        const ballAng = startAng + pp * turns * TAU;
        const plankDiff = angDiff(ballAng, st.plankAng);
        if (!b.fading && b.p >= 0 && plankDiff > -0.035 && plankDiff < 0.11 && b.pushCool <= 0) {
          b.vp += 0.016;
          b.squash = 0.72;
          b.squashAng = ballAng + Math.PI / 2;
          b.flash = Math.max(b.flash, 0.62);
          b.pushCool = 0.72;
          burst(st, px0, py0, b.hue, 3, 145);
        }

        b.vp = clamp(b.vp, 0.034, 0.24);
        b.p += b.vp * dt;
        b.roll += b.vp * dsDp * dt / Math.max(8, b.r);

        if (b.p >= 1) {
          const [ex, ey] = pos(1, -b.r * 0.68 + b.laneJitter);
          st.balls.splice(i, 1);
          if (!b.fading) {
            st.multiplies++;
            burst(st, ex, ey, b.hue, 24 + mult * 4, 430);
            emit('double', clamp(0.28 + mult / 18, 0, 1));
            const spacing = 0.016;
            for (let k = 0; k < mult; k++) {
              additions.push(makeSpiralBall(
                st,
                -k * spacing,
                b.generation + 1,
                b.hueOffset + k * 137.5,
                (b.base + k) % 2
              ));
            }
          }
          continue;
        }

        const [px, py] = pos(b.p, -b.r * 0.68 + b.laneJitter);
        b.x = px; b.y = py;
        if (b.p >= 0) {
          pushTrail(b, px, py);
        } else {
          b.trail.length = 0;
        }
      }

      if (additions.length) st.balls.push(...additions);
      recycleBalls(st, 96, dt);
      if (!st.balls.some(b => !b.fading)) {
        st.balls.push(makeSpiralBall(st, 0, 0, st.multiplies * 47, st.multiplies % 2));
      }
    } else {
      st.balls.forEach(b => { b.hue = baseHues[b.base] + b.hueOffset; });
    }

    // белый спиральный трек статичен: рисуем один раз в офскрин и копируем.
    // Раньше 420 точек дважды stroke с shadowBlur на каждый кадр.
    {
      const sc = Math.round(clamp(Math.abs(ctx.getTransform().a) || 1, 0.25, 1) * 20) / 20;
      const key = [Math.round(w), Math.round(h), sc, PERF.glowScale >= 1 ? 1 : 0].join('|');
      if (!st.trackCache || st.trackCache.key !== key) {
        const cv = (st.trackCache && st.trackCache.cv) || document.createElement('canvas');
        const cw = Math.max(2, Math.round(w * sc)), ch = Math.max(2, Math.round(h * sc));
        if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
        const g2 = cv.getContext('2d');
        g2.setTransform(sc, 0, 0, sc, -x * sc, -y * sc);
        g2.clearRect(x, y, w, h);
        const drawTrack = (width, style, blur) => {
          g2.save();
          g2.beginPath();
          const steps = 420;
          for (let i = 0; i <= steps; i++) {
            const [px, py] = pos(i / steps, 0);
            if (i === 0) g2.moveTo(px, py); else g2.lineTo(px, py);
          }
          g2.strokeStyle = style;
          g2.lineWidth = width;
          g2.lineCap = 'round';
          g2.lineJoin = 'round';
          if (blur) { g2.shadowColor = 'rgba(255,255,255,0.85)'; g2.shadowBlur = shadowVal(blur); }
          g2.stroke();
          g2.restore();
        };
        drawTrack(13, 'rgba(255,255,255,0.13)', 18);
        drawTrack(6.5, '#f8fafc', 7);
        st.trackCache = { cv, key };
      }
      ctx.drawImage(st.trackCache.cv, x, y, w, h);
    }

    // старт в центре и ворота в конце спирали; точки вокруг ворот = множитель
    const [sx, sy] = pos(0, 0);
    ctx.save();
    ctx.beginPath(); ctx.arc(sx, sy, 13 + Math.sin(t * 4) * 1.5, 0, TAU);
    ctx.strokeStyle = 'rgba(255,255,255,0.78)';
    ctx.lineWidth = 4;
    ctx.shadowColor = '#ffffff'; ctx.shadowBlur = shadowVal(14);
    ctx.stroke();
    ctx.restore();

    const [ex, ey] = pos(1, 0);
    const gateHue = baseHues[1];
    ctx.save();
    ctx.beginPath(); ctx.arc(ex, ey, 27 + Math.sin(t * 5) * 2, 0, TAU);
    ctx.fillStyle = 'rgba(0,0,0,0.78)'; ctx.fill();
    ctx.strokeStyle = hsl(gateHue, 100, 68);
    ctx.lineWidth = 6;
    ctx.shadowColor = hsl(gateHue, 100, 62); ctx.shadowBlur = shadowVal(26);
    ctx.stroke();
    ctx.shadowBlur = 0;
    for (let i = 0; i < mult; i++) {
      const a = -Math.PI / 2 + i / mult * TAU + t * 0.45;
      ctx.beginPath();
      ctx.arc(ex + Math.cos(a) * 39, ey + Math.sin(a) * 39, 5.2, 0, TAU);
      ctx.fillStyle = hsl(baseHues[i % 2] + i * 137.5, 100, 66);
      ctx.fill();
    }
    ctx.restore();

    // серая металлическая планка-стрелка из центра, без надписи
    const plankEndX = cx + Math.cos(st.plankAng) * (maxRx + 10);
    const plankEndY = cy + Math.sin(st.plankAng) * (maxRy + 10);
    const plankLen = Math.hypot(plankEndX - cx, plankEndY - cy);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.atan2(plankEndY - cy, plankEndX - cx));
    const plankW = clamp(27 * s.size, 19, 36);
    const metal = ctx.createLinearGradient(0, -plankW / 2, 0, plankW / 2);
    metal.addColorStop(0, '#f3f4f6');
    metal.addColorStop(0.24, '#9ca3af');
    metal.addColorStop(0.52, '#d1d5db');
    metal.addColorStop(0.78, '#6b7280');
    metal.addColorStop(1, '#374151');
    ctx.shadowColor = 'rgba(0,0,0,0.72)';
    ctx.shadowBlur = shadowVal(18);
    ctx.shadowOffsetY = 7;
    ctx.fillStyle = metal;
    ctx.beginPath();
    ctx.moveTo(18, -plankW / 2);
    ctx.lineTo(plankLen - 24, -plankW / 2);
    ctx.lineTo(plankLen + 12, 0);
    ctx.lineTo(plankLen - 24, plankW / 2);
    ctx.lineTo(18, plankW / 2);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = 'rgba(255,255,255,0.58)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = 'rgba(31,41,55,0.82)';
    for (let d = 92; d < plankLen - 34; d += 76) {
      ctx.beginPath(); ctx.arc(d, 0, 4.6, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(d - 1.4, -1.4, 1.5, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.72)'; ctx.fill();
      ctx.fillStyle = 'rgba(31,41,55,0.82)';
    }
    ctx.restore();

    // шарики поверх планки; внешний конец рисуется последним
    const ordered = [...st.balls].sort((a, b) => a.p - b.p);
    ordered.forEach(b => {
      drawBall(ctx, b, st.balls.length <= 38);
      if (b.alpha > 0.05 && b.p >= 0) {
        ctx.save();
        ctx.globalAlpha = b.alpha * 0.82;
        ctx.translate(b.x, b.y);
        ctx.rotate(b.roll);
        ctx.beginPath();
        ctx.arc(b.r * 0.54, 0, Math.max(2.4, b.r * 0.16), 0, TAU);
        ctx.fillStyle = 'rgba(255,255,255,0.88)';
        ctx.fill();
        ctx.restore();
      }
    });
    drawParts(ctx, st, dt);

    // центральная втулка со счётчиком: только цифра
    const alive = st.balls.filter(b => !b.fading).length;
    ctx.save();
    const hub = ctx.createRadialGradient(cx - 14, cy - 16, 5, cx, cy, 48);
    hub.addColorStop(0, '#4b5563');
    hub.addColorStop(0.58, '#111827');
    hub.addColorStop(1, '#030712');
    ctx.beginPath(); ctx.arc(cx, cy, 46, 0, TAU);
    ctx.fillStyle = hub; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.72)';
    ctx.lineWidth = 3;
    ctx.shadowColor = 'rgba(255,255,255,0.55)'; ctx.shadowBlur = shadowVal(16);
    ctx.stroke();
    ctx.restore();
    bigCounter(ctx, cx, cy + 1, String(alive), '#ffffff', alive >= 100 ? 34 : 44);
  }

  /* ================= 13. Плинко ================= */
  function plinko(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const [st, dt] = getState('plinko', w, h, s, t, () => ({
      rand: mulberry(78787), balls: [], spawnT: 0, score: 0, dropped: 0, binFlash: {},
    }));
    const rows = 8, cols = 9;
    const topY = y + 170, botY = y + h - 128;
    if (!st.pegs) {
      st.pegs = [];
      for (let r = 0; r < rows; r++) {
      const n = cols - (r % 2);
      for (let c = 0; c < n; c++) {
        st.pegs.push({
          x: x + w * (0.5 + (c - (n - 1) / 2) * 0.105),
          y: topY + (botY - topY) * r / (rows - 1),
          hue: (r * 45 + c * 22) % 360, flash: 0,
        });
        }
      }
    }
    const pegs = st.pegs;
    if (dt > 0) pegs.forEach(p => { p.flash = Math.max(0, p.flash - dt * 4); });
    const bins = [10, 2, 5, s.stage>.75?25:0, 5, 2, 10];
    const binW = (w - 80) / bins.length;

    if (dt > 0) {
      st.spawnT -= dt;
      const interval = clamp(18 / Math.max(8, s.count), 0.22, 0.9);
      if (st.spawnT <= 0 && st.balls.length < 60) {
        st.spawnT = interval;
        st.balls.push(makeBall(x + w / 2 + (st.rand() - 0.5) * 60, y + 128,
          (st.rand() - 0.5) * 90, 40, 17 * s.size, st.rand() * 360));
        st.dropped++;
      }
      for (let i = st.balls.length - 1; i >= 0; i--) {
        const b = st.balls[i];
        stepBall(b, dt, 1050);
        if (b.x - b.r < x + 22) { b.x = x + 22 + b.r; b.vx = Math.abs(b.vx) * 0.85; }
        if (b.x + b.r > x + w - 22) { b.x = x + w - 22 - b.r; b.vx = -Math.abs(b.vx) * 0.85; }
        pegs.forEach(peg => {
          const dx = b.x - peg.x, dy = b.y - peg.y;
          const min = b.r + 11, d2 = dx * dx + dy * dy;
          if (d2 >= min * min || d2 === 0) return;
          const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
          b.x = peg.x + nx * min; b.y = peg.y + ny * min;
          const rel = b.vx * nx + b.vy * ny;
          if (rel < 0) {
            b.vx -= 1.72 * rel * nx;
            b.vy -= 1.72 * rel * ny;
            b.vx += (st.rand() - 0.5) * 46;
            b.squash = 0.8; b.squashAng = Math.atan2(ny, nx);
            peg.flash = 1; emit('peg', peg.hue / 360);
            burst(st, peg.x, peg.y, peg.hue, 4, 190);
          }
        });
        if (b.y > y + h - 104) {
          const bin = clamp(Math.floor((b.x - x - 40) / binW), 0, bins.length - 1);
          st.score += bins[bin];
          st.binFlash[bin] = 1;
          burst(st, b.x, y + h - 96, bins[bin] >= 10 ? 45 : 160, bins[bin] >= 10 ? 34 : 12, 380);
          st.balls.splice(i, 1);
        }
      }
      Object.keys(st.binFlash).forEach(k => {
        st.binFlash[k] = Math.max(0, st.binFlash[k] - dt * 2.4);
      });
    }

    pegs.forEach(peg => {
      ctx.save();
      ctx.beginPath(); ctx.arc(peg.x, peg.y, 11 + peg.flash * 4, 0, TAU);
      ctx.fillStyle = hsl(peg.hue, 100, 62 + peg.flash * 22);
      ctx.shadowColor = hsl(peg.hue, 100, 62); ctx.shadowBlur = shadowVal(14 + peg.flash * 22);
      ctx.fill();
      ctx.restore();
      peg.flash = Math.max(0, peg.flash - dt * 5);
    });
    // корзины-множители
    bins.forEach((mult, i) => {
      const bx = x + 40 + i * binW;
      const flash = st.binFlash[i] || 0;
      const hue = mult >= 10 ? 45 : mult >= 5 ? 320 : mult >= 2 ? 160 : 0;
      ctx.save();
      ctx.fillStyle = hsl(hue, 92, 30 + flash * 30, 0.92);
      ctx.shadowColor = hsl(hue, 100, 60); ctx.shadowBlur = shadowVal(12 + flash * 30);
      roundRectPath(ctx, bx + 5, y + h - 100, binW - 10, 82, 16);
      ctx.fill();
      ctx.restore();
      bigCounter(ctx, bx + binW / 2, y + h - 59, '×'+mult, '#ffffff', 46);
    });
    st.balls.forEach((b, i) => drawBall(ctx, b, i < 16));
    drawParts(ctx, st, dt);
    if (!s.story) bigCounter(ctx, x + w / 2, y + 150, String(st.score), '#ffffff', 56);
  }

  /* ================= 13. Фигура Лиссажу ================= */
  function lissajous(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const cx = x + w / 2, cy = y + h * 0.5;
    const A = w * 0.42, B = h * 0.36;
    const [st, dt] = getState('lissajous', w, h, s, t, () => ({
      rand: mulberry(111), phase: 0, loops: 0, hue: 190,
    }));
    // частоты медленно дрейфуют: узор никогда не повторяется дословно
    const fa = 3 + Math.sin(t * .21) * .85*(1-s.stage);
    const fb = 2 + Math.cos(t * .17) * .7*(1-s.stage);
    const delta = t * 0.11;
    if (dt > 0) {
      const prev = st.phase;
      st.phase += dt * 1.65;
      st.hue = (st.hue + dt * 14) % 360;
      if (Math.floor(st.phase / TAU) > Math.floor(prev / TAU)) {
        st.loops++;
        emit('gate', 0.6);
      }
    }
    const pt = p => [cx + Math.sin(fa * p + delta) * A, cy + Math.sin(fb * p) * B];
    // призрачные прошлые узоры
    const ghostCount = PERF.detail >= 1 ? 3 : PERF.detail >= 0.6 ? 2 : 1;
    for (let ghost = ghostCount; ghost >= 1; ghost--) {
      ctx.save();
      ctx.beginPath();
      const steps = Math.round(220 * PERF.detail);
      for (let i = 0; i <= steps; i++) {
        const p = i / steps * TAU;
        const gx = cx + Math.sin(fa * p + delta - ghost * 0.35) * A;
        const gy = cy + Math.sin(fb * p - ghost * 0.12) * B;
        i === 0 ? ctx.moveTo(gx, gy) : ctx.lineTo(gx, gy);
      }
      ctx.strokeStyle = hsl(st.hue + ghost * 45, 100, 62, 0.10);
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.restore();
    }
    // светящаяся кривая с градиентом по длине: сегменты режем по detail,
    // 340 отдельных stroke на кадр — главный расход этого эффекта
    const steps = Math.round(340 * PERF.detail);
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 1; i <= steps; i++) {
      const p0 = (i - 1) / steps * TAU, p1 = i / steps * TAU;
      const [x0, y0] = pt(p0), [x1, y1] = pt(p1);
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
      ctx.strokeStyle = hsl(st.hue + p1 * 57, 100, 64, 0.9);
      ctx.lineWidth = 7;
      ctx.shadowColor = hsl(st.hue + p1 * 57, 100, 62); ctx.shadowBlur = shadowVal(14);
      ctx.stroke();
    }
    ctx.restore();
    // шарик-головка бежит по фигуре, оставляя яркий след
    const headP = st.phase % TAU;
    for (let i = 26; i >= 0; i--) {
      const [px, py] = pt(headP - i * 0.028);
      const k = 1 - i / 27;
      ctx.beginPath();
      ctx.arc(px, py, 4 + 17 * s.size * k, 0, TAU);
      ctx.fillStyle = hsl(st.hue + headP * 57, 100, 70, k * 0.85);
      ctx.shadowColor = hsl(st.hue, 100, 65); ctx.shadowBlur = shadowVal(i === 0 ? 34 : 10);
      ctx.fill();
    }
    ctx.shadowBlur = 0;
    const [hx, hy] = pt(headP);
    ctx.beginPath(); ctx.arc(hx - 6, hy - 7, 6, 0, TAU);
    ctx.fillStyle = '#ffffff'; ctx.fill();
    drawParts(ctx, st, dt);
    if (!s.story) bigCounter(ctx, cx, y + h - 56, String(st.loops), '#ffffff', 56);
  }

  /* ================= 14. Маятники в ряд ================= */
  function pendulums(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const n = clamp(Math.round(s.count / 3), 8, 18);
    const [st, dt] = getState('pendulums', w, h, s, t, () => ({
      rand: mulberry(222), time: 0, cycles: 0,
    }));
    if (dt > 0) {
      st.time += dt;
      const cyc = Math.floor(st.time / 12);
      if (cyc > st.cycles) { st.cycles = cyc; emit('gate', 0.5); }
    }
    const topY = y + 92;
    const maxLen = h * 0.68;
    // балка
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.shadowColor = '#ffffff'; ctx.shadowBlur = shadowVal(12);
    ctx.beginPath(); ctx.moveTo(x + 50, topY); ctx.lineTo(x + w - 50, topY); ctx.stroke();
    ctx.restore();
    for (let i = 0; i < n; i++) {
      const px = x + w * (0.5 + (i - (n - 1) / 2) * 0.76 / Math.max(1, n - 1));
      const len = maxLen * (0.55 + 0.45 * i / Math.max(1, n - 1));
      // период зависит от длины: волна синхронизации расходится и сходится
      const period = lerp(2.4*Math.sqrt(len/maxLen)+i*.045,2.4,Math.pow(s.stage,6));
      const ang = Math.sin(st.time * TAU / period) * 0.46;
      const bx = px + Math.sin(ang) * len;
      const by = topY + Math.cos(ang) * len;
      const hue = (i * 360 / n + st.time * 9) % 360;
      const speedK = Math.abs(Math.cos(st.time * TAU / period));
      // дуга-следа
      ctx.save();
      ctx.beginPath();
      ctx.arc(px, topY, len, Math.PI / 2 - 0.46, Math.PI / 2 + 0.46);
      ctx.strokeStyle = hsl(hue, 100, 62, 0.13);
      ctx.lineWidth = 4;
      ctx.stroke();
      // нить
      ctx.beginPath(); ctx.moveTo(px, topY); ctx.lineTo(bx, by);
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.restore();
      // шарик
      const r = (17 + speedK * 5) * s.size;
      drawSpriteBall(ctx, bx, by, r, hue);
      // точка крепления
      ctx.beginPath(); ctx.arc(px, topY, 7, 0, TAU);
      ctx.fillStyle = '#ffffff'; ctx.fill();
    }
    drawParts(ctx, st, dt);
    if (!s.story) bigCounter(ctx, x + w / 2, y + h - 52, String(st.cycles), '#ffffff', 54);
  }

  const BLACK_AFTER = [0, 1, 3, 4, 5, 7, 8, 10, 11, 12];
  /* ================= 15. Пианино ================= */
  function piano(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const KEYS = 14;
    const kw = (w - 80) / KEYS;
    const keyTop = y + h * 0.46, keyH = h * 0.42;
    const keyX = i => x + 40 + i * kw + kw / 2;
    // мелодия по пентатонике, бесконечный цикл с вариациями
    const MELODY = [7, 9, 11, 9, 7, 5, 7, 4, 5, 7, 9, 7, 11, 12, 11, 9, 7, 9, 5, 4, 2, 4, 5, 7];
    const [st, dt] = getState('piano', w, h, s, t, () => ({
      rand: mulberry(333), idx: 0, from: MELODY[0], to: MELODY[1], p: 0,
      notes: 0, press: {}, ball: makeBall(keyX(MELODY[0]), keyTop - 20, 0, 0, 21 * s.size, 45),
    }));
    if (dt > 0) {
      const dist = Math.abs(st.to - st.from);
      const dur = 0.34 + dist * 0.055;
      st.p += dt / dur;
      if (st.p >= 1) {
        // приземление на клавишу: нота + нажатие
        st.idx = (st.idx + 1) % MELODY.length;
        st.from = st.to;
        st.to = MELODY[(st.idx + 1) % MELODY.length];
        st.p = 0;
        st.notes++;
        st.press[st.from] = 1;
        st.ball.hue = (st.from * 26) % 360;
        st.ball.squash = 1; st.ball.squashAng = Math.PI / 2;
        emit('note', st.from / (KEYS - 1));
        burst(st, keyX(st.from), keyTop + 10, st.ball.hue, 12, 300);
      }
      const bx = lerp(keyX(st.from), keyX(st.to), st.p);
      const arc = Math.sin(st.p * Math.PI) * Math.min(keyTop-y-50,105+dist*17+45*s.stage);
      st.ball.x = bx;
      st.ball.y = keyTop - 26 - arc;
      pushTrail(st.ball, bx, st.ball.y);
      Object.keys(st.press).forEach(k => {
        st.press[k] = Math.max(0, st.press[k] - dt * 3.2);
        if (st.press[k] <= 0) delete st.press[k];
      });
    }
    // белые клавиши: градиент один на все ненажатые, нажатая — плоский цвет
    if (!st.keyGrad || st.keyGradTop !== keyTop) {
      const g = ctx.createLinearGradient(0, keyTop, 0, keyTop + keyH);
      g.addColorStop(0, '#f8fafc'); g.addColorStop(1, '#cbd5e1');
      st.keyGrad = g; st.keyGradTop = keyTop;
    }
    for (let i = 0; i < KEYS; i++) {
      const press = st.press[i] || 0;
      const kx = x + 40 + i * kw;
      ctx.save();
      ctx.fillStyle = press > 0 ? hsl(i * 26, 100, 70) : st.keyGrad;
      ctx.shadowColor = press > 0 ? hsl(i * 26, 100, 62) : 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = shadowVal(press > 0 ? 34 : 8);
      roundRectPath(ctx, kx + 3, keyTop + press * 12, kw - 6, keyH - press * 12, 14);
      ctx.fill();
      ctx.restore();
    }
    // чёрные клавиши (паттерн 2-3)
    BLACK_AFTER.forEach(i => {
      const kx = x + 40 + (i + 1) * kw;
      ctx.save();
      ctx.fillStyle = '#111827';
      ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = shadowVal(10);
      roundRectPath(ctx, kx - kw * 0.3, keyTop, kw * 0.6, keyH * 0.58, 10);
      ctx.fill();
      ctx.restore();
    });
    drawBall(ctx, st.ball);
    drawParts(ctx, st, dt);
    if (!s.story) bigCounter(ctx, x + w / 2, y + 150, String(st.notes), '#ffffff', 62);
  }

  /* ================= 16. Чёрная дыра ================= */
  function blackHole(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const cx = x + w / 2, cy = y + h * 0.5;
    const coreR = Math.min(w,h)*(.085+.045*s.stage);
    const [st, dt] = getState('blackHole', w, h, s, t, () => ({
      rand: mulberry(444), balls: [], eaten: 0, spawnT: 0, spin: 0, flash: 0,
      cap: clamp(Math.round(s.count), 16, 90),
    }));
    if (dt > 0) {
      st.spin += dt * 1.9;
      st.flash = Math.max(0, st.flash - dt * 3);
      st.spawnT -= dt;
      if (st.spawnT <= 0 && st.balls.length < st.cap) {
        st.spawnT = 0.16;
        const a = st.rand() * TAU;
        const dist = Math.max(w, h) * (0.52 + st.rand() * 0.14);
        const px = cx + Math.cos(a) * dist, py = cy + Math.sin(a) * dist * 0.78;
        // касательная скорость: шарик закручивается по спирали
        const tang = 260 + st.rand() * 190;
        const b = makeBall(px, py, -Math.sin(a) * tang, Math.cos(a) * tang,
          (11 + st.rand() * 11) * s.size, st.rand() * 360);
        b.alpha = 0;
        st.balls.push(b);
      }
      for (let i = st.balls.length - 1; i >= 0; i--) {
        const b = st.balls[i];
        const dx = cx - b.x, dy = cy - b.y;
        const dist = Math.hypot(dx, dy) || 1;
        const pull = 2600000 / Math.max(9000, dist * dist) * 60;
        b.vx += dx / dist * pull * dt;
        b.vy += dy / dist * pull * dt;
        // лёгкое сопротивление, чтобы спираль не улетала в бесконечность
        b.vx *= (1 - 0.06 * dt); b.vy *= (1 - 0.06 * dt);
        stepBall(b, dt, 0);
        if (dist < coreR + b.r * 0.4) {
          st.balls.splice(i, 1);
          st.eaten++;
          st.flash = 1;
          burst(st, cx + dx / dist * -coreR, cy + dy / dist * -coreR, b.hue, 18, 420);
          emit('absorb', 0.5);
        } else if (dist > Math.max(w, h) * 0.95) {
          st.balls.splice(i, 1); // улетел — на его место родится новый
        }
      }
    }
    // аккреционный диск: вращающиеся дуги
    for (let ring = 5; ring >= 1; ring--) {
      const R = coreR * (1.7 + ring * 0.62);
      const hue = 28 + ring * 16;
      for (let seg = 0; seg < 3; seg++) {
        const a0 = st.spin * (1.6 - ring * 0.16) + seg * TAU / 3 + ring;
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(cx, cy, R * 1.55, R * 0.62, -0.28, a0, a0 + 1.5);
        ctx.strokeStyle = hsl(hue, 100, 60, 0.30 + (5 - ring) * 0.11);
        ctx.lineWidth = 13 - ring;
        ctx.lineCap = 'round';
        ctx.shadowColor = hsl(hue, 100, 60); ctx.shadowBlur = shadowVal(18);
        ctx.stroke();
        ctx.restore();
      }
    }
    st.balls.forEach((b, i) => drawBall(ctx, b, i < 34));
    // ядро и фотонное кольцо
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, coreR * 1.24, 0, TAU);
    ctx.strokeStyle = hsl(42, 100, 66 + st.flash * 22);
    ctx.lineWidth = 7;
    ctx.shadowColor = hsl(42, 100, 62); ctx.shadowBlur = shadowVal(36 + st.flash * 50);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, coreR, 0, TAU);
    ctx.fillStyle = '#000000';
    ctx.shadowBlur = 0;
    ctx.fill();
    ctx.restore();
    drawParts(ctx, st, dt);
    if (!s.story) bigCounter(ctx, cx, y + h - 56, String(st.eaten), '#ffffff', 58);
  }

  /* ================= 17. Змейка из шариков ================= */
  function snake(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const m = 46, ax = x + m, ay = y + 120, aw = w - m * 2, ah = h - 120 - 100;
    const [st, dt] = getState('snake', w, h, s, t, () => {
      const rand = mulberry(555);
      const foods = [];
      for (let i = 0; i < 7; i++) foods.push({ x: ax + rand() * aw, y: ay + rand() * ah, hue: rand() * 360, pulse: rand() * TAU });
      return {
        rand, foods, eaten: 0, len: 16, hue: 130,
        head: { x: ax + aw / 2, y: ay + ah / 2, ang: 0 },
        history: [],
      };
    });
    if (dt > 0) {
      const head = st.head;
      // цель: ближайшая еда, руление плавное
      let target = null, best = 1e12;
      st.foods.forEach(f => {
        const d = (f.x - head.x) ** 2 + (f.y - head.y) ** 2;
        if (d < best) { best = d; target = f; }
      });
      if (target) {
        const want = Math.atan2(target.y - head.y, target.x - head.x);
        const turn = clamp(angDiff(want, head.ang), -5 * dt, 5 * dt);
        head.ang += turn + Math.sin(t * 2.2) * 0.35 * dt; // лёгкий вихляж
      }
      const speed = 430+140*s.stage;
      head.x += Math.cos(head.ang) * speed * dt;
      head.y += Math.sin(head.ang) * speed * dt;
      // отскок от стен арены
      if (head.x < ax + 24) { head.x = ax + 24; head.ang = Math.PI - head.ang; }
      if (head.x > ax + aw - 24) { head.x = ax + aw - 24; head.ang = Math.PI - head.ang; }
      if (head.y < ay + 24) { head.y = ay + 24; head.ang = -head.ang; }
      if (head.y > ay + ah - 24) { head.y = ay + ah - 24; head.ang = -head.ang; }
      st.history.unshift({ x: head.x, y: head.y });
      const maxHist = 1400;
      if (st.history.length > maxHist) st.history.length = maxHist;
      st.hue = (st.hue + dt * 22) % 360;
      // поедание
      for (let i = st.foods.length - 1; i >= 0; i--) {
        const f = st.foods[i];
        f.pulse += dt * 6;
        if (Math.hypot(f.x - head.x, f.y - head.y) < 42) {
          st.foods.splice(i, 1);
          st.eaten++;
          st.len = Math.min(64, st.len + 2);
          burst(st, f.x, f.y, f.hue, 20, 360);
          emit('eat', 0.6);
          st.foods.push({ x: ax + st.rand() * aw, y: ay + st.rand() * ah, hue: st.rand() * 360, pulse: 0 });
        }
      }
    }
    // арена
    ctx.save();
    ctx.strokeStyle = rgba(s.color2, 0.8); ctx.lineWidth = 7;
    ctx.shadowColor = s.color2; ctx.shadowBlur = shadowVal(16);
    roundRectPath(ctx, ax, ay, aw, ah, 42); ctx.stroke();
    ctx.restore();
    // еда
    st.foods.forEach(f => {
      const r = 15 + Math.sin(f.pulse) * 4;
      drawSpriteBall(ctx, f.x, f.y, r, f.hue);
    });
    // тело: шарики по истории траектории через равные расстояния, от хвоста к голове
    const bodyPts = [];
    {
      let acc = 0, need = 0;
      for (let i = 0; i < st.history.length && bodyPts.length < st.len; i++) {
        if (i > 0) acc += Math.hypot(st.history[i].x - st.history[i - 1].x, st.history[i].y - st.history[i - 1].y);
        if (acc >= need) { bodyPts.push(st.history[i]); need = acc + 27; }
      }
      while (bodyPts.length < st.len && st.history.length) bodyPts.push(st.history[st.history.length - 1]);
    }
    for (let i = st.len - 1; i >= 0; i--) {
      const p = bodyPts[i];
      if (!p) continue;
      const k = 1 - i / Math.max(1, st.len);
      const r = (9 + 15 * k) * s.size;
      const hue = (st.hue + i * 7) % 360;
      drawSpriteBall(ctx, p.x, p.y, r, hue);
      if (i === 0) {
        // глаза
        const ex = Math.cos(st.head.ang), ey = Math.sin(st.head.ang);
        const px2 = -ey, py2 = ex;
        [-1, 1].forEach(side => {
          const exx = p.x + ex * r * 0.42 + px2 * side * r * 0.42;
          const eyy = p.y + ey * r * 0.42 + py2 * side * r * 0.42;
          ctx.beginPath(); ctx.arc(exx, eyy, r * 0.30, 0, TAU);
          ctx.fillStyle = '#ffffff'; ctx.fill();
          ctx.beginPath(); ctx.arc(exx + ex * r * 0.12, eyy + ey * r * 0.12, r * 0.15, 0, TAU);
          ctx.fillStyle = '#111827'; ctx.fill();
        });
      }
    }
    drawParts(ctx, st, dt);
    if (!s.story) bigCounter(ctx, x + w / 2, y + h - 52, String(st.eaten), '#ffffff', 56);
  }

  /* ================= 18. Гонка двух шариков ================= */
  function race(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const GOAL = clamp(Math.round(s.count/5),4,12); // колец на раунд
    const [st, dt] = getState('race', w, h, s, t, () => {
      const rand = mulberry(666);
      const mkRacer = hue => ({
        hue, rings: [], base: 0, current: 0, escaped: 0, shift: 0,
        ball: makeBall(0, 0, 330, -160, 19 * s.size, hue),
      });
      return {
        rand, score: [0, 0], round: 1, phase: 'run', phaseT: 0, winner: -1,
        racers: [mkRacer(hexHue(s.color1)), mkRacer(hexHue(s.color2))], slowmo: 1,
      };
    });
    const cy = y + h * 0.58;
    const centers = [x + w * 0.25, x + w * 0.75];
    const R0 = Math.min(w * 0.185, h * 0.255);
    const spacing = 15;
    const visible = 4;

    const ringAt = (r, idx) => {
      while (r.base + r.rings.length <= idx) {
        const i = r.base + r.rings.length;
        r.rings.push({
          gap: st.rand() * TAU,
          speed: (0.7 + st.rand() * 1.0) * (i % 2 ? -1 : 1),
        });
      }
      return r.rings[idx - r.base];
    };
    const resetRound = () => {
      st.racers.forEach((r, i) => {
        r.rings = []; r.base = 0; r.current = 0; r.escaped = 0; r.shift = 0;
        r.ball = makeBall(centers[i] - 34, cy - 54, i === 0 ? 340 : -340, -150, 19 * s.size, r.hue);
        r.ball.alpha = 0;
      });
      st.phase = 'run'; st.phaseT = 0; st.winner = -1; st.slowmo = 1;
    };
    if (st.racers[0].ball.x === 0 && st.racers[0].ball.y === 0) resetRound();

    // камбэк: отстающему прорезь шире, лидеру чуть уже
    const gapMult = i => {
      const diff = st.score[1 - i] - st.score[i];
      return clamp(1 + diff * 0.14, 0.82, 1.5);
    };

    if (dt > 0) {
      // замедление на финише: кто-то у последнего кольца
      const nearFinish = st.racers.some(r => r.escaped >= GOAL - 1);
      const targetSlow = st.phase === 'celebrate' ? 0.35 : (nearFinish ? 0.5 : 1);
      st.slowmo = lerp(st.slowmo, targetSlow, clamp(dt * 5, 0, 1));
      const sdt0 = dt * st.slowmo;

      if (st.phase === 'celebrate') {
        st.phaseT += dt;
        if (st.phaseT > 1.7) { st.round++; resetRound(); }
      }

      st.racers.forEach((r, i) => {
        const cx = centers[i];
        ringAt(r, r.current + visible + 2);
        if (r.current - r.base > 80) {
          const drop = r.current - r.base - 8;
          r.rings.splice(0, drop); r.base += drop;
        }
        r.rings.forEach(ring => { ring.gap += ring.speed * sdt0; });
        const cur = ringAt(r, r.current);
        if (cur && st.phase === 'run') {
          const ba = Math.atan2(r.ball.y - cy, r.ball.x - cx);
          cur.gap += clamp(angDiff(ba, cur.gap), -1.5 * sdt0, 1.5 * sdt0);
        }
        r.shift = Math.max(0, r.shift - sdt0 * 2.6);
        const sub = 3, sdt = sdt0 / sub;
        for (let k = 0; k < sub; k++) {
          stepBall(r.ball, sdt, 880);
          keepSpeed(r.ball, 450, 880);
          if (st.phase !== 'run') {
            collideRing(st, r.ball, cx, cy, R0, 0, 0, 0.95);
            continue;
          }
          const ring = ringAt(r, r.current);
          const gapHalf = Math.atan2(r.ball.r * 4.2 * gapMult(i), R0);
          const res = collideRing(st, r.ball, cx, cy, R0, ring.gap, gapHalf, 0.95);
          if (res === 'escape') {
            burst(st, r.ball.x, r.ball.y, r.hue, 40, 520);
            r.escaped++;
            r.current++;
            r.shift = 1;
            const dx = r.ball.x - cx, dy = r.ball.y - cy;
            const d = Math.hypot(dx, dy) || 1;
            const target = R0 - r.ball.r - 6;
            r.ball.x = cx + dx / d * target;
            r.ball.y = cy + dy / d * target;
            if (r.escaped >= GOAL && st.phase === 'run') {
              // финиш раунда
              st.winner = i;
              st.score[i]++;
              st.phase = 'celebrate';
              st.phaseT = 0;
              burst(st, cx, cy, r.hue, 150, 820);
              burst(st, x + w / 2, y + 140, 50, 90, 680);
              emit('win', i === 0 ? 0.3 : 0.7);
            }
          }
        }
      });
    }

    // разделитель арен
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 4; ctx.setLineDash([14, 16]);
    ctx.beginPath(); ctx.moveTo(x + w / 2, y + 210); ctx.lineTo(x + w / 2, y + h - 110); ctx.stroke();
    ctx.restore();

    st.racers.forEach((r, i) => {
      const cx = centers[i];
      for (let k = visible; k >= 0; k--) {
        const ring = ringAt(r, r.current + k);
        const R = R0 + (k + r.shift) * spacing;
        const gapHalf = Math.atan2(r.ball.r * 4.2 * gapMult(i), R);
        const alpha = k === 0 ? 1 : clamp(1 - k / (visible + 1), 0.25, 0.9);
        drawRing(ctx, cx, cy, R, ring.gap, gapHalf, k === 0 ? 11 : 8,
          hsl(r.hue + k * 22, 100, 62, alpha), k === 0 ? 22 : 10);
      }
      drawBall(ctx, r.ball);
      // прогресс раунда: точки-кольца
      for (let k = 0; k < GOAL; k++) {
        const px = cx + (k - (GOAL - 1) / 2) * 34;
        ctx.beginPath(); ctx.arc(px, y + h - 118, 11, 0, TAU);
        ctx.fillStyle = k < r.escaped ? hsl(r.hue, 100, 62) : 'rgba(255,255,255,0.18)';
        ctx.shadowColor = hsl(r.hue, 100, 62);
        ctx.shadowBlur = shadowVal(k < r.escaped ? 16 : 0);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      bigCounter(ctx, cx, y + h - 58, String(r.escaped), hsl(r.hue, 100, 70), 52);
    });
    drawParts(ctx, st, dt);

    // табло счёта цифрами двух цветов
    bigCounter(ctx, x + w / 2 - 118, y + 122, String(st.score[0]), hsl(st.racers[0].hue, 100, 68), 118);
    bigCounter(ctx, x + w / 2, y + 122, ':', 'rgba(255,255,255,0.85)', 96);
    bigCounter(ctx, x + w / 2 + 118, y + 122, String(st.score[1]), hsl(st.racers[1].hue, 100, 68), 118);
    // корона победителю раунда — вспышка над его счётом
    if (st.phase === 'celebrate' && st.winner >= 0) {
      const wx = x + w / 2 + (st.winner === 0 ? -118 : 118);
      ctx.save();
      ctx.beginPath(); ctx.arc(wx, y + 122, 86 + Math.sin(t * 14) * 7, 0, TAU);
      ctx.strokeStyle = hsl(st.racers[st.winner].hue, 100, 68);
      ctx.lineWidth = 8;
      ctx.shadowColor = hsl(st.racers[st.winner].hue, 100, 62); ctx.shadowBlur = shadowVal(34);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Одна шкала для предпросмотра, экспорта и воркера. Старые симуляции
  // продолжают считать результат по физике, новые сцены допускают seek.
  const challenges = window.makeChallenges({clamp, lerp, hsl, hexHue, drawSpriteBall, mulberry});
  let timeline = null, activeState;
  function score(id, st) {
    switch (id) {
      case 'ring-escape': return 'Пройдено колец   '+st.escaped;
      case 'doubler': case 'collision': case 'gates':
        return 'Создано шариков   '+(st.total ?? st.produced);
      case 'grow': case 'shrink': return 'Размер   '+st.pct+'%';
      case 'shatter': return 'Разбито колец   '+st.current;
      case 'shrink-ring': return 'Раунды   '+st.rounds;
      case 'web': return 'Отскоки   '+st.bounces;
      case 'paint': return 'Закрашено   '+Math.min(100,Math.round(st.cells.size/st.total*100))+'%';
      case 'spiral-run': return 'Очки   '+(st.points||0);
      case 'spiral-multiply': return 'Умножения   '+st.multiplies;
      case 'plinko': return 'Очки   '+st.score;
      case 'lissajous': return 'Обороты   '+st.loops;
      case 'pendulums': return 'Волны   '+st.cycles;
      case 'piano': return 'Ноты   '+st.notes;
      case 'black-hole': return 'Поглощено   '+st.eaten;
      case 'snake': return 'Съедено   '+st.eaten;
      case 'race': {
        const [l,r]=st.racers;
        const lead=st.score[0]-st.score[1] || l.escaped-r.escaped;
        return st.finished ? (lead===0?'Ничья':lead>0?'Победа слева':'Победа справа') :
          'Раунд '+st.round+'   •   '+l.escaped+' : '+r.escaped;
      }
    }
  }

  function drawStage(fx,ctx,x,y,w,h,t,s,progress) {
    const timed = s.story && s.duration>0;
    const press = fx.id==='press' ? window.PressItems.timing(s) : null;
    const pos = timed ? clamp(progress||0,0,1) : (t/(press?.duration||18))%1;
    const end = press ? press.end : timed ? 1-clamp(.95/s.duration,.012,.12) : .94;
    const p = Math.min(1,pos/end);
    const key = [fx.id,s.story,s.duration,s.count,s.size,s.pressCycles,s.pressMaterial,s.pressSlow,s.pressSeed,w,h].join('|');
    if (!timeline || timeline.key!==key || pos<timeline.pos-.001 || t<timeline.t) {
      timeline={key,pos,t,finish:false};
      if (!fx.challenge) for(const id in states) delete states[id];
    }
    const tl=timeline;
    tl.t=t; tl.pos=pos;
    const top=Math.min(88,h*.16);
    const settings={...s,stage:p,finale:clamp((pos-end)/(1-end),0,1),story:!!s.story};
    let label,customHeader;
    if(fx.challenge) {
      zoneBg(ctx,x,y,w,h,s);
      const clock=timed ? pos*s.duration*(s.baseSpeed||1) : t;
      // Меняем темп внутри отрезка, сохраняя обе крайние точки.
      const pace = timed ? p + clamp((s.baseSpeed||1)-1,-.9,.9)*p*(1-p) : p;
      const [caption,event,sound,header]=fx.draw(ctx,x,y+top,w,h-top,clock,settings,pace);
      label=caption;customHeader=header;
      if(tl.event!==undefined && event>tl.event && sound && p<1) emit(sound,.3+p*.6);
      tl.event=event;
    } else {
      // На низких зонах сохраняем минимальную высоту для физики Плинко и гонки.
      const scale=Math.min(1,(h-top)/560);
      ctx.save(); ctx.translate(x,y+top); ctx.scale(scale,scale);
      if(p===1 && tl.stop===undefined) tl.stop=t;
      fx.draw(ctx,0,0,w/scale,(h-top)/scale,tl.stop??t,settings,p);
      ctx.restore();
      activeState.finished=p===1;
      label=score(fx.id,activeState);
    }
    if(p===1 && !tl.finish) { emit('win',1); tl.finish=true; }
    ctx.save(); ctx.translate(x,y);
    if(customHeader) customHeader(w,top);
    else {
      ctx.fillStyle='#080d1e'; ctx.fillRect(0,0,w,top);
      const gradient=ctx.createLinearGradient(0,0,w,0);
      gradient.addColorStop(0,s.color1); gradient.addColorStop(1,s.color2);
      ctx.fillStyle='#283047'; ctx.fillRect(0,top-8,w,8);
      ctx.fillStyle=gradient; ctx.fillRect(0,top-8,w*p,8);
      ctx.font='900 '+Math.round(top*.61)+'px Arial, sans-serif';
      ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.fillStyle=p===1?'#ffde72':'#f5f9ff';
      ctx.fillText(label,w*.47,top*.47,w*.81);
    }
    if(p===1) {
      const k=(pos-end)/(1-end);
      for(let j=0;j<42;j++) {
        const u=(j*173)%w,v=top+h*(k*k*1.25-(j%8)*.055);
        ctx.fillStyle=hsl(j*41,98,68,1-k);
        ctx.fillRect(u,v,10,19);
      }
    }
    ctx.restore();
  }

  window.FX = {
    list: [
      ...challenges,
      { id: 'ring-escape', name: 'Побег из колец', icon: '⭕', draw: ringEscape },
      { id: 'doubler',     name: 'Удвоение ×2',    icon: '🫧', draw: doubler },
      { id: 'gates',       name: 'Ворота ×10',     icon: '🚪', draw: gates },
      { id: 'collision',   name: 'Столкновения',   icon: '💥', draw: collision },
      { id: 'grow',        name: 'Растущий шарик', icon: '🎈', draw: grow },
      { id: 'shrink',      name: 'Уменьшение',     icon: '🔻', draw: shrink },
      { id: 'shatter',     name: 'Разрушение',     icon: '🧩', draw: shatter },
      { id: 'shrink-ring', name: 'Сжимающееся кольцо', icon: '⏱️', draw: shrinkRing },
      { id: 'web',         name: 'Паутина',        icon: '🕸️', draw: web },
      { id: 'paint',       name: 'Закрашивание',   icon: '🎨', draw: paint },
      { id: 'spiral-run',  name: 'Спираль к центру', icon: '🌀', draw: spiralRun },
      { id: 'spiral-multiply', name: 'Спираль ×N', icon: '🔴', draw: spiralMultiply },
      { id: 'plinko',      name: 'Плинко',         icon: '🔺', draw: plinko },
      { id: 'lissajous',   name: 'Лиссажу',        icon: '〰️', draw: lissajous },
      { id: 'pendulums',   name: 'Маятники',       icon: '🕰️', draw: pendulums },
      { id: 'piano',       name: 'Пианино',        icon: '🎹', draw: piano },
      { id: 'black-hole',  name: 'Чёрная дыра',    icon: '🕳️', draw: blackHole },
      { id: 'snake',       name: 'Змейка',         icon: '🐍', draw: snake },
      { id: 'race',        name: 'Гонка',          icon: '🏁', draw: race },
    ],
    draw(id, ctx, x, y, w, h, t, s, progress) {
      const fx = this.list.find(f => f.id === id) || this.list.find(f => f.id === 'ring-escape');
      ctx.save();
      ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      if (s.story || fx.challenge) drawStage(fx,ctx,x,y,w,h,t,s,progress);
      else fx.draw(ctx,x,y,w,h,t,{...s,stage:0},progress);
      ctx.restore();
    },
    setPerf,
    // сброс состояния всех эффектов: офлайн-экспорт стартует детерминированно с нуля
    reset() {
      timeline = activeState = null;
      for (const id in states) delete states[id];
    },
    // при смене эффекта старые состояния не держим: эффекты с шариками,
    // частицами и кэшами треков — лишняя память на длинном сеансе
    keepOnly(fxId) {
      timeline = activeState = null;
      const map = {
        'ring-escape': 'ringEscape', 'shrink-ring': 'shrinkRing',
        'spiral-run': 'spiralRun', 'spiral-multiply': 'spiralMultiply',
        'black-hole': 'blackHole',
      };
      const keep = map[fxId] || fxId;
      for (const id in states) if (id !== keep) delete states[id];
    },
  };
})();

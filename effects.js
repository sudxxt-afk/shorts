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
  function hsl(h, s, l, a) {
    return `hsla(${((h % 360) + 360) % 360},${s}%,${l}%,${a === undefined ? 1 : a})`;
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

  /* ---------- состояние эффектов ---------- */
  const states = {};
  function getState(id, w, h, s, t, init) {
    const key = [Math.round(w), Math.round(h), Math.round(s.count), Math.round(s.size * 20)].join('|');
    let st = states[id];
    if (!st || st.key !== key || t < st.lastT - 0.001) {
      st = init(w, h, s);
      st.key = key;
      st.lastT = t;
      st.parts = st.parts || [];
      st.rand = st.rand || mulberry(1234567 + id.length * 99991);
      states[id] = st;
      return [st, 0];
    }
    const dt = clamp(t - st.lastT, 0, 0.05);
    st.lastT = t;
    return [st, dt];
  }

  /* ---------- общие рисовалки ---------- */
  function zoneBg(ctx, x, y, w, h, s) {
    const g = ctx.createRadialGradient(x + w / 2, y + h / 2, 40, x + w / 2, y + h / 2, Math.max(w, h) * 0.75);
    g.addColorStop(0, rgba(s.bg, 0.88));
    g.addColorStop(0.55, 'rgba(5,5,12,0.96)');
    g.addColorStop(1, '#000000');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    // едва заметная сетка точек
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    const step = 54;
    for (let px = x + step / 2; px < x + w; px += step) {
      for (let py = y + step / 2; py < y + h; py += step) {
        ctx.beginPath(); ctx.arc(px, py, 2.2, 0, TAU); ctx.fill();
      }
    }
  }


  function bigCounter(ctx, cx, cy, text, color, size) {
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `900 ${size || 120}px Arial, sans-serif`;
    ctx.shadowColor = color; ctx.shadowBlur = 34;
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.92;
    ctx.fillText(text, cx, cy);
    ctx.restore();
  }

  function burst(st, px, py, hue, n, power) {
    for (let i = 0; i < n; i++) {
      const a = st.rand() * TAU;
      const v = (0.25 + st.rand() * 0.95) * (power || 380);
      st.parts.push({
        x: px, y: py,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v - 90,
        life: 0.55 + st.rand() * 0.65, age: 0,
        r: 3 + st.rand() * 7,
        hue: hue + (st.rand() - 0.5) * 70,
        rect: st.rand() > 0.55,
        rot: st.rand() * TAU, vr: (st.rand() - 0.5) * 16,
      });
    }
    if (st.parts.length > 700) st.parts.splice(0, st.parts.length - 700);
  }

  function drawParts(ctx, st, dt) {
    for (let i = st.parts.length - 1; i >= 0; i--) {
      const p = st.parts[i];
      p.age += dt;
      if (p.age >= p.life) { st.parts.splice(i, 1); continue; }
      p.vy += 780 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.rot += p.vr * dt;
      const a = 1 - p.age / p.life;
      ctx.save();
      ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillStyle = hsl(p.hue, 100, 64, a);
      ctx.shadowColor = hsl(p.hue, 100, 60, a); ctx.shadowBlur = 10;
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
    b.trail.push({ x: b.x, y: b.y });
    if (b.trail.length > 20) b.trail.shift();
  }

  function drawBall(ctx, b, withTrail) {
    const alpha = b.alpha === undefined ? 1 : b.alpha;
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (withTrail !== false && b.trail.length > 2) {
      for (let i = 0; i < b.trail.length; i++) {
        const p = b.trail[i];
        const k = i / b.trail.length;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1.5, b.r * 0.62 * k), 0, TAU);
        ctx.fillStyle = hsl(b.hue + (1 - k) * 90, 100, 62, k * 0.34);
        ctx.fill();
      }
    }
    const sq = b.squash * 0.34;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.squashAng);
    ctx.scale(1 - sq, 1 + sq * 0.72);
    ctx.shadowColor = hsl(b.hue, 100, 62, 0.95);
    ctx.shadowBlur = 26 + b.flash * 34;
    const g = ctx.createRadialGradient(-b.r * 0.38, -b.r * 0.42, b.r * 0.12, 0, 0, b.r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.32, hsl(b.hue, 100, 72 + b.flash * 18));
    g.addColorStop(1, hsl(b.hue, 96, 48));
    ctx.beginPath(); ctx.arc(0, 0, b.r, 0, TAU);
    ctx.fillStyle = g; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(-b.r * 0.36, -b.r * 0.42, b.r * 0.2, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  // Мягкий лимит шариков: при переполнении самые старые растворяются,
  // поток рождений не останавливается никогда.
  function recycleBalls(st, cap) {
    const alive = st.balls.filter(b => !b.fading);
    if (alive.length > cap) {
      alive.sort((a, b) => b.age - a.age)
        .slice(0, alive.length - cap)
        .forEach(b => { b.fading = 0.0001; });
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
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    if (glow) { ctx.shadowColor = color; ctx.shadowBlur = glow; }
    ctx.stroke();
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
      st.rings.forEach(r => { r.gap += r.speed * dt; });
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
    bigCounter(ctx, cx, y + h - 62, String(st.escaped), '#ffffff', 58);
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
    const gateHalf = 0.72;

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
            st.doubles++; st.total++;
            burst(st, cx + Math.cos(ang) * R, cy + Math.sin(ang) * R, 130, 16, 340);
          }
        }
      });
      st.balls.push(...newborn);
      // столкновения шариков между собой (пока их немного)
      if (st.balls.length <= 80) collidePairs(st.balls);
      // лимит мягкий: старые растворяются, удвоение идёт вечно
      recycleBalls(st, st.cap);
    }

    drawRing(ctx, cx, cy, R, 0, 0, 10, rgba(s.color2, 0.95), 20);
    // ворота ×2
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, st.gate - gateHalf, st.gate + gateHalf);
    ctx.strokeStyle = '#22ff88'; ctx.lineWidth = 17; ctx.lineCap = 'round';
    ctx.shadowColor = '#22ff88'; ctx.shadowBlur = 30;
    ctx.stroke();
    ctx.restore();
    const gx = cx + Math.cos(st.gate) * (R + 44), gy = cy + Math.sin(st.gate) * (R + 44);
    bigCounter(ctx, clamp(gx, x + 70, x + w - 70), clamp(gy, y + 60, y + h - 40), '2', '#22ff88', 62);

    st.balls.forEach((b, i) => drawBall(ctx, b, i < 26));
    drawParts(ctx, st, dt);
    bigCounter(ctx, cx, y + h - 58, String(st.total), '#ffffff', 58);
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
      { y: y + h * 0.62, segs: [{ to: 0.45, mult: 2, hue: 130 }, { to: 0.56, mult: 10, hue: 330 }, { to: 1, mult: 5, hue: 45 }] },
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
            if (clones > 0) burst(st, b.x, row.y, seg.hue, 12 + seg.mult * 2, 300);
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
        ctx.shadowColor = hsl(seg.hue, 100, 60); ctx.shadowBlur = 22;
        ctx.beginPath(); ctx.moveTo(sx + 8, row.y); ctx.lineTo(ex - 8, row.y); ctx.stroke();
        ctx.restore();
        bigCounter(ctx, (sx + ex) / 2, row.y - 40, String(seg.mult), hsl(seg.hue, 100, 68), 52);
        from = seg.to;
      });
    });
    st.balls.forEach((b, i) => drawBall(ctx, b, i < 20));
    drawParts(ctx, st, dt);
    bigCounter(ctx, x + w / 2, y + 150, String(st.produced), '#ffffff', 64);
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
        keepSpeed(b, 500, 640);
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
              st.total++;
            }
          }
        }
      }
      st.balls.push(...newborn);
      // лимит мягкий: старые растворяются, каскад продолжается вечно
      recycleBalls(st, st.cap);
    }

    ctx.save();
    ctx.strokeStyle = rgba(s.color2, 0.9); ctx.lineWidth = 8;
    ctx.shadowColor = s.color2; ctx.shadowBlur = 18;
    roundRectPath(ctx, ax, ay, aw, ah, 42); ctx.stroke();
    ctx.restore();
    st.balls.forEach((b, i) => drawBall(ctx, b, i < 30));
    drawParts(ctx, st, dt);
    bigCounter(ctx, x + w / 2, y + h - 52, String(st.total), '#ffffff', 50);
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
    if (dt > 0) {
      const startR = 18 * s.size, maxR = R * 0.7;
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
          if (st.phase === 'grow') {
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
    drawRing(ctx, cx, cy, R, 0, 0, 10, rgba(s.color2, 0.95), 20);
    const pct = Math.round(st.ball.r / R * 100);
    bigCounter(ctx, cx, cy, pct + '%', 'rgba(255,255,255,0.20)', 150);
    drawBall(ctx, st.ball);
    drawParts(ctx, st, dt);
    bigCounter(ctx, cx, y + h - 56, String(st.bounces), '#ffffff', 56);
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
          if (st.phase === 'shrink') {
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
    const pct = Math.max(0, Math.round(st.ball.r / startR * 100));
    bigCounter(ctx, cx, cy, pct + '%', 'rgba(255,255,255,0.20)', 130);
    bigCounter(ctx, cx, y + h - 56, String(st.bounces), '#ffffff', 52);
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
      st.rot += dt * 0.22;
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
                st.destroyed++;
                burst(st, cx + Math.cos(ang) * R0, cy + Math.sin(ang) * R0, 25, 26, 460);
              } else {
                burst(st, cx + Math.cos(ang) * R0, cy + Math.sin(ang) * R0, 45, 8, 280);
              }
            }
          }
        }
      }
    }

    // внешние кольца (следующие уровни)
    for (let lvl = 4; lvl >= 1; lvl--) {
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
      ctx.arc(cx, cy, R0, a0 + 0.025, a0 + TAU / SEG - 0.025);
      ctx.strokeStyle = hsl(hue, 100, st.segs[i] >= 2 ? 60 : 56);
      ctx.lineWidth = 15; ctx.lineCap = 'round';
      ctx.shadowColor = hsl(hue, 100, 60); ctx.shadowBlur = 16;
      ctx.stroke();
      ctx.restore();
    }
    drawBall(ctx, st.ball);
    drawParts(ctx, st, dt);
    bigCounter(ctx, cx, y + h - 56, String(st.current + 1), '#ffffff', 50);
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
      st.gap += dt * (0.55 + k * 0.7);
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

    bigCounter(ctx, cx, cy, pct + '%', k > 0.72 ? 'rgba(255,60,60,0.34)' : 'rgba(255,255,255,0.20)', 170);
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
    bigCounter(ctx, cx, y + h - 56, String(st.rounds), '#ffffff', 58);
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
          if (st.bounces % 90 === 0) {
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
    ctx.shadowColor = s.color2; ctx.shadowBlur = 16;
    roundRectPath(ctx, ax, ay, aw, ah, 42); ctx.stroke();
    ctx.restore();
    // линии паутины
    const pts = st.points;
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 1; i < pts.length; i++) {
      const a = i / pts.length;
      ctx.beginPath();
      ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
      ctx.lineTo(pts[i].x, pts[i].y);
      ctx.strokeStyle = hsl(pts[i].hue, 100, 64, 0.16 + a * 0.8);
      ctx.lineWidth = 2.5 + a * 3.5;
      ctx.shadowColor = hsl(pts[i].hue, 100, 62, a); ctx.shadowBlur = 8;
      ctx.stroke();
      if (i >= 6) { // хорды через несколько точек — геометрическая паутина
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
    bigCounter(ctx, x + w / 2, y + h - 52, String(st.bounces), '#ffffff', 54);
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
        const rad = Math.max(1, Math.round(st.ball.r / cell));
        for (let oy = -rad; oy <= rad; oy++) {
          for (let ox = -rad; ox <= rad; ox++) {
            if (ox * ox + oy * oy > rad * rad + 1) continue;
            const px = (gx + ox) * cell, py = (gy + oy) * cell;
            if (Math.hypot(px, py) < R - 6) st.cells.set((gx + ox) + ':' + (gy + oy), st.ball.hue);
          }
        }
      }
      // круг закрашен — старые клетки мягко растворяются, шарик красит заново
      if (!st.dissolving && st.cells.size / st.total > 0.93) {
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

    // закрашенные клетки
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.clip();
    st.cells.forEach((hue, key) => {
      const [gx, gy] = key.split(':').map(Number);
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
    bigCounter(ctx, cx, y + h - 56, pct + '%', '#ffffff', 66);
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
            b.flash = 1;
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
        b.trail.push({ x: px, y: py });
        if (b.trail.length > 20) b.trail.shift();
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
      ctx.shadowColor = hsl(p1 * 360, 100, 60); ctx.shadowBlur = 12;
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
      ctx.shadowColor = hsl(hue, 100, 62); ctx.shadowBlur = 16;
      ctx.stroke();
      ctx.restore();
      bigCounter(ctx, gx, gy, label, hsl(hue, 100, 72), 34);
    });
    // центр-портал
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, 30 + Math.sin(t * 5) * 4, 0, TAU);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 42;
    ctx.fill();
    ctx.restore();

    st.balls.forEach(b => drawBall(ctx, b));
    drawParts(ctx, st, dt);
    bigCounter(ctx, cx, y + h - 56, String(st.laps), '#ffffff', 56);
  }

  /* ================= 12. Плинко ================= */
  function plinko(ctx, x, y, w, h, t, s) {
    zoneBg(ctx, x, y, w, h, s);
    const [st, dt] = getState('plinko', w, h, s, t, () => ({
      rand: mulberry(78787), balls: [], spawnT: 0, score: 0, dropped: 0, binFlash: {},
    }));
    const rows = 8, cols = 9;
    const topY = y + 170, botY = y + h - 128;
    const pegs = [];
    for (let r = 0; r < rows; r++) {
      const n = cols - (r % 2);
      for (let c = 0; c < n; c++) {
        pegs.push({
          x: x + w * (0.5 + (c - (n - 1) / 2) * 0.105),
          y: topY + (botY - topY) * r / (rows - 1),
          hue: (r * 45 + c * 22) % 360, flash: 0,
        });
      }
    }
    const bins = [10, 2, 5, 0, 5, 2, 10];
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
            peg.flash = 1;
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
      ctx.shadowColor = hsl(peg.hue, 100, 62); ctx.shadowBlur = 14 + peg.flash * 22;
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
      ctx.shadowColor = hsl(hue, 100, 60); ctx.shadowBlur = 12 + flash * 30;
      roundRectPath(ctx, bx + 5, y + h - 100, binW - 10, 82, 16);
      ctx.fill();
      ctx.restore();
      bigCounter(ctx, bx + binW / 2, y + h - 59, String(mult), '#ffffff', 46);
    });
    st.balls.forEach((b, i) => drawBall(ctx, b, i < 16));
    drawParts(ctx, st, dt);
    bigCounter(ctx, x + w / 2, y + 150, String(st.score), '#ffffff', 56);
  }

  window.FX = {
    list: [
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
      { id: 'plinko',      name: 'Плинко',         icon: '🔺', draw: plinko },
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

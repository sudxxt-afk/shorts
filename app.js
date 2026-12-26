/* Shorts Залипалки — редактор. Всё локально, экспорт из браузера. */
(function () {
  'use strict';
  const W = 1080, H = 1920;
  const $ = id => document.getElementById(id);
  const canvas = $('canvas');
  let ctx = canvas.getContext('2d'); // быстрый экспорт временно подменяет на OffscreenCanvas
  const video = $('srcVideo');

  const state = {
    queue: [],          // {file, url, name, status}
    current: -1,
    playing: false,
    effectOn: true,
    effect: 'ring-escape',
    pressMaterial: 'mix', pressCycles: 0, pressSlow: true, pressSeed: 0,
    videoLanguage: '', story: true, zoneH: 40, count: 40, spiralMult: 3, speed: 1, size: 1, zoneAlpha: 100,
    color1: '#ff3b7a', color2: '#22d3ee', fxBg: '#0b1020',
    bgMode: 'blur', bgColor: '#111827',
    vidScale: 100, vidX: 0, vidY: 0, fitMode: 'fit',
    trimStart: 0, trimEnd: 0, // 0 = до конца
    title: '', titleSize: 72, titleColor: '#ffffff', titleBg: '#000000', titleBgOn: true,
    watermark: '',
    safeZones: false,
    soundOn: true, soundVol: 35, soundSet: 'soft',
    previewQuality: 'balanced', // fast | balanced | quality, экспорт всегда 1080×1920
    expFxQuality: 'fast', // fast = без тяжёлых теней эффекта, full = полное свечение
    mutateOn: true, mutateEvery: 30,
    banners: [],        // {id,name,kind,el,url,x,y,w,opacity,start,end}
    exporting: false,
  };
  let bannerSeq = 1;
  let selectedBanner = null;

  const PALETTES = [
    ['#ff3b7a', '#22d3ee', '#0b1020'],
    ['#f59e0b', '#ef4444', '#1a0b2e'],
    ['#22c55e', '#a3e635', '#06281a'],
    ['#8b5cf6', '#ec4899', '#160b2e'],
    ['#38bdf8', '#818cf8', '#081226'],
    ['#facc15', '#fb923c', '#241203'],
    ['#ffffff', '#94a3b8', '#0f172a'],
    ['#14b8a6', '#f472b6', '#04202b'],
  ];
  const TEMPLATES = [
    { name: '🗜️ Пресс', sub: 'краш-тест', apply: { effect: 'press', zoneH: 33, speed: 1, size: 1, palette: 0 } },
    { name: '🏆 Выбывание', sub: '100 → 1', apply: { effect: 'knockout', zoneH: 33, count: 40, speed: 1, size: 1, palette: 0 } },
    { name: '⚔️ Территория', sub: 'два цвета', apply: { effect: 'territory', zoneH: 32, count: 48, speed: 1, size: 1, palette: 0 } },
    { name: '🌋 Лава', sub: 'побег наверх', apply: { effect: 'lava', zoneH: 32, count: 60, speed: 1, size: 1, palette: 2 } },
    { name: '⭕ Побег', sub: '100 колец', apply: { effect: 'ring-escape', effectOn: true, zoneH: 40, count: 100, speed: 1, size: 1, palette: 0 } },
    { name: '🫧 Удвоение', sub: 'один → сотни', apply: { effect: 'doubler', effectOn: true, zoneH: 40, count: 50, speed: 1, size: 1, palette: 2 } },
    { name: '🚪 Ворота ×10', sub: 'поток шариков', apply: { effect: 'gates', effectOn: true, zoneH: 40, count: 60, speed: 1, size: 1, palette: 3 } },
    { name: '💥 Столкновения', sub: 'каскад шариков', apply: { effect: 'collision', effectOn: true, zoneH: 40, count: 45, speed: 1, size: 1, palette: 1 } },
    { name: '🧩 Разрушение', sub: 'пробей стену', apply: { effect: 'shatter', effectOn: true, zoneH: 40, count: 40, speed: 1, size: 1, palette: 5 } },
    { name: '🎨 Закрашивание', sub: 'радужный след', apply: { effect: 'paint', effectOn: true, zoneH: 40, count: 40, speed: 1, size: 1, palette: 4 } },
    { name: '🏁 Гонка', sub: 'два шарика, кто быстрее', apply: { effect: 'race', effectOn: true, zoneH: 40, count: 40, speed: 1, size: 1, palette: 0 } },
    { name: '🎹 Пианино', sub: 'шарик играет мелодию', apply: { effect: 'piano', effectOn: true, zoneH: 40, count: 40, speed: 1, size: 1, palette: 5 } },
    { name: '🔴 Спираль ×3', sub: 'в конце умножается', apply: { effect: 'spiral-multiply', effectOn: true, zoneH: 40, spiralMult: 3, speed: 1, size: 1, palette: 1 } },
    { name: '🚫 Без залипалки', sub: 'видео на весь экран', apply: { effectOn: false } },
  ];

  /* ---------- качество предпросмотра ----------
     Раньше предпросмотр рисовался в полном 1080×1920 на каждый rAF (60 fps)
     плюс blur(46px) по всему кадру и shadowBlur на каждом шарике — ноутбук
     вешался. Теперь предпросмотр уменьшен и ограничен по fps, glow/частицы
     урезаны через FX.setPerf, а экспорт всегда в полном 1080×1920.
     Дополнительно адаптив: если кадр дорогой, разрешение само проседает. */
  const PREVIEW_QUALITY = {
    fast:     { scale: 1 / 3, fps: 30, perf: { glowScale: 0,    particleCap: 120, particleScale: 0.45, trailMax: 6,  ballScale: 0.42, detail: 0.45 } },
    balanced: { scale: 0.5,   fps: 30, perf: { glowScale: 0.45, particleCap: 260, particleScale: 0.7,  trailMax: 9,  ballScale: 0.58, detail: 0.65 } },
    quality:  { scale: 0.75,  fps: 60, perf: { glowScale: 0.45, particleCap: 500, particleScale: 1,    trailMax: 16, ballScale: 1,    detail: 1 } },
  };
  const adaptive = window.ShortsPerf.createAdaptiveQuality({ minScale: 0.55, maxDegrade: 3 });
  const previewScheduler = window.ShortsPerf.createFrameScheduler();
  function previewScale() {
    return PREVIEW_QUALITY[state.previewQuality].scale * adaptive.state.scale;
  }
  function applyPreviewSize() {
    const sc = previewScale();
    const w = Math.round(W * sc), h = Math.round(H * sc);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const base = PREVIEW_QUALITY[state.previewQuality].perf;
    // ступени деградации: сначала частицы/трейлы, потом шарики и детали,
    // в пределе — минимум, но без зависания вкладки
    const degradeLevel = adaptive.state.degrade;
    const k = [1, 0.6, 0.35, 0.18][degradeLevel];
    const perf = {
      glowScale: base.glowScale,
      particleCap: Math.max(24, Math.round(base.particleCap * k)),
      particleScale: base.particleScale * k,
      trailMax: degradeLevel >= 2 ? 0 : Math.max(3, Math.round(base.trailMax * k)),
      ballScale: base.ballScale * (degradeLevel >= 1 ? 0.7 : 1) * (degradeLevel >= 3 ? 0.7 : 1),
      detail: base.detail * (degradeLevel >= 1 ? 0.7 : 1) * (degradeLevel >= 2 ? 0.6 : 1),
    };
    window.FX.setPerf(perf);
    if (typeof fxWorkerSetPerf === 'function') fxWorkerSetPerf(perf);
  }
  // Качество эффекта в экспорте. Полные тени (shadowBlur) в 1080×1920 стоят
  // 30+ мс на кадр (замер: побег из колец 31 мс, гонка 36 мс) против 4–7 мс
  // без них, а визуально спрайты с запечённым свечением почти те же.
  // Поэтому по умолчанию экспорт без тяжёлых теней, полное свечение — опция.
  const EXPORT_FX_PERF = {
    fast: { glowScale: 0, particleCap: 180, particleScale: 0.55, trailMax: 7, ballScale: 0.55, detail: 0.6 },
    // совсем лёгкий: когда даже 720×1280 дорого. Снижаем качество эффекта,
    // но fps экспорта никогда не трогаем: всегда выбор пользователя (30/60).
    lite: { glowScale: 0, particleCap: 60, particleScale: 0.3, trailMax: 0, ballScale: 0.4, detail: 0.4 },
    full: null, // setPerf(null) = максимум: glow, частицы, трейлы
  };
  let exportPerfOverride = null; // 'lite' на время одного экспорта, если комп слабый
  function applyExportPerf() {
    const perf = exportPerfOverride
      ? EXPORT_FX_PERF[exportPerfOverride]
      : (state.expFxQuality === 'full' ? null : EXPORT_FX_PERF.fast);
    window.FX.setPerf(perf);
    if (typeof fxWorkerSetPerf === 'function') fxWorkerSetPerf(perf);
  }
  function applyFullSize() {
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    applyExportPerf();
  }

  /* ---------- Web Worker залипалок ----------
     Физика и отрисовка зоны эффекта живут в fx-worker.js. Предпросмотр
     берёт последний готовый кадр и не ждёт воркер (очередь не
     копим: занят — пропускаем запрос). Офлайн-экспорт ждёт каждый кадр,
     поэтому порядок и детерминированность сохраняются. Если воркер
     недоступен/упал — честный фолбэк на отрисовку в главном потоке. */
  const fxWorker = {
    worker: null, ready: false, busy: false, seq: 0,
    lastFrame: null, lastKey: '', pending: new Map(), starts: new Map(),
  };
  function fxSettings() {
    return {
      count: state.effect === 'spiral-multiply' ? state.spiralMult : state.count,
      story: state.story, baseSpeed: state.speed, duration: Math.max(0,trimEndEff()-state.trimStart),
      pressMaterial: state.pressMaterial, pressCycles: state.pressCycles, pressSlow: state.pressSlow, pressSeed: state.pressSeed,
      multiplier: state.spiralMult,
      speed: state.speed * mutateSpeedFactor, size: state.size,
      color1: state.color1, color2: state.color2, bg: state.fxBg,
    };
  }
  function fxWorkerKey(zonePx, scale) {
    return [state.effect, zonePx, Math.round(scale * 1000)].join('|');
  }
  function fxWorkerPost(msg) {
    if (fxWorker.worker && fxWorker.ready) {
      try { fxWorker.worker.postMessage(msg); } catch (e) {}
    }
  }
  function fxWorkerReset() {
    fxWorker.lastFrame = null;
    fxWorker.lastKey = '';
    fxWorkerPost({ type: 'reset' });
  }
  function fxWorkerSetPerf(perf) { fxWorkerPost({ type: 'perf', perf }); }
  function requestFxFrame(zonePx, scale, t, progressValue, awaitable) {
    if (!fxWorker.ready) return null;
    if (fxWorker.busy) { diag.workerSkipped++; diag.win.workerSkipped++; return null; }
    const seq = ++fxWorker.seq;
    fxWorker.busy = true;
    fxWorker.starts.set(seq, performance.now());
    const key = fxWorkerKey(zonePx, scale);
    let promise = null;
    if (awaitable) {
      promise = new Promise((resolve, reject) => {
        fxWorker.pending.set(seq, { resolve, reject });
      });
    }
    try {
      fxWorker.worker.postMessage({
        type: 'render', seq, awaitable: !!awaitable, key,
        effect: state.effect, w: W, h: zonePx, scale,
        t, settings: fxSettings(), progress: progressValue,
      });
    } catch (e) {
      fxWorker.busy = false;
      fxWorker.pending.delete(seq);
      fxWorker.starts.delete(seq);
      diag.renderError('fx-worker postMessage: ' + errText(e));
      return null;
    }
    return promise;
  }
  // кадр эффекта для офлайн-экспорта: ждём воркер, звуки кадра отдаём
  // вызывающему коду вместе с bitmap (время кадра знает экспорт)
  async function renderFxFrameForExport(zonePx, t, progressValue) {
    if (!state.effectOn || zonePx <= 0) return null;
    const promise = requestFxFrame(zonePx, 1, t, progressValue, true);
    if (!promise) return null;
    try { return await promise; } catch (e) { return null; }
  }
  function initFxWorker() {
    if (fxWorker.worker) return;
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return;
    try {
      const worker = new Worker('fx-worker.js?v=25');
      fxWorker.worker = worker;
      worker.onmessage = event => {
        const msg = event.data || {};
        if (msg.type === 'ready') {
          fxWorker.ready = true;
          applyPreviewSize();
          return;
        }
        if (msg.type === 'frame') {
          fxWorker.busy = false;
          const startedAt = fxWorker.starts.get(msg.seq);
          fxWorker.starts.delete(msg.seq);
          diag.sampleWorker(
            startedAt ? performance.now() - startedAt : null,
            typeof msg.renderMs === 'number' ? msg.renderMs : null);
          const pending = fxWorker.pending.get(msg.seq);
          if (msg.awaitable && pending) {
            fxWorker.pending.delete(msg.seq);
            pending.resolve({ buffer: msg.buffer, width: msg.width, height: msg.height, sounds: msg.sounds || [] });
          } else {
            fxWorker.lastFrame = { buffer: msg.buffer, width: msg.width, height: msg.height };
            fxWorker.lastKey = msg.key;
            (msg.sounds || []).forEach(snd => {
              if (fxSoundSink) fxSoundSink(snd.type, snd.pitch);
              else playFxSound(snd.type, snd.pitch);
            });
          }
          return;
        }
        if (msg.type === 'error') {
          fxWorker.busy = false;
          const startedAt = fxWorker.starts.get(msg.seq);
          fxWorker.starts.delete(msg.seq);
          diag.sampleWorker(startedAt ? performance.now() - startedAt : null, null);
          diag.renderError('fx-worker: ' + msg.error);
          const pending = fxWorker.pending.get(msg.seq);
          if (pending) { fxWorker.pending.delete(msg.seq); pending.reject(new Error(msg.error)); }
          console.warn('fx-worker:', msg.error);
        }
      };
      worker.onerror = e => {
        diag.renderError('fx-worker упал, эффект рисуется в главном потоке');
        console.warn('fx-worker недоступен, эффект рисуется в главном потоке', e);
        fxWorker.ready = false;
        fxWorker.busy = false;
        fxWorker.pending.forEach(p => p.reject(new Error('fx-worker упал')));
        fxWorker.pending.clear();
      };
    } catch (e) {
      diag.renderError('fx-worker не запустился: ' + errText(e));
      console.warn('fx-worker не запустился, эффект рисуется в главном потоке', e);
    }
  }

  /* ---------- утилиты ---------- */
  function toast(msg, ms) {
    const el = $('toast');
    el.textContent = msg; el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.hidden = true; }, ms || 3400);
  }
  function fmt(n) { return (Math.round(n * 10) / 10).toFixed(1); }

  /* ---------- логирование экспорта и рендера ----------
     Экспорт: отдельный лог на каждый ролик (сервер пишет в logs/, если
     сервер есть; браузерный движок без сервера — лог в интерфейсе с
     копированием, честно без файла на сервере).
     Рендер: сессионный лог предпросмотра — время кадра, fps, адаптивное
     разрешение и ступени деградации/восстановления, время воркера
     эффекта, пропуски кадров, ошибки. Сводка каждые 5 секунд, события
     адаптива/ошибок сразу. На сервер уходит пачками, там ротация. */
  function logStamp(d) {
    const x = d || new Date();
    const p = n => String(n).padStart(2, '0');
    return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())} ` +
      `${p(x.getHours())}:${p(x.getMinutes())}:${p(x.getSeconds())}`;
  }
  function statOf(samples) {
    if (!samples.length) return null;
    const sorted = [...samples].sort((a, b) => a - b);
    const sum = samples.reduce((a, b) => a + b, 0);
    return {
      n: samples.length,
      avg: sum / samples.length,
      p95: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))],
      max: sorted[sorted.length - 1],
    };
  }
  function fmtMs(v) { return v === null || v === undefined || !isFinite(v) ? '?' : v.toFixed(1); }
  const diag = {
    session: (() => {
      const d = new Date(); const p = n => String(n).padStart(2, '0');
      return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-` +
        Math.random().toString(16).slice(2, 8);
    })(),
    lines: [], unsent: [], serverLogUrl: '', lastExportLog: null,
    workerSkipped: 0, schedulerSkipped: 0, droppedPreview: 0, renderErrors: 0,
    errorCounts: new Map(),
    win: null,
    resetWindow() {
      this.win = {
        since: performance.now(), frames: 0, drawSum: 0, drawMax: 0,
        intervalSum: 0, targetMs: 0, schedulerSkipped: 0, dropped: 0,
        workerN: 0, workerSum: 0, workerMax: 0, workerRenderSum: 0,
        workerSkipped: 0, fxMainN: 0, fxMainSum: 0, fxMainMax: 0,
      };
    },
    event(type, message) {
      const line = `[${logStamp()}] ${type}: ${message}`;
      this.lines.push(line);
      if (this.lines.length > 1000) this.lines.splice(0, this.lines.length - 1000);
      this.unsent.push(line);
      if (this.unsent.length > 1000) this.unsent.splice(0, this.unsent.length - 1000);
      if (currentExportLog && (type === 'render-error' || type === 'adaptive')) {
        currentExportLog.lines.push(line);
      }
      return line;
    },
    renderError(message) {
      this.renderErrors++;
      const n = (this.errorCounts.get(message) || 0) + 1;
      this.errorCounts.set(message, n);
      if (n <= 5 || n % 100 === 0) {
        this.event('render-error', message + (n > 1 ? ` (повтор ${n})` : ''));
      }
    },
    sampleWorker(roundtripMs, renderMs) {
      if (roundtripMs !== null && isFinite(roundtripMs)) {
        this.win.workerN++;
        this.win.workerSum += roundtripMs;
        this.win.workerMax = Math.max(this.win.workerMax, roundtripMs);
        if (renderMs !== null && isFinite(renderMs)) this.win.workerRenderSum += renderMs;
        if (currentExportLog) currentExportLog.workerSamples.push(roundtripMs);
        if (currentExportLog && renderMs !== null && isFinite(renderMs)) {
          currentExportLog.workerRenderSamples.push(renderMs);
        }
      }
    },
    sampleFxMain(ms) {
      this.win.fxMainN++;
      this.win.fxMainSum += ms;
      this.win.fxMainMax = Math.max(this.win.fxMainMax, ms);
      if (currentExportLog) currentExportLog.fxMainSamples.push(ms);
    },
    samplePreview(intervalMs, targetMs, drawMs, idle) {
      const w = this.win;
      w.frames++;
      w.drawSum += drawMs;
      w.drawMax = Math.max(w.drawMax, drawMs);
      w.intervalSum += intervalMs;
      w.targetMs = targetMs;
      if (!idle && intervalMs > targetMs * 1.5) {
        const missed = Math.max(1, Math.round(intervalMs / targetMs) - 1);
        w.dropped += missed;
        this.droppedPreview += missed;
      }
      const elapsed = (performance.now() - w.since) / 1000;
      if (elapsed >= 5 && w.frames > 0) {
        const fps = w.frames / elapsed;
        const targetFps = targetMs ? 1000 / targetMs : 0;
        this.event('render',
          `fps предпросмотра ${fps.toFixed(1)}/${targetFps.toFixed(0)}` +
          ` · кадр avg ${fmtMs(w.drawSum / w.frames)} мс max ${fmtMs(w.drawMax)} мс` +
          ` · интервал avg ${fmtMs(w.intervalSum / w.frames)} мс` +
          ` · разрешение ${canvas.width}x${canvas.height}` +
          ` · адаптив scale ${adaptive.state.scale.toFixed(2)} degrade ${adaptive.state.degrade}` +
          ` · пропущено планировщиком ${w.schedulerSkipped}, выпало ${w.dropped}` +
          (w.workerN
            ? ` · воркер avg ${fmtMs(w.workerSum / w.workerN)} мс max ${fmtMs(w.workerMax)} мс` +
              ` (рендер в воркере avg ${fmtMs(w.workerRenderSum / w.workerN)} мс, кадров ${w.workerN}, пропущено запросов ${w.workerSkipped})`
            : ` · воркер кадров нет, пропущено запросов ${w.workerSkipped}`) +
          (w.fxMainN
            ? ` · эффект в главном потоке avg ${fmtMs(w.fxMainSum / w.fxMainN)} мс max ${fmtMs(w.fxMainMax)} мс`
            : '') +
          ` · эффект ${state.effectOn ? state.effect : 'выкл'} · качество ${state.previewQuality}` +
          (idle ? ' · idle' : ''));
        const keep = { schedulerSkipped: 0 };
        this.resetWindow();
        this.win.schedulerSkipped = keep.schedulerSkipped;
      }
    },
    summaryObject() {
      const w = this.win;
      const elapsed = Math.max(0.001, (performance.now() - w.since) / 1000);
      return {
        renderSession: this.session,
        previewFpsWindow: w.frames ? +(w.frames / elapsed).toFixed(1) : 0,
        previewTargetFps: w.targetMs ? Math.round(1000 / w.targetMs) : 0,
        previewFrameAvgMs: w.frames ? +(w.drawSum / w.frames).toFixed(2) : null,
        previewFrameMaxMs: w.frames ? +w.drawMax.toFixed(2) : null,
        previewResolution: `${canvas.width}x${canvas.height}`,
        adaptiveScale: +adaptive.state.scale.toFixed(3),
        adaptiveDegrade: adaptive.state.degrade,
        schedulerSkippedTotal: this.schedulerSkipped,
        droppedPreviewTotal: this.droppedPreview,
        workerSkippedTotal: this.workerSkipped,
        renderErrorsTotal: this.renderErrors,
        effect: state.effectOn ? state.effect : 'off',
        previewQuality: state.previewQuality,
      };
    },
    renderText() {
      return [
        'Shorts Залипалки — лог рендера сессии ' + this.session,
        'Сводка сейчас: ' + JSON.stringify(this.summaryObject()),
        '',
        ...this.lines,
      ].join('\n');
    },
    async flushRenderLog() {
      if (!this.unsent.length) return this.serverLogUrl;
      if (!(await probeFfmpegServer())) return '';
      const lines = this.unsent.splice(0, this.unsent.length);
      try {
        const r = await fetch('/api/render-log', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session: this.session, lines }),
        });
        const j = await r.json();
        if (j && j.ok) { this.serverLogUrl = j.logUrl; return j.logUrl; }
        throw new Error((j && j.error) || 'сервер не принял рендер-лог');
      } catch (e) {
        this.unsent.unshift(...lines);
        return '';
      }
    },
  };
  diag.resetWindow();
  let currentExportLog = null;
  function createExportLog(q, selectedEngine) {
    const log = {
      startedAt: new Date(), startedMono: performance.now(),
      sourceName: q ? q.name : '?', selectedEngine,
      actualEngine: '', encoder: '', metrics: {}, lines: [],
      frameSamples: [], workerSamples: [], workerRenderSamples: [], fxMainSamples: [],
      serverLogUrl: '', serverLogFile: '', text: '', status: 'running',
    };
    currentExportLog = log;
    diag.lastExportLog = log;
    log.lines.push(`[${logStamp()}] export: старт, исходник ${log.sourceName}, выбран движок ${selectedEngine}`);
    diag.event('export', `старт ${log.sourceName}, движок ${selectedEngine}`);
    const btn = $('btnLastExportLog');
    if (btn) btn.disabled = false;
    return log;
  }
  function exportLogEvent(message) {
    if (currentExportLog) currentExportLog.lines.push(`[${logStamp()}] export: ${message}`);
    diag.event('export', message);
  }
  function setExportMetrics(obj) {
    if (!currentExportLog) return;
    Object.assign(currentExportLog.metrics, obj || {});
    if (obj && obj.actualEngine) currentExportLog.actualEngine = obj.actualEngine;
    if (obj && obj.encoder) currentExportLog.encoder = obj.encoder;
  }
  function sampleExportFrame(ms) {
    if (currentExportLog && isFinite(ms)) currentExportLog.frameSamples.push(ms);
  }
  function exportRenderStatsObject() {
    const log = currentExportLog;
    const out = diag.summaryObject();
    if (!log) return out;
    const f = statOf(log.frameSamples);
    const w = statOf(log.workerSamples);
    const wr = statOf(log.workerRenderSamples);
    const fm = statOf(log.fxMainSamples);
    if (f) {
      out.exportFrameCount = f.n;
      out.exportFrameAvgMs = +f.avg.toFixed(2);
      out.exportFrameP95Ms = +f.p95.toFixed(2);
      out.exportFrameMaxMs = +f.max.toFixed(2);
    }
    if (w) {
      out.workerRoundtripCount = w.n;
      out.workerRoundtripAvgMs = +w.avg.toFixed(2);
      out.workerRoundtripP95Ms = +w.p95.toFixed(2);
      out.workerRoundtripMaxMs = +w.max.toFixed(2);
    }
    if (wr) {
      out.workerRenderAvgMs = +wr.avg.toFixed(2);
      out.workerRenderP95Ms = +wr.p95.toFixed(2);
      out.workerRenderMaxMs = +wr.max.toFixed(2);
    }
    if (fm) {
      out.fxMainCount = fm.n;
      out.fxMainAvgMs = +fm.avg.toFixed(2);
      out.fxMainMaxMs = +fm.max.toFixed(2);
    }
    return out;
  }
  function buildExportLogText(log, status, q, result) {
    const elapsed = Math.max(0.001, (performance.now() - log.startedMono) / 1000);
    const m = log.metrics;
    const frameStat = statOf(log.frameSamples);
    const workerStat = statOf(log.workerSamples);
    const workerRenderStat = statOf(log.workerRenderSamples);
    const fxMainStat = statOf(log.fxMainSamples);
    const entry = result && typeof result === 'object' ? result : null;
    const lines = [
      'Shorts Залипалки — лог экспорта',
      `Начало: ${logStamp(log.startedAt)}`,
      `Конец: ${logStamp()}`,
      `Статус: ${status}`,
      `Исходный файл: ${log.sourceName}`,
      `Результат: ${entry ? entry.filename : (m.filename || '—')}`,
      `Движок выбран/фактический: ${log.selectedEngine} / ${log.actualEngine || m.actualEngine || '?'}`,
      `Энкодер: ${log.encoder || m.encoder || '?'}`,
      `Разрешение: ${m.width && m.height ? m.width + 'x' + m.height : '1080x1920'}`,
      `FPS: ${m.fps || exportFps()}`,
      `Битрейт задан: ${m.bitrate ? (m.bitrate / 1e6).toFixed(1) + ' Мбит/с' : (exportBitrate() / 1e6).toFixed(1) + ' Мбит/с'}`,
      `Профиль: ${m.profile || exportProfile()}`,
      `Длительность ролика: ${m.durationSec ? m.durationSec.toFixed(3) + ' сек' : (entry && entry.durationSec ? entry.durationSec.toFixed(3) + ' сек' : '?')}`,
      `Кадры ожидаемые/фактические: ${m.expectedFrames ?? '?'} / ${m.actualFrames ?? (entry ? 'см. файл' : '?')}`,
      `Дубли декодера: ${m.duplicates ?? '?'}`,
      `Повторы декодера: ${m.retries ?? '?'}`,
      `Пропуски декодера: ${m.missing ?? '?'}`,
      `Повторы последнего кадра на EOF: ${m.eofRepeats ?? '?'}`,
      `Время экспорта: ${elapsed.toFixed(2)} сек`,
      `Скорость экспорта: ${m.durationSec ? (m.durationSec / elapsed).toFixed(2) + 'x' : '?'}`,
      `Размер файла: ${entry ? entry.size + ' байт (' + fmtSize(entry.size) + ')' : (m.size ? m.size + ' байт' : '?')}`,
      '',
      'Рендер экспорта:',
      frameStat
        ? `  кадр экспорта: n=${frameStat.n} avg ${fmtMs(frameStat.avg)} мс p95 ${fmtMs(frameStat.p95)} мс max ${fmtMs(frameStat.max)} мс`
        : '  кадр экспорта: замеров нет',
      workerStat
        ? `  воркер эффекта roundtrip: n=${workerStat.n} avg ${fmtMs(workerStat.avg)} мс p95 ${fmtMs(workerStat.p95)} мс max ${fmtMs(workerStat.max)} мс`
        : '  воркер эффекта: замеров нет (эффект выкл или главный поток)',
      workerRenderStat
        ? `  рендер внутри воркера: avg ${fmtMs(workerRenderStat.avg)} мс p95 ${fmtMs(workerRenderStat.p95)} мс max ${fmtMs(workerRenderStat.max)} мс`
        : '',
      fxMainStat
        ? `  эффект в главном потоке: n=${fxMainStat.n} avg ${fmtMs(fxMainStat.avg)} мс max ${fmtMs(fxMainStat.max)} мс`
        : '',
      `  предпросмотр/адаптив: ${JSON.stringify(diag.summaryObject())}`,
      '',
      'Метрики движка: ' + JSON.stringify(m),
      '',
      'События:',
      ...log.lines,
    ].filter(x => x !== '');
    if (q && q.error) lines.push('', 'Ошибка: ' + q.error, q.errorDetails || '');
    lines.push('', 'Последние события рендера сессии:', ...diag.lines.slice(-80));
    if (log.serverLogUrl) {
      lines.push('', `Файл лога на сервере: logs/${log.serverLogFile || ''} (${log.serverLogUrl})`);
    } else {
      lines.push('', 'Файла лога на сервере нет: сервер недоступен или экспорт шёл браузерным движком без сервера. Этот текст можно скопировать кнопкой в интерфейсе.');
    }
    return lines.join('\n');
  }
  async function finalizeExportLog(log, q, result) {
    if (!log || log.status !== 'running') return log;
    const status = (q && q.error) || (result && result.status === 'error') ? 'error'
      : (q && q.status === 'отменено') || result === false && exportCancel ? 'cancelled'
      : result ? 'done' : 'error';
    log.status = status;
    // серверный ffmpeg-лог уже написан сервером; браузерный при живом
    // сервере тоже кладём в logs/, без сервера честно оставляем в UI
    if (!log.serverLogUrl && await probeFfmpegServer()) {
      try {
        const text = buildExportLogText(log, status, q, result);
        const r = await fetch('/api/log/export', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sourceName: log.sourceName, engine: log.actualEngine || log.selectedEngine,
            status, error: q ? q.error : '', text,
          }),
        });
        const j = await r.json();
        if (j && j.ok) { log.serverLogUrl = j.logUrl; log.serverLogFile = j.logFile; }
      } catch (e) { /* лог останется в интерфейсе */ }
    }
    log.text = buildExportLogText(log, status, q, result);
    if (q) q.lastLogRef = log;
    if (result && typeof result === 'object') result.logRef = log;
    diag.event('export', `финиш ${log.sourceName}: ${status}` +
      (log.serverLogFile ? `, лог logs/${log.serverLogFile}` : ', лог только в интерфейсе'));
    diag.flushRenderLog();
    if (currentExportLog === log) currentExportLog = null;
    return log;
  }
  function copyText(text, doneMsg) {
    const done = () => toast(doneMsg || '📋 Скопировано');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else fallbackCopy(text, done);
  }
  function openLogViewer(title, text, url) {
    const box = $('logViewer');
    if (!box) { copyText(text, '📋 Лог скопирован'); return; }
    $('logViewerTitle').textContent = title;
    $('logViewerText').textContent = text || '';
    const openBtn = $('btnLogViewerOpen');
    openBtn.hidden = !url;
    openBtn.onclick = () => window.open(url, '_blank');
    $('btnLogViewerCopy').onclick = () => copyText(text || '', '📋 Лог скопирован');
    $('btnLogViewerDownload').onclick = () => {
      downloadBlob(new Blob([text || ''], { type: 'text/plain;charset=utf-8' }),
        'shorts-log-' + diag.session + '.log');
    };
    box.hidden = false;
  }
  function makeLogButton(logRef, label) {
    const btn = document.createElement('button');
    btn.className = 'btn ghost';
    btn.textContent = label || '🧾 Лог';
    btn.onclick = () => {
      if (!logRef) return;
      if (logRef.serverLogUrl) window.open(logRef.serverLogUrl, '_blank');
      else openLogViewer('Лог экспорта', logRef.text || buildExportLogText(logRef, logRef.status, null, null), '');
    };
    return btn;
  }

  /* ---------- ошибки экспорта: причина не теряется ----------
     Раньше причина жила только во временном тосте, в очереди оставалось
     голое «ошибка экспорта» и понять было нельзя. Теперь причина пишется
     в очередь, показывается плашкой и копируется одной кнопкой. */
  function errText(e) { return e && e.message ? e.message : String(e); }
  function copyErrorDetails(q) {
    const text = q.errorDetails || q.error || 'ошибка экспорта';
    const done = () => toast('📋 Детали ошибки скопированы');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else fallbackCopy(text, done);
  }
  function fallbackCopy(text, done) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); }
    catch (e) { toast('Не удалось скопировать, причина: ' + text, 9000); }
    ta.remove();
  }
  function setQueueError(q, reason, details) {
    q.status = 'ошибка экспорта';
    q.error = reason;
    q.errorDetails = [
      'Файл: ' + q.name,
      'Причина: ' + reason,
      details || '',
      'Движок: ' + ($('expEngine') ? $('expEngine').value : '?') +
        ', формат: ' + ($('expFormat') ? $('expFormat').value : '?') +
        ', fps: ' + ($('expFps') ? $('expFps').value : '?') +
        ', разрешение: ' + ($('expRes') ? $('expRes').value : '?'),
      'Браузер: ' + navigator.userAgent,
      'Время: ' + new Date().toLocaleString('ru-RU'),
    ].filter(Boolean).join('\n');
    renderQueue();
  }
  function clearQueueError(q) { q.error = ''; q.errorDetails = ''; }
  function showExportError(q, title) {
    const box = $('saveResult');
    if (!box) return;
    box.className = 'save-result err';
    box.innerHTML = '';
    const close = document.createElement('button');
    close.className = 'close'; close.textContent = '✕'; close.title = 'Закрыть';
    close.onclick = () => { box.hidden = true; };
    const h = document.createElement('h3');
    h.textContent = title || '⚠ Экспорт не удался';
    const fileline = document.createElement('div');
    fileline.className = 'fileline'; fileline.textContent = q.name;
    const details = document.createElement('div');
    details.className = 'details';
    details.innerHTML = 'Причина: <b></b>';
    details.querySelector('b').textContent = q.error || 'неизвестная ошибка';
    const acts = document.createElement('div');
    acts.className = 'acts';
    const copy = document.createElement('button');
    copy.className = 'btn primary';
    copy.textContent = '📋 Копировать детали ошибки';
    copy.onclick = () => copyErrorDetails(q);
    acts.appendChild(copy);
    const logRef = q.lastLogRef || currentExportLog || diag.lastExportLog;
    if (logRef) acts.appendChild(makeLogButton(logRef, '🧾 Лог экспорта'));
    box.append(close, h, fileline, details, acts);
    box.hidden = false;
  }
  function duration() { return isFinite(video.duration) ? video.duration : 0; }
  function trimEndEff() {
    const d = duration();
    const e = state.trimEnd > 0 ? state.trimEnd : d;
    // тримминг за пределами исходника не имеет смысла: раньше конец мог
    // уехать за длительность (пресет/ручной ввод), и экспорт просил у
    // декодера кадры, которых в файле нет
    return d > 0 ? Math.min(e, d) : e;
  }
  // План офлайн-экспорта: границы тримминга клампятся к длительности
  // исходника, число кадров — ceil, а не round: кадр i покрывает
  // [i/fps, (i+1)/fps), поэтому ролик на 54.466 сек при 30 fps — это
  // 1634 кадра, последний начинается на 54.433. round мог как срезать
  // хвост, так и запросить кадр ровно на конце видеодорожки, где
  // декодер отдаёт повтор последнего сэмпла (см. openMbFrameSource).
  function exportFramePlan(fps) {
    const d = duration();
    let trimStart = Math.max(0, state.trimStart || 0);
    if (d > 0) trimStart = Math.min(trimStart, d);
    const trimEnd = Math.max(trimStart, trimEndEff());
    const totalDur = trimEnd - trimStart;
    const totalFrames = Math.max(1, Math.ceil(totalDur * fps - 1e-4));
    const timestamps = [];
    for (let i = 0; i < totalFrames; i++) timestamps.push(trimStart + i / fps);
    return { trimStart, trimEnd, totalDur, totalFrames, timestamps };
  }
  function progress() {
    const a = state.trimStart, b = trimEndEff();
    if (b <= a) return 0;
    return Math.max(0, Math.min(1, (video.currentTime - a) / (b - a)));
  }

  /* ---------- настройки: сохранение ---------- */
  const SETTING_KEYS = ['pressMaterial','pressCycles','pressSlow','pressSeed','videoLanguage','effectOn','effect','story','zoneH','count','spiralMult','speed','size','zoneAlpha','color1','color2','fxBg',
    'bgMode','bgColor','vidScale','vidX','vidY','fitMode','title','titleSize','titleColor','titleBg','titleBgOn','watermark',
    'soundOn','soundVol','soundSet','mutateOn','mutateEvery','previewQuality','expFxQuality'];
  function collectSettings() {
    const o = {};
    SETTING_KEYS.forEach(k => { o[k] = state[k]; });
    o.expFps = $('expFps').value; o.expBitrate = $('expBitrate').value; o.expFormat = $('expFormat').value;
    o.expProfile = $('expProfile') ? $('expProfile').value : 'standard';
    o.expEngine = $('expEngine').value; o.expRes = $('expRes') ? $('expRes').value : 'auto';
    o.settingsV2 = true; // после миграции дефолты экспорта не сбрасываем
    return o;
  }
  function applySettings(o) {
    if (!o) return;
    SETTING_KEYS.forEach(k => { if (o[k] !== undefined) state[k] = o[k]; });
    state.spiralMult = Math.max(2, Math.min(10, Math.round(state.spiralMult) || 3));
    if (!PREVIEW_QUALITY[state.previewQuality]) state.previewQuality = 'balanced';
    // старые пресеты могли ссылаться на удалённые эффекты
    if (!window.FX.list.some(f => f.id === state.effect)) state.effect = 'ring-escape';
    if (!['fast', 'full'].includes(state.expFxQuality)) state.expFxQuality = 'fast';
    if (o.settingsV2) {
      $('expFps').value = String(o.expFps) === '60' ? '60' : '30'; // только 30/60, никакого авто-24
      if (o.expBitrate) $('expBitrate').value = String(Math.min(25000000, +o.expBitrate || 8000000));
      if (o.expProfile && $('expProfile')) $('expProfile').value = o.expProfile;
      $('expEngine').value = 'ffmpeg';
    } else {
      // Миграция старых настроек: раньше сохранялись 60 fps и «быстрый»
      // движок без аппаратного энкодера — экспорт шёл 0.4× и вешал UI.
      // Сбрасываем на разумные дефолты: 30 fps, авто-движок, 8 Мбит/с.
      // Дальше выбор пользователя сохраняется как обычно.
      $('expFps').value = '30';
      $('expBitrate').value = '8000000';
      if ($('expProfile')) $('expProfile').value = 'standard';
      $('expEngine').value = 'ffmpeg';
    }

    syncUIFromState();
    updateEngineHint();
  }
  let saveTimer = null;
  function autosave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem('shorts-settings', JSON.stringify(collectSettings())); } catch (e) {}
    }, 300);
  }

  /* ---------- UI: эффекты, палитры, шаблоны ---------- */
  function buildEffectsGrid() {
    const grid = $('effectsGrid');
    grid.innerHTML = '';
    const group = $('fxGroup').value;
    window.FX.list.forEach(fx => {
      if (group !== 'all' && !!fx.challenge !== (group === 'new')) return;
      const b = document.createElement('button');
      b.className = 'fx-btn' + (state.effect === fx.id && state.effectOn ? ' active' : '');
      b.innerHTML = `<span class="ico">${fx.icon}</span>${fx.name}`;
      b.onclick = () => {
        if (state.effect !== fx.id) { fxTime = 0; if (window.FX.keepOnly) window.FX.keepOnly(fx.id); fxWorkerPost({ type: 'keepOnly', effect: fx.id }); fxWorkerReset(); }
        state.effect = fx.id; state.effectOn = true;
        $('effectOn').checked = true;
        buildEffectsGrid(); syncCountControl(); autosave();
      };
      grid.appendChild(b);
    });
  }
  function buildPalettes() {
    const wrap = $('palettes');
    wrap.innerHTML = '';
    PALETTES.forEach(p => {
      const d = document.createElement('div');
      d.className = 'palette';
      d.style.background = `linear-gradient(90deg, ${p[0]} 0 40%, ${p[1]} 40% 75%, ${p[2]} 75%)`;
      d.title = 'Палитра';
      d.onclick = () => {
        state.color1 = p[0]; state.color2 = p[1]; state.fxBg = p[2];
        $('fxColor1').value = p[0]; $('fxColor2').value = p[1]; $('fxBg').value = p[2];
        autosave();
      };
      wrap.appendChild(d);
    });
  }
  function buildTemplates() {
    const wrap = $('templates');
    wrap.innerHTML = '';
    TEMPLATES.forEach(t => {
      const b = document.createElement('button');
      b.className = 'template-btn';
      b.innerHTML = `${t.name}<small>${t.sub}</small>`;
      b.onclick = () => {
        const a = t.apply;
        if (a.effect) state.effect = a.effect;
        if (a.effect==='press') {
          state.pressCycles=0; state.pressMaterial='mix'; state.pressSeed=0; state.pressSlow=true; fxTime=0;
        }
        state.effectOn = a.effectOn !== false;
        if (a.zoneH) state.zoneH = a.zoneH;
        if (a.count) state.count = a.count;
        if (a.spiralMult) state.spiralMult = a.spiralMult;
        if (a.speed) state.speed = a.speed;
        if (a.size) state.size = a.size;
        if (a.palette !== undefined) {
          const p = PALETTES[a.palette];
          state.color1 = p[0]; state.color2 = p[1]; state.fxBg = p[2];
        }
        syncUIFromState(); autosave();
        toast('Шаблон применён: ' + t.name);
      };
      wrap.appendChild(b);
    });
  }

  function syncCountControl() {
    const slider = $('fxCount');
    const labels = {knockout:'Вариант гонки',lava:'Платформы',slice:'Срезы',territory:'Вариант поля',
      domino:'Костяшки',evolution:'Удары на уровень',prison:'Удары на стену',race:'Кольца за раунд'};
    $('pressSettings').hidden=state.effect!=='press';
    $('pressMaterial').value=state.pressMaterial;
    $('pressShuffle').hidden=state.pressMaterial!=='mix'||state.pressCycles===1;
    $('pressSlow').checked=state.pressSlow;
    $('pressCycles').value=state.pressCycles;
    $('pressCountVal').textContent=state.pressCycles || 'Авто';
    const fixed = ['press','maze','sand','fill','merge'].includes(state.effect);
    slider.hidden = slider.previousElementSibling.hidden = fixed;
    if (state.effect === 'spiral-multiply') {
      state.spiralMult = Math.max(2, Math.min(10, Math.round(state.spiralMult) || 3));
      $('countLabel').textContent = 'Множитель';
      slider.min = 2; slider.max = 10; slider.step = 1;
      slider.value = state.spiralMult;
      $('countVal').textContent = '×' + state.spiralMult;
    } else {
      const limits = {lava:[2,10,60],slice:[3,6,45],domino:[3,8,22,4],
        evolution:[6,4,14],prison:[6,3,12],race:[5,4,12]};
      $('countLabel').textContent = labels[state.effect] || 'Количество колец / шариков';
      const [div,min,max,mul=1] = limits[state.effect] || [1,5,200];
      slider.min = min*div; slider.max = max*div; slider.step = div;
      slider.value = state.count;
      $('countVal').textContent = Math.max(min,Math.min(max,Math.round(state.count/div)))*mul;
    }
  }

  function syncUIFromState() {
    $('videoLanguage').value = state.videoLanguage;
    state.videoLanguage = $('videoLanguage').value;
    $('story').checked = state.story;
    $('fxGroup').value = 'all';
    $('effectOn').checked = state.effectOn;
    $('zoneH').value = state.zoneH; $('zoneVal').textContent = state.zoneH + '%';
    syncCountControl();
    $('fxSpeed').value = state.speed * 100; $('speedVal').textContent = state.speed.toFixed(1) + '×';
    $('fxSize').value = state.size * 100; $('sizeVal').textContent = state.size.toFixed(1) + '×';
    $('zoneAlpha').value = state.zoneAlpha; $('zoneAlphaVal').textContent = state.zoneAlpha + '%';
    $('fxColor1').value = state.color1; $('fxColor2').value = state.color2; $('fxBg').value = state.fxBg;
    $('bgMode').value = state.bgMode; $('bgColor').value = state.bgColor;
    $('bgColorRow').hidden = state.bgMode !== 'color';
    $('vidScale').value = state.vidScale; $('scaleVal').textContent = state.vidScale + '%';
    $('vidX').value = state.vidX; $('vidY').value = state.vidY;
    $('titleText').value = state.title;
    $('titleSize').value = state.titleSize; $('titleSizeVal').textContent = state.titleSize;
    $('titleColor').value = state.titleColor; $('titleBg').value = state.titleBg;
    $('titleBgOn').checked = state.titleBgOn;
    $('watermark').value = state.watermark;
    $('soundOn').checked = state.soundOn;
    $('soundVol').value = state.soundVol; $('soundVolVal').textContent = state.soundVol + '%';
    $('soundSet').value = state.soundSet;
    $('mutateOn').checked = state.mutateOn;
    $('mutateEvery').value = String(state.mutateEvery);
    $('previewQuality').value = state.previewQuality;
    if ($('expFxQuality')) $('expFxQuality').value = state.expFxQuality;
    if (!state.exporting) applyPreviewSize();
    buildEffectsGrid();
  }

  /* ---------- видео: очередь ---------- */
  function addVideos(files) {
    const vids = [...files].filter(f => f.type.startsWith('video/') || /\.(mp4|webm|mov|mkv|avi)$/i.test(f.name));
    if (!vids.length) { toast('Нужен видеофайл'); return; }
    vids.forEach(f => state.queue.push({ file: f, url: URL.createObjectURL(f), name: f.name, status: 'в очереди' }));
    renderQueue();
    if (state.current < 0) loadVideo(state.queue.length - vids.length);
    else toast('Добавлено в очередь: ' + vids.length);
    updateExportButtons();
  }
  function renderQueue() {
    const wrap = $('queueList');
    wrap.innerHTML = '';
    state.queue.forEach((q, i) => {
      const d = document.createElement('div');
      d.className = 'queue-item' + (i === state.current ? ' active' : '') + (q.error ? ' err' : '');
      d.innerHTML = `<span>${i === state.current ? '▶' : '🎞'}</span><span class="nm"></span><span class="st"></span><button class="del" title="Убрать">✕</button>`;
      d.querySelector('.nm').textContent = q.name;
      d.querySelector('.st').textContent = q.status;
      if (q.error) {
        const err = document.createElement('div');
        err.className = 'qerr';
        err.textContent = '⚠ ' + q.error;
        const copy = document.createElement('button');
        copy.className = 'qcopy';
        copy.textContent = '📋 Копировать детали ошибки';
        copy.onclick = ev => { ev.stopPropagation(); copyErrorDetails(q); };
        d.append(err, copy);
      }
      d.onclick = e => { if (e.target.tagName !== 'BUTTON') loadVideo(i); };
      d.querySelector('.del').onclick = () => {
        URL.revokeObjectURL(q.url);
        state.queue.splice(i, 1);
        if (state.current === i) { state.current = -1; video.removeAttribute('src'); video.load(); $('emptyHint').style.display = 'flex'; }
        else if (state.current > i) state.current--;
        renderQueue(); updateExportButtons();
      };
      wrap.appendChild(d);
    });
  }
  function loadVideo(i) {
    if (!state.queue[i]) return;
    state.current = i;
    state.queue[i].status = 'открыто';
    video.src = state.queue[i].url;
    video.loop = false;
    $('emptyHint').style.display = 'none';
    renderQueue();
    video.onloadedmetadata = () => {
      const d = duration();
      state.trimStart = 0; state.trimEnd = 0;
      $('trimStart').max = d; $('trimStart').value = 0; $('trimStartNum').value = 0;
      $('trimEnd').max = d; $('trimEnd').value = d; $('trimEndNum').value = fmt(d);
      $('seek').max = d; $('seek').disabled = false;
      $('timeDur').textContent = fmt(d);
      $('stageInfo').textContent = `${state.queue[i].name} · ${video.videoWidth}×${video.videoHeight} · ${fmt(d)} сек`;
      updateTrimLabel();
      video.currentTime = 0.01;
      if (!state.exporting) playVideo();
    };
    updateExportButtons();
  }
  function updateExportButtons() {
    const has = state.current >= 0;
    $('btnExport').disabled = !has || state.exporting;
    $('btnExport2').disabled = !has || state.exporting;
    $('btnExportAll').disabled = !state.queue.length || state.exporting;
    $('btnPlay').disabled = !has || state.exporting;
    $('btnMute').disabled = !has;
  }
  let loopSeekAt = 0;
  function syncPlayUI() {
    state.playing = !video.paused && !video.ended;
    $('btnPlay').textContent = state.playing ? '⏸ Пауза' : '▶ Играть';
  }
  function loopToTrimStart() {
    const now = performance.now();
    if (now - loopSeekAt < 250) return;
    loopSeekAt = now;
    try { video.currentTime = state.trimStart; } catch (e) {}
    if (video.paused || video.ended) {
      video.play().then(syncPlayUI).catch(() => syncPlayUI());
    }
  }
  function checkVideoLoop() {
    if (state.exporting || state.current < 0 || !duration()) return;
    if (video.ended) { loopToTrimStart(); return; }
    if (!video.paused && video.currentTime >= trimEndEff() - 0.02) loopToTrimStart();
  }
  async function playVideo() {
    if (state.current < 0) return false;
    if (video.ended || video.currentTime < state.trimStart ||
        video.currentTime >= trimEndEff() - 0.02) {
      try { video.currentTime = state.trimStart; } catch (e) {}
    }
    try {
      await video.play();
    } catch (e) {
      syncPlayUI();
      toast('⚠ Браузер не запустил видео: ' + errText(e), 6000);
      return false;
    }
    syncPlayUI();
    return true;
  }
  function pauseVideo() {
    video.pause();
    syncPlayUI();
  }
  // UI всегда следует за реальным состоянием <video>, а не за намерением
  video.addEventListener('play', syncPlayUI);
  video.addEventListener('playing', syncPlayUI);
  video.addEventListener('pause', syncPlayUI);
  video.addEventListener('ended', () => { syncPlayUI(); checkVideoLoop(); });
  video.addEventListener('timeupdate', checkVideoLoop);

  /* ---------- баннеры ---------- */
  function addBanners(files) {
    [...files].forEach(f => {
      const url = URL.createObjectURL(f);
      const isVideo = f.type.startsWith('video/');
      let el;
      if (isVideo) {
        el = document.createElement('video');
        el.src = url; el.loop = true; el.muted = true; el.playsInline = true;
        el.play().catch(() => {});
      } else {
        el = new Image();
        el.src = url;
      }
      const b = {
        id: bannerSeq++, name: f.name, kind: isVideo ? 'video' : 'image', el, url, file: f,
        x: W / 2, y: 300, w: 640, opacity: 100, start: 0, end: 0, // end 0 = до конца
      };
      state.banners.push(b);
      selectedBanner = b.id;
    });
    renderBanners();
    if (files.length) toast('Баннер добавлен. Таскай его мышью по предпросмотру');
  }
  function bannerH(b) {
    const nw = b.kind === 'video' ? (b.el.videoWidth || 16) : (b.el.naturalWidth || 16);
    const nh = b.kind === 'video' ? (b.el.videoHeight || 9) : (b.el.naturalHeight || 9);
    return b.w * nh / nw;
  }
  function renderBanners() {
    const wrap = $('bannerList');
    wrap.innerHTML = '';
    if (!state.banners.length) {
      wrap.innerHTML = '<p class="hint">Пока пусто. Скинешь баннеры — добавишь сюда, анимация подхватится сама.</p>';
      return;
    }
    state.banners.forEach(b => {
      const d = document.createElement('div');
      d.className = 'banner-item' + (b.id === selectedBanner ? ' selected' : '');
      const thumb = b.kind === 'video'
        ? `<video src="${b.url}" muted playsinline preload="metadata"></video>`
        : `<img src="${b.url}" alt="">`;
      d.innerHTML = `
        <div class="banner-head">${thumb}<span class="nm"></span><button title="Удалить">✕</button></div>
        <div class="pos-btns">
          <button data-pos="top">Сверху</button><button data-pos="bottom">Снизу</button>
          <button data-pos="tl">↖ угол</button><button data-pos="tr">↗ угол</button>
          <button data-pos="bl">↙ угол</button><button data-pos="br">↘ угол</button>
          <button data-pos="center">Центр</button>
        </div>
        <label>Размер <b class="wv">${b.w}</b> px<input type="range" class="w" min="120" max="1080" value="${b.w}"></label>
        <label>Прозрачность <b class="ov">${b.opacity}%</b><input type="range" class="o" min="10" max="100" value="${b.opacity}"></label>
        <div class="grid2">
          <label>Появляется, сек<input type="number" class="st" min="0" step="0.5" value="${b.start}"></label>
          <label>Исчезает, сек (0=до конца)<input type="number" class="en" min="0" step="0.5" value="${b.end}"></label>
        </div>`;
      d.querySelector('.nm').textContent = b.name;
      d.onclick = () => { selectedBanner = b.id; renderBanners(); };
      d.querySelector('.banner-head button').onclick = e => {
        e.stopPropagation();
        if (b.kind === 'video') { b.el.pause(); b.el.removeAttribute('src'); b.el.load(); }
        URL.revokeObjectURL(b.url);
        state.banners = state.banners.filter(x => x.id !== b.id);
        renderBanners();
      };
      d.querySelectorAll('[data-pos]').forEach(btn => {
        btn.onclick = e => {
          e.stopPropagation();
          const h = bannerH(b), m = 36;
          const pos = btn.dataset.pos;
          if (pos === 'top') { b.x = W / 2; b.y = h / 2 + m; }
          if (pos === 'bottom') { b.x = W / 2; b.y = H - h / 2 - m; }
          if (pos === 'tl') { b.x = b.w / 2 + m; b.y = h / 2 + m; }
          if (pos === 'tr') { b.x = W - b.w / 2 - m; b.y = h / 2 + m; }
          if (pos === 'bl') { b.x = b.w / 2 + m; b.y = H - h / 2 - m; }
          if (pos === 'br') { b.x = W - b.w / 2 - m; b.y = H - h / 2 - m; }
          if (pos === 'center') { b.x = W / 2; b.y = H / 2; }
        };
      });
      const wIn = d.querySelector('.w'), oIn = d.querySelector('.o');
      wIn.oninput = () => { b.w = +wIn.value; d.querySelector('.wv').textContent = b.w; };
      oIn.oninput = () => { b.opacity = +oIn.value; d.querySelector('.ov').textContent = b.opacity + '%'; };
      d.querySelector('.st').onchange = e => { b.start = Math.max(0, +e.target.value || 0); };
      d.querySelector('.en').onchange = e => { b.end = Math.max(0, +e.target.value || 0); };
      wrap.appendChild(d);
    });
  }
  // перетаскивание баннера по canvas
  let drag = null;
  function canvasPos(e) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H };
  }
  canvas.addEventListener('pointerdown', e => {
    const p = canvasPos(e);
    for (let i = state.banners.length - 1; i >= 0; i--) {
      const b = state.banners[i], h = bannerH(b);
      if (Math.abs(p.x - b.x) <= b.w / 2 && Math.abs(p.y - b.y) <= h / 2) {
        drag = { b, dx: p.x - b.x, dy: p.y - b.y };
        selectedBanner = b.id;
        canvas.setPointerCapture(e.pointerId);
        renderBanners();
        return;
      }
    }
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const p = canvasPos(e);
    drag.b.x = Math.max(0, Math.min(W, p.x - drag.dx));
    drag.b.y = Math.max(0, Math.min(H, p.y - drag.dy));
  });
  canvas.addEventListener('pointerup', () => { drag = null; });


  /* ---------- звук залипалки (WebAudio синтез) ---------- */
  let audioCtx = null, masterGain = null, exportDest = null, videoSrcNode = null, noiseBuf = null;
  let activeVoices = 0;
  const lastSoundAt = {};
  const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
  function ensureAudio() {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return audioCtx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      audioCtx = new AC();
      const comp = audioCtx.createDynamicsCompressor();
      comp.threshold.value = -22; comp.ratio.value = 8;
      comp.connect(audioCtx.destination);
      exportDest = audioCtx.createMediaStreamDestination();
      comp.connect(exportDest);
      masterGain = audioCtx.createGain();
      masterGain.gain.value = state.soundOn ? state.soundVol / 100 * 0.5 : 0;
      masterGain.connect(comp);
      // шум для хруста разрушения
      noiseBuf = audioCtx.createBuffer(1, audioCtx.sampleRate * 0.25, audioCtx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
      // звук исходного видео через тот же граф: микс в экспорт одной дорожкой
      try {
        videoSrcNode = audioCtx.createMediaElementSource(video);
        const vg = audioCtx.createGain();
        vg.gain.value = 0.92;
        videoSrcNode.connect(vg);
        vg.connect(comp);
      } catch (e) { /* если не вышло, экспорт возьмёт captureStream */ }
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    } catch (e) { audioCtx = null; }
    return audioCtx;
  }
  function applySoundSettings() {
    if (masterGain && audioCtx) {
      masterGain.gain.setTargetAtTime(
        state.soundOn ? state.soundVol / 100 * 0.5 : 0, audioCtx.currentTime, 0.05);
    }
  }
  function tone(freq, dur, vol, type, when) {
    if (!audioCtx || activeVoices >= 9) return;
    const t0 = audioCtx.currentTime + (when || 0);
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    const set = state.soundSet;
    osc.type = type || (set === 'glass' ? 'triangle' : set === 'wood' ? 'square' : 'sine');
    osc.frequency.value = freq;
    let peak = vol;
    if (set === 'wood') peak *= 0.55;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    let node = osc;
    if (set === 'wood') {
      const f = audioCtx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 1400;
      osc.connect(f); node = f;
    }
    node.connect(g); g.connect(masterGain);
    if (set === 'glass') { // стеклянный обертон
      const o2 = audioCtx.createOscillator();
      const g2 = audioCtx.createGain();
      o2.type = 'sine'; o2.frequency.value = freq * 2.76;
      g2.gain.setValueAtTime(peak * 0.35, t0);
      g2.gain.exponentialRampToValueAtTime(0.0008, t0 + dur * 0.6);
      o2.connect(g2); g2.connect(masterGain);
      o2.start(t0); o2.stop(t0 + dur);
    }
    activeVoices++;
    osc.onended = () => { activeVoices = Math.max(0, activeVoices - 1); };
    osc.start(t0); osc.stop(t0 + dur + 0.03);
  }
  function noiseHit(dur, vol, freq, delay=0) {
    if (!audioCtx || !noiseBuf || activeVoices >= 9) return;
    const t0 = audioCtx.currentTime + delay;
    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuf;
    const f = audioCtx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = freq || 900; f.Q.value = 0.9;
    const g = audioCtx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    src.connect(f); f.connect(g); g.connect(masterGain);
    activeVoices++;
    src.onended = () => { activeVoices = Math.max(0, activeVoices - 1); };
    src.start(t0); src.stop(t0 + dur + 0.02);
  }
  function noteFreq(pitch, base) {
    const idx = Math.max(0, Math.min(PENTA.length - 1, Math.round((pitch || 0) * (PENTA.length - 1))));
    return (base || 392) * Math.pow(2, PENTA[idx] / 12);
  }
  // рецепт звука события: один для живого звука и офлайн-рендера экспорта
  function fxSoundRecipe(type, pitch, toneFn, noiseFn) {
    if (type === 'bounce') toneFn(noteFreq(pitch), 0.16, 0.16);
    else if (type === 'peg') toneFn(noteFreq(pitch, 523), 0.13, 0.13);
    else if (type === 'note') toneFn(261.63 * Math.pow(2, Math.round((pitch || 0) * 13) / 12 * 1.0), 0.55, 0.30, 'triangle');
    else if (type === 'escape') { const b = noteFreq(pitch, 440); [0, 4, 7, 12].forEach((st, i) => toneFn(b * Math.pow(2, st / 12), 0.34, 0.20, null, i * 0.055)); }
    else if (type === 'double') { const b = noteFreq(pitch, 494); toneFn(b, 0.14, 0.16); toneFn(b * 1.5, 0.18, 0.16, null, 0.05); }
    else if (type === 'gate') toneFn(noteFreq(pitch, 587), 0.22, 0.17);
    else if (type === 'hydraulic') { noiseFn(.2,.08,480); toneFn(84,.19,.09,'sine'); }
    else if (type === 'stress') {
      noiseFn(.085,.12,2300);noiseFn(.069,.085,3100,.103);noiseFn(.064,.102,2150,.143);
    }
    else if (type === 'crack') {
      noiseFn(.21,.32,2850); toneFn(92,.26,.27,'sine'); toneFn(1740,.18,.06,'triangle',.034);
    }
    else if (type === 'rattle' || type === 'coins' || type === 'chime') {
      // Первый хруст оболочки и серия асинхронных отскоков.
      const coins=type==='coins', glass=type==='chime';
      noiseFn(.18,.27,glass?4200:2600);
      toneFn(93,.21,.23,'sine');
      [.054,.103,.155,.235,.324,.45].forEach((delay,i)=>{
        const pitch=[1,.72,1.31,.86,1.11,.69][i];
        if(glass || coins) toneFn((glass?2330:1660)*pitch,glass?.25:.14,.071-i*.007,'sine',delay);
        else noiseFn(.058,.21-i*.019,900+pitch*1280,delay);
      });
    }
    else if (type === 'zap') {
      toneFn(78,.28,.24,'sine');
      noiseFn(.2,.3,3100);
      [.02,.084,.12,.19,.32].forEach((delay,i)=>noiseFn(.043,.21-i*.018,1100+i*722,delay));
    }
    else if (type === 'snap' || type === 'clack') {
      noiseFn(.09,.28,1850);
      toneFn(type==='snap'?133:245,.13,.21,'triangle');
      [.055,.131,.23,.33].forEach((delay,i)=>noiseFn(.075,.22-i*.03,880+i*437,delay));
    }
    else if (type === 'blast' || type === 'rumble') {
      toneFn(61,.58,.33,'sine');
      noiseFn(.22,.38,type==='blast'?1230:485);
      [.09,.17,.27,.39].forEach((delay,i)=>noiseFn(.2,.28-i*.043,640-i*94,delay));
    }
    else if (type === 'crumple') { noiseFn(.18,.23,1200); toneFn(182,.12,.17,'triangle'); }
    else if (type === 'splat') {
      noiseFn(.23,.27,580); toneFn(65,.3,.28,'sine');
      [.034,.075,.123,.216].forEach((delay,i)=>noiseFn(.089,.16-i*.017,930+i*416,delay));
    }
    else if (type === 'boing') { toneFn(149,.19,.18,'sine'); toneFn(267,.12,.10,'sine',.04); }
    else if (type === 'break') noiseFn(0.11, 0.20, 700 + (pitch || 0) * 900);
    else if (type === 'absorb') { const b = 620; toneFn(b, 0.28, 0.16, 'sine'); toneFn(b * 0.5, 0.34, 0.14, 'sine', 0.07); }
    else if (type === 'eat') toneFn(noteFreq(pitch, 659), 0.15, 0.18);
    else if (type === 'win') [0, 4, 7, 12, 16].forEach((st, i) => toneFn(523 * Math.pow(2, st / 12), 0.42, 0.24, 'triangle', i * 0.09));
  }
  const FX_SOUND_MIN_GAP = { bounce: 55, peg: 45, double: 90, break: 80, note: 0 };
  function playFxSound(type, pitch) {
    if (!state.soundOn || (!state.effectOn && !pressDemo.open)) return;
    if (!audioCtx || audioCtx.state !== 'running') return;
    const now = performance.now();
    // троттлинг: при сотнях шариков не превращаемся в кашу
    const minGap = FX_SOUND_MIN_GAP[type] ?? 60;
    if (lastSoundAt[type] && now - lastSoundAt[type] < minGap) return;
    lastSoundAt[type] = now;
    fxSoundRecipe(type, pitch,
      (f, d, v, t, dl) => tone(f, d, v, t, dl),
      (d, v, f, dl) => noiseHit(d, v, f, dl));
  }
  // офлайн-экспорт перехватывает события сюда: {type, pitch, t}
  let fxSoundSink = null;
  if (window.FX) window.FX.onSound = (type, pitch) => {
    if (fxSoundSink) fxSoundSink(type, pitch);
    else playFxSound(type, pitch);
  };
  // политика автоплея: звук оживает после первого взаимодействия
  ['pointerdown', 'keydown'].forEach(ev =>
    document.addEventListener(ev, () => { if (state.soundOn) ensureAudio(); }, { passive: true }));

  /* ---------- случайные мутации ---------- */
  let mutateTimer = 0, mutateSpeedFactor = 1, mutateSpeedTarget = 1;
  let colorFrom = null, colorTo = null, colorMix = 1;
  function hexToRgb(hex) {
    const n = parseInt(String(hex).replace('#', ''), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(c) {
    return '#' + c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
  }
  function runMutation() {
    if (Math.random() < 0.55) {
      // палитра: плавный переход цветов за ~3 секунды
      const p = PALETTES[Math.floor(Math.random() * PALETTES.length)];
      colorFrom = [state.color1, state.color2, state.fxBg].map(hexToRgb);
      colorTo = p.map(hexToRgb);
      colorMix = 0;
    } else {
      // скорость: плавный дрейф множителя
      mutateSpeedTarget = 0.78 + Math.random() * 0.62;
    }
  }
  function stepMutations(dt) {
    if (!state.mutateOn || !state.effectOn) return;
    mutateTimer += dt;
    if (mutateTimer >= Math.max(5, state.mutateEvery)) {
      mutateTimer = 0;
      runMutation();
    }
    mutateSpeedFactor += (mutateSpeedTarget - mutateSpeedFactor) * Math.min(1, dt * 0.5);
    if (colorMix < 1 && colorFrom && colorTo) {
      colorMix = Math.min(1, colorMix + dt / 3);
      const k = colorMix * colorMix * (3 - 2 * colorMix);
      const mix = i => rgbToHex(colorFrom[i].map((v, j) => v + (colorTo[i][j] - v) * k));
      state.color1 = mix(0); state.color2 = mix(1); state.fxBg = mix(2);
      if (colorMix >= 1) {
        $('fxColor1').value = state.color1; $('fxColor2').value = state.color2; $('fxBg').value = state.fxBg;
      }
    }
  }

  /* ---------- отрисовка кадра ---------- */
  let fxTime = 0, lastTs = performance.now();
  // обычный экспорт может рендерить в 720×1280 (лёгкий режим): логические
  // координаты те же 1080×1920, физический канвас меньше, кадр дешевле
  let rtExportScale = 1;
  let drawCount = 0;
  // src (офлайн-экспорт): {w, h, t, progress, drawTo(ctx,dx,dy,dw,dh), bannerDrawables}
  // без src кадр берётся из предпросмотра (video + текущее время)
  const blurCanvas = document.createElement('canvas');
  let blurKey = '';
  const fxImageCanvas = document.createElement('canvas');
  function drawFxImage(frame, x, y, w, h) {
    if (fxImageCanvas.width !== frame.width || fxImageCanvas.height !== frame.height) {
      fxImageCanvas.width = frame.width;
      fxImageCanvas.height = frame.height;
    }
    const fc = fxImageCanvas.getContext('2d');
    fc.putImageData(new ImageData(
      new Uint8ClampedArray(frame.buffer), frame.width, frame.height), 0, 0);
    ctx.drawImage(fxImageCanvas, x, y, w, h);
  }
  function drawFrame(forExport, src) {
    // предпросмотр рисуем в уменьшенном разрешении (координаты логические
    // 1080×1920, канва физически меньше), экспорт — 1:1
    const rs = src ? 1 : forExport ? rtExportScale : previewScale();
    drawCount++;
    ctx.setTransform(rs, 0, 0, rs, 0, 0);
    const zonePx = state.effectOn ? Math.round(H * state.zoneH / 100) : 0;
    const vidH = H - zonePx;
    // фон: полный чёрный заливаем только если его не перекроет блюр/цвет
    // и зона эффекта, иначе это лишний overdraw на весь кадр
    if (!(((src ? src.w : video.videoWidth) > 0) && (state.bgMode === 'blur' || state.bgMode === 'color') && zonePx > 0)) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
    }
    const vw = src ? src.w : video.videoWidth;
    const vh = src ? src.h : video.videoHeight;
    const hasVideo = src ? vw > 0 : (state.current >= 0 && vw > 0);
    const drawSrc = (c, dx, dy, dw, dh) => {
      if (src) src.drawTo(c, dx, dy, dw, dh);
      else c.drawImage(video, dx, dy, dw, dh);
    };
    if (hasVideo) {
      if (state.bgMode === 'blur') {
        // блюр через даунскейл в 144px и обратно: визуально тот же, что
        // ctx.filter blur(46px) по полному кадру, но в разы дешевле.
        // Маленький канвас пересчитываем только когда кадр видео сменился.
        const bw = 144, bh = Math.max(2, Math.round(bw * vidH / W));
        const key = src ? 'src' : [state.current, video.currentTime.toFixed(2), vidH].join('|');
        if (blurCanvas.width !== bw || blurCanvas.height !== bh) {
          blurCanvas.width = bw; blurCanvas.height = bh; blurKey = '';
        }
        // экспорт: фон каждый кадр (раньше каждый 3-й давал 10 fps фона
        // при 30 fps ролика и ощущение подмораживания). Экономия — только
        // в предпросмотре, где маленький канвас кэшируется по времени видео.
        const blurStale = (src || forExport) ? true : key !== blurKey;
        if (blurStale) {
          blurKey = key;
          const bc = blurCanvas.getContext('2d');
          bc.filter = 'brightness(0.62) saturate(1.25)';
          const k = Math.max(bw / vw, bh / vh) * 1.18;
          drawSrc(bc, (bw - vw * k) / 2, (bh - vh * k) / 2, vw * k, vh * k);
          bc.filter = 'none';
        }
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = forExport ? 'low' : 'medium'; // фон размыт, high тут только жрёт CPU
        ctx.drawImage(blurCanvas, 0, 0, W, vidH);
        ctx.restore();
      } else if (state.bgMode === 'color') {
        ctx.fillStyle = state.bgColor;
        ctx.fillRect(0, 0, W, vidH);
      }
      // само видео
      let dw, dh;
      if (state.fitMode === 'fill') {
        const k = Math.max(W / vw, vidH / vh);
        dw = vw * k; dh = vh * k;
      } else {
        const k = Math.min(W / vw, vidH / vh);
        dw = vw * k; dh = vh * k;
      }
      dw *= state.vidScale / 100; dh *= state.vidScale / 100;
      const dx = (W - dw) / 2 + state.vidX;
      const dy = (vidH - dh) / 2 + state.vidY;
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, W, vidH); ctx.clip();
      drawSrc(ctx, dx, dy, dw, dh);
      ctx.restore();
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#16204a'); g.addColorStop(1, '#0b0e17');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, vidH);
    }
    // залипалка снизу
    if (state.effectOn && zonePx > 0) {
      ctx.save();
      ctx.globalAlpha = state.zoneAlpha / 100;
      const fxProgress = src ? src.progress : progress();
      if (src && src.fxFrame) {
        drawFxImage(src.fxFrame, 0, vidH, W, zonePx);
      } else if (!src && fxWorker.ready) {
        // предпросмотр и realtime-экспорт: последний кадр воркера,
        // следующий запрашиваем без ожидания и без очереди
        const scale = forExport ? rtExportScale : previewScale();
        const key = fxWorkerKey(zonePx, scale);
        if (fxWorker.lastFrame && fxWorker.lastKey === key) {
          drawFxImage(fxWorker.lastFrame, 0, vidH, W, zonePx);
        } else {
          ctx.fillStyle = state.fxBg;
          ctx.fillRect(0, vidH, W, zonePx);
        }
        requestFxFrame(zonePx, scale, fxTime, fxProgress, false);
      } else {
        const fxT0 = performance.now();
        window.FX.draw(state.effect, ctx, 0, vidH, W, zonePx, fxTime,
          fxSettings(), fxProgress);
        diag.sampleFxMain(performance.now() - fxT0);
      }
      ctx.restore();
      // разделительная линия
      ctx.fillStyle = state.color1;
      ctx.fillRect(0, vidH - 3, W, 6);
    }
    // баннеры
    const tNow = src ? src.t : video.currentTime - state.trimStart;
    state.banners.forEach(b => {
      if (tNow < b.start) return;
      if (b.end > 0 && tNow > b.end) return;
      const h = bannerH(b);
      const drawable = (src && src.bannerDrawables && src.bannerDrawables.get(b.id)) || b.el;
      ctx.save();
      ctx.globalAlpha = b.opacity / 100;
      try { ctx.drawImage(drawable, b.x - b.w / 2, b.y - h / 2, b.w, h); } catch (e) {}
      ctx.restore();
      if (!forExport && b.id === selectedBanner) {
        ctx.save();
        ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 4; ctx.setLineDash([16, 12]);
        ctx.strokeRect(b.x - b.w / 2, b.y - h / 2, b.w, h);
        ctx.restore();
      }
    });
    drawLabels(forExport, vidH);
    if (state.safeZones && !forExport) drawSafeZones();
  }
  function drawLabels(forExport, vidH) {
    // заголовок
    if (state.title.trim()) drawTitle();
    // водяной знак
    if (state.watermark.trim()) {
      ctx.save();
      ctx.font = '700 44px Arial';
      ctx.textAlign = 'right';
      if (!forExport || state.expFxQuality === 'full') {
        ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 10;
      }
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      const yPos = state.effectOn ? vidH - 34 : H - 210;
      ctx.fillText(state.watermark.trim(), W - 34, yPos);
      ctx.restore();
    }
  }
  async function labelPng(height) {
    const layer = document.createElement('canvas');
    layer.width = W; layer.height = H;
    const saved = ctx;
    try {
      ctx = layer.getContext('2d');
      drawLabels(true, H-height);
    } finally { ctx = saved; }
    return new Promise((resolve,reject) => layer.toBlob(blob =>
      blob ? resolve(blob) : reject(new Error('Не удалось собрать слой текста')), 'image/png'));
  }
  let titleCache = { key: '', shown: [], widest: 0 };
  function drawTitle() {
    const text = state.title.trim();
    ctx.save();
    ctx.font = `800 ${state.titleSize}px Arial`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // перенос по словам кэшируем: measureText каждый кадр не нужен
    const cacheKey = text + '|' + state.titleSize;
    if (titleCache.key !== cacheKey) {
      const maxW = W - 110;
      const words = text.split(/\s+/);
      const lines = [];
      let line = '';
      words.forEach(word => {
        const test = line ? line + ' ' + word : word;
        if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = word; }
        else line = test;
      });
      if (line) lines.push(line);
      const shown = lines.slice(0, 3);
      titleCache = {
        key: cacheKey, shown,
        widest: shown.length ? Math.max(...shown.map(l => ctx.measureText(l).width)) : 0,
      };
    }
    const shown = titleCache.shown;
    const lh = state.titleSize * 1.22;
    const blockH = shown.length * lh;
    const top = 92;
    if (state.titleBgOn) {
      const widest = titleCache.widest;
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = state.titleBg;
      roundRectPath((W - widest) / 2 - 36, top - 22, widest + 72, blockH + 44, 28);
      ctx.fill();
      ctx.globalAlpha = 1;
    } else if (state.expFxQuality === 'full') {
      ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 14;
    }
    ctx.fillStyle = state.titleColor;
    shown.forEach((l, i) => ctx.fillText(l, W / 2, top + lh / 2 + i * lh));
    ctx.restore();
  }
  function roundRectPath(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function drawSafeZones() {
    ctx.save();
    ctx.strokeStyle = 'rgba(34,211,238,0.9)'; ctx.lineWidth = 4; ctx.setLineDash([22, 16]);
    ctx.fillStyle = 'rgba(34,211,238,0.10)';
    // верх: поиск/камера
    ctx.fillRect(0, 0, W, 190); ctx.strokeRect(0, 0, W, 190);
    // низ: название, описание, музыка
    ctx.fillRect(0, H - 430, W - 190, 430); ctx.strokeRect(0, H - 430, W - 190, 430);
    // правая колонка кнопок
    ctx.fillStyle = 'rgba(255,59,122,0.12)';
    ctx.strokeStyle = 'rgba(255,59,122,0.9)';
    ctx.fillRect(W - 190, H - 1150, 190, 1150); ctx.strokeRect(W - 190, H - 1150, 190, 1150);
    ctx.setLineDash([]);
    ctx.fillStyle = '#fff'; ctx.font = '700 38px Arial'; ctx.textAlign = 'center';
    ctx.fillText('верх YouTube', W / 2, 105);
    ctx.fillText('название и описание', (W - 190) / 2, H - 200);
    ctx.save();
    ctx.translate(W - 95, H - 575); ctx.rotate(-Math.PI / 2);
    ctx.fillText('кнопки лайк / комменты', 0, 12);
    ctx.restore();
    ctx.restore();
  }

  // При экспорте предпросмотр НЕ показываем: поверх канваса статичная
  // заглушка с прогрессом, весь рендер идёт в фоне (OffscreenCanvas /
  // невидимый канвас захвата) и не конкурирует с видимым предпросмотром.
  // Видимость ведём от state.exporting одним интервалом — так оверлей
  // гарантированно снимется на любом выходе из любого движка, включая
  // ошибки и отмену, а предпросмотр сам вернётся (loop снова рисует).
  function syncExportOverlay() {
    const ov = $('exportOverlay');
    if (!ov) return;
    const on = !!state.exporting;
    if (ov.hidden === !on) {
      if (!on) return;
    } else {
      ov.hidden = !on;
      if (!on) return;
    }
    const txt = $('exportText') ? $('exportText').textContent : '';
    if (txt) $('exportOverlayText').textContent = txt;
    const fill = $('exportFill') ? $('exportFill').style.width : '0%';
    $('exportOverlayFill').style.width = fill || '0%';
  }
  setInterval(syncExportOverlay, 250);
  // Залипалка при каждом экспорте играет заново с нуля: состояние эффекта,
  // время и мутации сбрасываем детерминированно, счётчик стартует с начала.
  // Снимок цветов/мутаций возвращаем после экспорта, чтобы предпросмотр
  // не уехал от настроек пользователя.
  function resetEffectForExport() {
    const saved = {
      colors: [state.color1, state.color2, state.fxBg],
      mut: { timer: mutateTimer, factor: mutateSpeedFactor, target: mutateSpeedTarget, mix: colorMix },
    };
    window.FX.reset();
    fxWorkerReset();
    fxTime = 0;
    mutateTimer = 0; mutateSpeedFactor = 1; mutateSpeedTarget = 1; colorMix = 1;
    return saved;
  }
  function restoreEffectAfterExport(saved) {
    if (saved) {
      state.color1 = saved.colors[0]; state.color2 = saved.colors[1]; state.fxBg = saved.colors[2];
      mutateTimer = saved.mut.timer; mutateSpeedFactor = saved.mut.factor;
      mutateSpeedTarget = saved.mut.target; colorMix = saved.mut.mix;
    }
    window.FX.reset();
    fxWorkerReset();
    fxTime = 0;
  }

  let lastRenderTs = 0, lastDomSync = 0;
  // Пейсинг обычного экспорта: кадры рисуем строго по расписанию fps и
  // отдаём в захват вручную (captureStream(0) + requestFrame), а не как
  // получится. Иначе при дорогом кадре захват берёт дубли/пропуски и
  // готовый файл дёргается. Тут же меряем реальный fps рендера.
  const rtExport = {
    active: false, fps: 30, nextAt: 0, lastDrawTs: 0,
    drawn: 0, dropped: 0, emaFps: 0, track: null, canvas: null, lastCopy: 0,
  };
  function loop(ts) {
    requestAnimationFrame(loop);
    if (pressDemo.open || state.fastExporting || (state.exporting && !rtExport.active) || document.hidden) {
      // экспорт/скрытая вкладка не участвуют в замерах предпросмотра и не
      // копят долг планировщика: после возврата расписание начнётся заново
      lastRenderTs = 0;
      previewScheduler.reset();
      adaptive.resetWindows();
      diag.resetWindow();
      return;
    }
    const q = PREVIEW_QUALITY[state.previewQuality];
    if (rtExport.active) {
      const interval = 1000 / rtExport.fps;
      if (ts < rtExport.nextAt - 2) return;
      if (rtExport.nextAt && ts - rtExport.nextAt > interval) {
        rtExport.dropped += Math.floor((ts - rtExport.nextAt) / interval);
        rtExport.nextAt = ts;
      }
      rtExport.nextAt = (rtExport.nextAt || ts) + interval;
      if (rtExport.lastDrawTs) {
        const inst = 1000 / Math.max(1, ts - rtExport.lastDrawTs);
        rtExport.emaFps = rtExport.emaFps ? rtExport.emaFps * 0.85 + inst * 0.15 : inst;
      }
      rtExport.lastDrawTs = ts;
      const dt = 1 / rtExport.fps;
      stepMutations(dt);
      fxTime += dt * state.speed * mutateSpeedFactor;
      const rtT0 = performance.now();
      try { drawFrame(true); } catch (e) { diag.renderError('realtime drawFrame: ' + errText(e)); }
      sampleExportFrame(performance.now() - rtT0);
      rtExport.drawn++;
      if (rtExport.track && rtExport.track.requestFrame) {
        try { rtExport.track.requestFrame(); } catch (e) {}
      }
      if (duration() && ts - lastDomSync > 250) {
        lastDomSync = ts;
        if (document.activeElement !== $('seek')) $('seek').value = video.currentTime;
        $('timeCur').textContent = fmt(video.currentTime);
      }
      return;
    }
    const idle = !state.playing && !state.effectOn;
    const targetMs = idle ? 200 : 1000 / q.fps;
    if (!previewScheduler.shouldRender(ts, targetMs)) {
      diag.schedulerSkipped++;
      diag.win.schedulerSkipped++;
      return;
    }
    const intervalMs = lastRenderTs ? ts - lastRenderTs : targetMs;
    const dt = Math.min(0.1, Math.max(0, intervalMs / 1000));
    lastRenderTs = ts;
    if (!state.story || !duration() || !video.paused) {
      stepMutations(dt);
      fxTime += dt * state.speed * mutateSpeedFactor;
    }
    checkVideoLoop();
    const drawT0 = performance.now();
    try { drawFrame(false); } catch (e) { diag.renderError('preview drawFrame: ' + errText(e)); }
    const drawMs = performance.now() - drawT0;
    // Адаптив: только активное воспроизведение/эффект. Пауза без эффекта
    // (idle) качество не трогает вообще — раньше именно она уводила
    // предпросмотр в мыло навсегда.
    const adaptBefore = { scale: adaptive.state.scale, degrade: adaptive.state.degrade };
    if (adaptive.update({
      active: !idle,
      intervalMs,
      targetMs,
      drawMs,
      dtSec: dt,
    })) {
      applyPreviewSize();
      const down = adaptive.state.scale < adaptBefore.scale ||
        adaptive.state.degrade > adaptBefore.degrade;
      diag.event('adaptive',
        `${down ? 'деградация' : 'восстановление'}: scale ${adaptBefore.scale.toFixed(2)}→${adaptive.state.scale.toFixed(2)}` +
        ` degrade ${adaptBefore.degrade}→${adaptive.state.degrade}` +
        ` разрешение ${canvas.width}x${canvas.height}` +
        ` кадр ${fmtMs(drawMs)} мс интервал ${fmtMs(intervalMs)}/${fmtMs(targetMs)} мс`);
    }
    diag.samplePreview(intervalMs, targetMs, drawMs, idle);
    if (duration() && ts - lastDomSync > 250) {
      lastDomSync = ts;
      if (document.activeElement !== $('seek')) $('seek').value = video.currentTime;
      $('timeCur').textContent = fmt(video.currentTime);
    }
  }

  /* ---------- понятное сохранение экспорта ----------
     Папка через File System Access API (Chrome/Edge, localhost/https):
     handle запоминается в IndexedDB, экспорт пишет файл прямо в папку.
     Если папки нет или API недоступно — обычный download, и честно
     пишем, что файл ушёл в папку загрузок браузера. Результат каждого
     экспорта — крупная плашка, которая сама не исчезает, плюс список
     последних экспортов во вкладке «Экспорт». */
  const saveState = {
    dirHandle: null,       // FileSystemDirectoryHandle или null
    permission: 'none',    // none | granted | prompt | denied | unsupported
    history: [],           // последние экспорты, новые сверху
    usedNames: new Set(),  // имена за сессию, чтобы download не конфликтовал
    batch: null,           // массив результатов пакетного экспорта
  };
  let exportSeq = 1;

  function folderApiSupported() {
    return window.isSecureContext && typeof window.showDirectoryPicker === 'function';
  }
  function fmtSize(bytes) {
    if (!isFinite(bytes)) return '?';
    if (bytes < 1024) return bytes + ' Б';
    if (bytes < 1048576) return (bytes / 1024).toFixed(0) + ' КБ';
    return (bytes / 1048576).toFixed(1).replace('.', ',') + ' МБ';
  }
  function fmtClock(d) {
    return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
  function sanitizeNamePart(s, maxLen) {
    const clean = String(s || '')
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[.\-]+|[.\-]+$/g, '');
    return (clean || 'video').slice(0, maxLen || 70);
  }
  function effectNameForFile() {
    if (!state.effectOn) return 'без-залипалки';
    const fx = window.FX && window.FX.list.find(f => f.id === state.effect);
    return fx ? fx.name : state.effect;
  }
  // имя: исходное + эффект + дата-время, например
  // бабушка-Побег-из-колец-2026-12-25-153042.mp4
  function makeExportFilename(sourceName, ext, when) {
    const base = sanitizeNamePart(String(sourceName || 'video').replace(/\.[^.]+$/, ''), 60);
    const fx = sanitizeNamePart(effectNameForFile(), 40);
    const d = when || new Date();
    const p = n => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
    return `${base}-${fx}-${stamp}.${ext}`;
  }
  function numberedName(filename, n) {
    if (n <= 1) return filename;
    const dot = filename.lastIndexOf('.');
    return dot > 0 ? `${filename.slice(0, dot)} (${n})${filename.slice(dot)}` : `${filename} (${n})`;
  }

  /* IndexedDB: запоминаем handle папки между открытиями */
  function idbOpen() {
    return new Promise((res, rej) => {
      const rq = indexedDB.open('shorts-save', 1);
      rq.onupgradeneeded = () => { rq.result.createObjectStore('handles'); };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    });
  }
  async function idbSetHandle(handle) {
    const db = await idbOpen();
    return new Promise((res, rej) => {
      const tx = db.transaction('handles', 'readwrite');
      if (handle) tx.objectStore('handles').put(handle, 'exportDir');
      else tx.objectStore('handles').delete('exportDir');
      tx.oncomplete = () => { db.close(); res(); };
      tx.onerror = () => { db.close(); rej(tx.error); };
    });
  }
  async function idbGetHandle() {
    const db = await idbOpen();
    return new Promise((res, rej) => {
      const rq = db.transaction('handles', 'readonly').objectStore('handles').get('exportDir');
      rq.onsuccess = () => { db.close(); res(rq.result || null); };
      rq.onerror = () => { db.close(); rej(rq.error); };
    });
  }

  async function refreshFolderPermission(request) {
    const h = saveState.dirHandle;
    if (!h) { saveState.permission = folderApiSupported() ? 'none' : 'unsupported'; return saveState.permission; }
    try {
      let perm = await h.queryPermission({ mode: 'readwrite' });
      if (perm === 'prompt' && request) perm = await h.requestPermission({ mode: 'readwrite' });
      saveState.permission = perm;
    } catch (e) {
      saveState.permission = 'denied';
    }
    renderSaveFolder();
    return saveState.permission;
  }
  function renderSaveFolder() {
    const info = $('saveFolderInfo');
    const btn = $('btnPickFolder');
    const clear = $('btnClearFolder');
    if (!info) return;
    info.className = 'save-folder-info';
    if (!folderApiSupported()) {
      info.classList.add('warn');
      info.textContent = '⚠ Этот браузер не умеет выбирать папку сохранения. Готовые файлы будут уходить в папку загрузок браузера. Для выбора папки открой сайт в Chrome или Edge через localhost.';
      btn.disabled = true;
      btn.textContent = '📁 Папка сохранения недоступна';
      clear.hidden = true;
      return;
    }
    btn.disabled = false;
    if (!saveState.dirHandle) {
      info.textContent = 'Папка не выбрана. Файлы будут уходить в папку загрузок браузера.';
      btn.textContent = '📁 Папка сохранения';
      clear.hidden = true;
      return;
    }
    clear.hidden = false;
    const name = saveState.dirHandle.name;
    if (saveState.permission === 'granted') {
      info.classList.add('ok');
      info.textContent = `✅ Сохраняю в папку: ${name}`;
      btn.textContent = '📁 Сменить папку';
    } else if (saveState.permission === 'prompt') {
      info.classList.add('warn');
      info.textContent = `📁 Папка запомнена: ${name}. Браузер попросит подтвердить доступ при экспорте или нажми кнопку ниже.`;
      btn.textContent = `🔓 Подтвердить доступ к «${name}»`;
    } else {
      info.classList.add('err');
      info.textContent = `⚠ Нет доступа к папке: ${name}. Разрешение отозвано или папка недоступна. Выбери папку заново, иначе файлы уйдут в загрузки браузера.`;
      btn.textContent = '📁 Выбрать папку заново';
    }
  }
  async function pickSaveFolder() {
    if (!folderApiSupported()) { renderSaveFolder(); return null; }
    // если папка запомнена, но доступ надо подтвердить — сначала подтверждение
    if (saveState.dirHandle && saveState.permission === 'prompt') {
      const perm = await refreshFolderPermission(true);
      if (perm === 'granted') {
        toast('✅ Доступ к папке «' + saveState.dirHandle.name + '» подтверждён');
        return saveState.dirHandle;
      }
    }
    try {
      const handle = await window.showDirectoryPicker({ id: 'shorts-export', mode: 'readwrite' });
      saveState.dirHandle = handle;
      await refreshFolderPermission(true);
      try { await idbSetHandle(handle); } catch (e) { /* папка выбрана на эту сессию */ }
      renderSaveFolder();
      toast('✅ Готовые ролики будут сохраняться в папку «' + handle.name + '»');
      return handle;
    } catch (e) {
      if (e && e.name === 'AbortError') return null; // пользователь отменил выбор
      toast('⚠ Не удалось выбрать папку: ' + (e && e.message ? e.message : e));
      return null;
    }
  }
  async function clearSaveFolder() {
    saveState.dirHandle = null;
    saveState.permission = folderApiSupported() ? 'none' : 'unsupported';
    try { await idbSetHandle(null); } catch (e) {}
    renderSaveFolder();
    toast('Папка сброшена. Файлы будут уходить в загрузки браузера');
  }
  async function restoreSaveFolder() {
    if (!folderApiSupported()) { saveState.permission = 'unsupported'; renderSaveFolder(); return; }
    try {
      const handle = await idbGetHandle();
      if (handle) {
        saveState.dirHandle = handle;
        await refreshFolderPermission(false);
        return;
      }
    } catch (e) { /* IndexedDB недоступна, работаем без запоминания */ }
    renderSaveFolder();
  }
  // вызывается по клику экспорта, пока браузер ещё разрешает запрос доступа
  async function ensureSaveReady() {
    if (!saveState.dirHandle) return;
    if (saveState.permission !== 'granted') await refreshFolderPermission(true);
  }

  async function uniqueNameInFolder(dir, filename) {
    for (let n = 1; n < 1000; n++) {
      const candidate = numberedName(filename, n);
      try {
        await dir.getFileHandle(candidate, { create: false });
        // файл существует — пробуем следующий номер
      } catch (e) {
        if (e && e.name === 'NotFoundError') return candidate;
        throw e;
      }
    }
    return numberedName(filename, Date.now() % 100000);
  }
  function uniqueNameForDownload(filename) {
    let n = 1;
    while (saveState.usedNames.has(numberedName(filename, n))) n++;
    const name = numberedName(filename, n);
    saveState.usedNames.add(name);
    if (saveState.usedNames.size > 400) {
      // Set растёт весь сеанс: держим только последние имена
      const it = saveState.usedNames.values();
      for (let i = 0; i < 200; i++) saveState.usedNames.delete(it.next().value);
    }
    return name;
  }
  function downloadBlob(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  function addHistoryEntry(entry) {
    saveState.history.unshift(entry);
    // blob держим только у последних экспортов и в пределах ~120 МБ суммарно:
    // восемь роликов по 30 МБ съели бы четверть гигабайта вкладки
    let heldBytes = 0;
    saveState.history.forEach((e, i) => {
      if (!e.blob) return;
      heldBytes += e.blob.size;
      if (i >= 4 || heldBytes > 120 * 1048576) e.blob = null;
    });
    if (saveState.history.length > 30) saveState.history.length = 30;
    renderExportHistory();
  }
  function entryMetaText(e) {
    const bits = [fmtSize(e.size), 'папка: ' + e.folderLabel, fmtClock(e.savedAt)];
    if (e.durationSec) bits.push('ролик ' + fmt(e.durationSec) + ' сек');
    return bits.join(' · ');
  }
  function renderExportHistory() {
    const wrap = $('exportHistory');
    if (!wrap) return;
    wrap.innerHTML = '';
    if (!saveState.history.length) {
      wrap.innerHTML = '<p class="hint">Пока ничего не экспортировалось. После экспорта здесь будут имя файла, размер, папка и время.</p>';
      return;
    }
    saveState.history.forEach(e => {
      const d = document.createElement('div');
      d.className = 'export-item' + (e.status === 'error' ? ' err' : '');
      const title = document.createElement('div');
      title.className = 'fn';
      title.textContent = (e.status === 'error' ? '⚠ ' : '✅ ') + e.filename;
      const meta = document.createElement('div');
      meta.className = 'meta';
      meta.textContent = e.status === 'error'
        ? 'НЕ сохранено: ' + e.error + ' · ' + fmtSize(e.size) + ' · ' + fmtClock(e.savedAt)
        : entryMetaText(e);
      const acts = document.createElement('div');
      acts.className = 'acts';
      if (e.blob) {
        const open = document.createElement('button');
        open.className = 'btn ghost';
        open.textContent = '▶ Открыть';
        open.onclick = () => { const u = URL.createObjectURL(e.blob); window.open(u, '_blank'); setTimeout(() => URL.revokeObjectURL(u), 60000); };
        const again = document.createElement('button');
        again.className = 'btn ghost';
        again.textContent = '⬇ Скачать снова';
        again.onclick = () => downloadBlob(e.blob, e.filename);
        acts.append(open, again);
        if (e.status === 'error') {
          const toFolder = document.createElement('button');
          toFolder.className = 'btn primary';
          toFolder.textContent = '📁 Выбрать папку и сохранить';
          toFolder.onclick = async () => {
            const dir = await pickSaveFolder();
            if (dir) await retrySaveEntry(e);
          };
          acts.appendChild(toFolder);
        }
      } else {
        const note = document.createElement('span');
        note.className = 'meta';
        note.textContent = 'Файл уже лежит в папке, в памяти браузера его больше нет.';
        acts.appendChild(note);
      }
      if (e.logRef) acts.appendChild(makeLogButton(e.logRef, '🧾 Лог'));
      d.append(title, meta, acts);
      wrap.appendChild(d);
    });
  }

  function showSaveResult(entries, opts) {
    const box = $('saveResult');
    if (!box || !entries.length) return;
    const isError = entries.some(e => e.status === 'error');
    const isBatch = entries.length > 1 || (opts && opts.batch);
    box.className = 'save-result' + (isError ? ' err' : '');
    box.innerHTML = '';
    const close = document.createElement('button');
    close.className = 'close';
    close.textContent = '✕';
    close.title = 'Закрыть';
    close.onclick = () => { box.hidden = true; };
    const h = document.createElement('h3');
    h.textContent = isError
      ? '⚠ Видео готово, но не сохранилось'
      : isBatch ? `✅ Готово: сохранено файлов — ${entries.length}` : '✅ Видео сохранено';
    box.append(close, h);
    if (!isBatch) {
      const e = entries[0];
      const fileline = document.createElement('div');
      fileline.className = 'fileline';
      fileline.textContent = e.filename;
      const details = document.createElement('div');
      details.className = 'details';
      if (e.status === 'error') {
        details.innerHTML = 'Причина: <b></b><br>Файл не потерян, он ещё в памяти вкладки. Скачай его обычным способом или выбери папку заново.';
        details.querySelector('b').textContent = e.error;
      } else {
        details.innerHTML =
          'Куда: <b class="where"></b><br>' +
          'Размер: <b>' + fmtSize(e.size) + '</b>' +
          (e.durationSec ? ' · длительность ролика <b>' + fmt(e.durationSec) + ' сек</b>' : '') +
          '<br>Время: <b>' + fmtClock(e.savedAt) + '</b>';
        details.querySelector('.where').textContent =
          e.where === 'folder' ? 'папка «' + e.folderLabel + '»' : 'папка загрузок браузера';
      }
      box.append(fileline, details);
      const acts = document.createElement('div');
      acts.className = 'acts';
      if (e.blob) {
        const open = document.createElement('button');
        open.className = 'btn';
        open.textContent = '▶ Открыть видео';
        open.onclick = () => { const u = URL.createObjectURL(e.blob); window.open(u, '_blank'); setTimeout(() => URL.revokeObjectURL(u), 60000); };
        acts.appendChild(open);
        if (e.status === 'error') {
          const dl = document.createElement('button');
          dl.className = 'btn primary';
          dl.textContent = '⬇ Скачать обычным способом';
          dl.onclick = async () => { await saveEntryViaDownload(e); };
          const pick = document.createElement('button');
          pick.className = 'btn';
          pick.textContent = '📁 Выбрать папку заново';
          pick.onclick = async () => {
            const dir = await pickSaveFolder();
            if (dir) await retrySaveEntry(e);
          };
          acts.append(dl, pick);
        } else {
          const again = document.createElement('button');
          again.className = 'btn ghost';
          again.textContent = '⬇ Скачать ещё раз';
          again.onclick = () => downloadBlob(e.blob, e.filename);
          acts.appendChild(again);
        }
      }
      if (e.logRef) acts.appendChild(makeLogButton(e.logRef, '🧾 Лог экспорта'));
      box.appendChild(acts);
    } else {
      const ul = document.createElement('ul');
      entries.forEach(e => {
        const li = document.createElement('li');
        const fn = document.createElement('div');
        fn.className = 'fileline';
        fn.style.margin = '0';
        fn.textContent = (e.status === 'error' ? '⚠ ' : '✅ ') + e.filename;
        const meta = document.createElement('div');
        meta.className = 'details';
        meta.textContent = e.status === 'error'
          ? 'НЕ сохранено: ' + e.error + ' · ' + fmtSize(e.size)
          : entryMetaText(e);
        li.append(fn, meta);
        if (e.logRef) li.appendChild(makeLogButton(e.logRef, '🧾 Лог'));
        ul.appendChild(li);
      });
      box.appendChild(ul);
      const acts = document.createElement('div');
      acts.className = 'acts';
      const hist = document.createElement('button');
      hist.className = 'btn';
      hist.textContent = '📋 Список экспортов';
      hist.onclick = () => {
        document.querySelector('[data-tab="export"]').click();
        $('exportHistory').scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
      acts.appendChild(hist);
      if (isError) {
        const pick = document.createElement('button');
        pick.className = 'btn primary';
        pick.textContent = '📁 Выбрать папку заново';
        pick.onclick = () => pickSaveFolder();
        acts.appendChild(pick);
      }
      box.appendChild(acts);
    }
    box.hidden = false;
  }

  async function writeEntryToFolder(entry) {
    const dir = saveState.dirHandle;
    const perm = await refreshFolderPermission(false);
    if (perm !== 'granted') {
      throw new Error('нет доступа к папке «' + dir.name + '», разрешение отозвано');
    }
    const filename = await uniqueNameInFolder(dir, entry.filename);
    const fileHandle = await dir.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    try {
      await writable.write(entry.blob);
      await writable.close();
    } catch (e) {
      try { await writable.abort(); } catch (e2) {}
      throw e;
    }
    // проверяем, что файл реально лёг и размер совпал
    const file = await fileHandle.getFile();
    if (file.size !== entry.blob.size) {
      throw new Error('файл в папке получился другого размера (' + fmtSize(file.size) + ' вместо ' + fmtSize(entry.blob.size) + ')');
    }
    entry.filename = filename;
    entry.where = 'folder';
    entry.folderLabel = dir.name;
    entry.status = 'saved';
    entry.error = '';
    entry.savedAt = new Date();
  }
  async function saveEntryViaDownload(entry) {
    entry.filename = uniqueNameForDownload(entry.filename);
    downloadBlob(entry.blob, entry.filename);
    entry.where = 'downloads';
    entry.folderLabel = 'Загрузки браузера';
    entry.status = 'saved';
    entry.error = '';
    entry.savedAt = new Date();
    renderExportHistory();
    showSaveResult([entry]);
    return entry;
  }
  async function retrySaveEntry(entry) {
    try {
      await writeEntryToFolder(entry);
    } catch (e) {
      entry.status = 'error';
      entry.error = e && e.message ? e.message : String(e);
    }
    renderExportHistory();
    showSaveResult([entry]);
    return entry;
  }

  // главная точка сохранения: папка, если выбрана и есть доступ,
  // иначе честный download в загрузки браузера
  async function saveExportBlob(blob, sourceName, ext, durationSec) {
    const entry = {
      id: exportSeq++,
      filename: makeExportFilename(sourceName, ext),
      size: blob.size,
      blob,
      durationSec: durationSec || 0,
      where: '',
      folderLabel: '',
      status: 'saving',
      error: '',
      savedAt: new Date(),
      logRef: currentExportLog,
    };
    if (saveState.dirHandle && folderApiSupported()) {
      try {
        await writeEntryToFolder(entry);
      } catch (e) {
        entry.status = 'error';
        entry.error = e && e.message ? e.message : String(e);
        entry.folderLabel = saveState.dirHandle.name;
        renderSaveFolder();
      }
    } else {
      entry.filename = uniqueNameForDownload(entry.filename);
      downloadBlob(blob, entry.filename);
      entry.where = 'downloads';
      entry.folderLabel = 'Загрузки браузера';
      entry.status = 'saved';
      entry.savedAt = new Date();
    }
    addHistoryEntry(entry);
    if (saveState.batch) saveState.batch.push(entry);
    else showSaveResult([entry]);
    return entry;
  }

  /* ---------- экспорт ---------- */
  // Профили кодирования: standard — выбранный битрейт (потолок 16 Мбит/с
  // при 30 fps и 25 при 60), high — CRF 18 на сервере; браузерные движки
  // CRF не умеют, там high означает битрейт у потолка для этого fps.
  function exportFps() { return +$('expFps').value === 60 ? 60 : 30; }
  function exportProfile() {
    const v = $('expProfile') ? $('expProfile').value : 'standard';
    return ['standard', 'high', 'max'].includes(v) ? v : 'standard';
  }
  function exportBitrateCap() { return exportFps() === 60 ? 25000000 : 16000000; }
  function exportBitrate() {
    if (exportProfile() !== 'standard') return exportBitrateCap();
    const v = +$('expBitrate').value || 8000000;
    return Math.max(1000000, Math.min(exportBitrateCap(), v));
  }
  // Проверка готового файла браузерных движков: MediaRecorder/WebCodecs
  // иногда пишут битую длительность в метаданных (галерея показывает
  // 3 секунды вместо минуты). Такой файл не сохраняем молча.
  function probeBlobDuration(blob) {
    return new Promise(res => {
      const url = URL.createObjectURL(blob);
      const v = document.createElement('video');
      const done = d => { URL.revokeObjectURL(url); res(d); };
      const to = setTimeout(() => done(null), 4000);
      v.preload = 'metadata';
      v.onloadedmetadata = () => { clearTimeout(to); done(isFinite(v.duration) ? v.duration : null); };
      v.onerror = () => { clearTimeout(to); done(null); };
      v.src = url;
    });
  }
  async function checkExportDuration(blob, expectDur) {
    const d = await probeBlobDuration(blob);
    if (d === null || !(expectDur > 0)) return null; // длительность не читается — не блокируем
    if (Math.abs(d - expectDur) > Math.max(1, expectDur * 0.05)) return d;
    return null;
  }
  function pickMime() {
    const want = $('expFormat').value;
    // ВАЖНО: голый 'video/mp4' в Chromium на Linux пишется VP9 — программный
    // энкодер 1080×1920 не тянет, кадры выпадают и файл дёргается (замер:
    // 32 кадра на 6 сек вместо 180). Явно просим H.264 avc1, он в разы легче.
    const mp4 = [
      'video/mp4;codecs="avc1.640033"',
      'video/mp4;codecs="avc1.640028"',
      'video/mp4;codecs=avc1',
      'video/mp4;codecs="avc1.42E01E"',
    ];
    const webm = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    const supported = list => list.find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
    if (want === 'mp4') return supported(mp4) || supported(webm) || supported(['video/mp4']) || null;
    if (want === 'webm') return supported(webm) || supported(mp4) || null;
    return supported(mp4) || supported(webm) || supported(['video/mp4']) || null;
  }
  function updateFormatHint() {
    const mime = pickMime();
    const avcOk = window.MediaRecorder && MediaRecorder.isTypeSupported('video/mp4;codecs=avc1');
    $('formatHint').textContent = !window.MediaRecorder
      ? '⚠ Этот браузер не умеет MediaRecorder. Открой в Chrome или Edge.'
      : avcOk
        ? '✓ Обычный движок пишет MP4 (H.264), это самый лёгкий кодек для записи.'
        : 'ℹ H.264 для записи недоступен, обычный движок пишет WebM. YouTube Shorts WebM принимает.';
    return mime;
  }
  let exportCancel = false;

  // MediaRecorder не принимает язык. Меняем только два байта mdhd
  // каждой дорожки MP4. Данные кадров остаются в исходном Blob.
  async function tagRecording(blob, language) {
    if (!/^[a-z]{3}$/.test(language)) return blob;
    const code = [...language].reduce((n,c) => n*32+c.charCodeAt(0)-96,0);
    const parts = [];
    let last = 0;
    async function visit(start, end, depth) {
      for (let pos=start; pos+8<=end;) {
        const data = new DataView(await blob.slice(pos, Math.min(pos+48,end)).arrayBuffer());
        const type = String.fromCharCode(...new Uint8Array(data.buffer,4,4));
        let size = data.getUint32(0) || end-pos;
        const header = size===1 ? 16 : 8;
        if (header===16) size=Number(data.getBigUint64(8));
        if (size<header || size>end-pos) throw Error('Некорректный блок MP4');
        if (type===['moov','trak','mdia','mdhd'][depth]) {
          if (depth<3) await visit(pos+header,pos+size,depth+1);
          else {
            const version=data.getUint8(header);
            const offset=header+(version===1 ? 32 : 20);
            if (version>1 || offset+2>size) throw Error('Неизвестный формат mdhd');
            parts.push(blob.slice(last,pos+offset),new Uint8Array([code>>8,code&255]));
            last=pos+offset+2;
          }
        }
        if (!depth && type==='moov') break;
        pos+=size;
      }
    }
    await visit(0,blob.size,0);
    if (!last) throw Error('Нет дорожек MP4');
    return new Blob([...parts,blob.slice(last)],{type:blob.type});
  }

  async function exportOneRealtime(index) {
    const language = state.videoLanguage;
    const q = state.queue[index];
    if (!q) return false;
    clearQueueError(q);
    if (index !== state.current) {
      loadVideo(index);
      await new Promise(res => {
        const check = () => (video.readyState >= 2 && duration()) ? res() : setTimeout(check, 120);
        check();
      });
    }
    const mime = pickMime();
    if (!mime) {
      setQueueError(q, 'браузер не поддерживает запись видео (MediaRecorder недоступен)', 'Открой сайт в Chrome или Edge на localhost.');
      showExportError(q);
      return false;
    }
    const fps = exportFps();
    setExportMetrics({ actualEngine: 'realtime (MediaRecorder)', fps,
      bitrate: exportBitrate(), profile: exportProfile(), mime });
    exportLogEvent(`realtime: mime ${mime}, fps ${fps}`);
    state.exporting = true; updateExportButtons();
    const savedFx = resetEffectForExport();
    // Realtime выбран пользователем вручную — но и тут качество сами не
    // режем: разрешение только то, что выбрано (auto = полное 1080×1920),
    // битрейт не снижается. Не тянет комп — честно покажем выпавшие кадры,
    // а не молча ухудшим файл.
    const resMode = $('expRes') ? $('expRes').value : 'auto';
    const scale = resMode === '720' ? 2 / 3 : 1;
    exportPerfOverride = null;
    const expW = Math.round(W * scale), expH = Math.round(H * scale);
    // отдельный невидимый канвас захвата: видимое предпросмотр не композитится
    // в полном размере каждый кадр и не конкурирует с записью
    const expCanvas = document.createElement('canvas');
    expCanvas.width = expW; expCanvas.height = expH;
    const prevCtx = ctx;
    ctx = expCanvas.getContext('2d', { alpha: false });
    rtExportScale = scale;
    applyExportPerf();
    let stream, track = null;
    try {
      stream = expCanvas.captureStream(0); // кадры отдаём вручную по расписанию
      track = stream.getVideoTracks()[0];
      if (!track || !track.requestFrame) throw new Error('нет requestFrame');
    } catch (e) {
      stream = expCanvas.captureStream(fps);
      track = stream.getVideoTracks()[0] || null;
    }
    // звук: микс исходника и синтеза залипалки одной дорожкой
    if ($('expAudio').checked || state.soundOn) {
      ensureAudio();
      applySoundSettings();
      if (exportDest && videoSrcNode) {
        exportDest.stream.getAudioTracks().forEach(tr => stream.addTrack(tr));
      } else if ($('expAudio').checked) {
        try {
          const vs = video.captureStream ? video.captureStream() : video.mozCaptureStream();
          vs.getAudioTracks().forEach(tr => stream.addTrack(tr));
        } catch (e) { /* без звука */ }
      }
    }
    let rec;
    try {
      rec = new MediaRecorder(stream, {
        mimeType: mime,
        videoBitsPerSecond: exportBitrate(),
        audioBitsPerSecond: 192000,
      });
    } catch (e) {
      state.exporting = false;
      ctx = prevCtx; rtExportScale = 1; exportPerfOverride = null; restoreEffectAfterExport(savedFx); applyPreviewSize(); updateExportButtons();
      setQueueError(q, 'MediaRecorder не стартовал: ' + errText(e), 'mimeType: ' + mime);
      showExportError(q);
      return false;
    }
    const chunks = [];
    let recError = null;
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.onerror = e => { recError = (e && e.error) || new Error('ошибка MediaRecorder'); };
    const done = new Promise(res => { rec.onstop = res; });

    state.exporting = true; exportCancel = false;
    updateExportButtons();
    $('exportBar').hidden = false;
    q.status = 'экспорт…'; renderQueue();

    video.muted = false;
    const seekOk = await seekTo(video, state.trimStart, { strict: false, fps });
    if (!seekOk) toast('⚠ Перемотка к началу не подтвердилась, запись может начаться не с того кадра', 7000);
    // play() может отклониться без жеста пользователя (в авто-режиме жест
    // клика успевает протухнуть за время замера быстрого движка).
    let playErr = null;
    await video.play().catch(e => { playErr = e; });
    if (video.paused) {
      video.muted = true;
      await video.play().catch(e => { playErr = e; });
      if (!video.paused) toast('⚠ Браузер не дал играть со звуком, экспортирую без звука исходника', 7000);
    }
    if (video.paused) {
      state.exporting = false;
      ctx = prevCtx; rtExportScale = 1; exportPerfOverride = null; restoreEffectAfterExport(savedFx); applyPreviewSize();
      $('exportBar').hidden = true;
      updateExportButtons();
      setQueueError(q, 'видео не запустилось для экспорта' + (playErr ? ': ' + errText(playErr) : ''),
        'Нажми «Играть», потом экспорт ещё раз.');
      showExportError(q);
      return false;
    }
    syncPlayUI();
    // подготовка выше могла шагнуть эффект — перед записью сбрасываем ещё раз,
    // чтобы первый кадр файла был началом залипалки, счётчик с нуля
    window.FX.reset(); fxTime = 0;
    mutateTimer = 0; mutateSpeedFactor = 1; mutateSpeedTarget = 1; colorMix = 1;
    // пейсинг: loop рисует строго по расписанию и отдаёт кадры в захват
    Object.assign(rtExport, {
      active: true, fps, nextAt: 0, lastDrawTs: 0,
      drawn: 0, dropped: 0, emaFps: 0, track, canvas: expCanvas, lastCopy: 0,
    });
    drawFrame(true); // первый кадр сразу правильный, не пустой/предпросмотрный
    try { rec.start(250); } catch (e) { recError = e; }
    if (track && track.requestFrame) { try { track.requestFrame(); } catch (e) {} }

    const total = trimEndEff() - state.trimStart;
    await new Promise(res => {
      const iv = setInterval(() => {
        const p = progress();
        $('exportFill').style.width = Math.round(p * 100) + '%';
        const rf = rtExport.emaFps ? Math.round(rtExport.emaFps) : fps;
        $('exportText').textContent =
          `Экспорт «${q.name}» ${expW}×${expH}: ${Math.round(p * 100)}% · осталось ~${Math.max(0, Math.ceil(total * (1 - p)))} сек` +
          ` · рендер ${rf} fps` + (rtExport.dropped ? ` · выпало кадров: ${rtExport.dropped}` : '');
        if (exportCancel || recError || video.currentTime >= trimEndEff() - 0.04 || video.ended) {
          clearInterval(iv); res();
        }
      }, 200);
    });
    rtExport.active = false; rtExport.track = null; rtExport.canvas = null;
    pauseVideo();
    try { if (rec.state !== 'inactive') rec.stop(); } catch (e) {}
    await done;
    state.exporting = false;
    ctx = prevCtx; rtExportScale = 1; exportPerfOverride = null; restoreEffectAfterExport(savedFx); applyPreviewSize();
    $('exportBar').hidden = true;
    updateExportButtons();
    if (exportCancel) { q.status = 'отменено'; renderQueue(); toast('Экспорт отменён'); return false; }
    if (recError) {
      setQueueError(q, 'ошибка записи: ' + errText(recError), 'mimeType: ' + mime);
      showExportError(q);
      return false;
    }
    let blob = new Blob(chunks, { type: mime.split(';')[0] });
    if (!blob.size) {
      setQueueError(q, 'запись дала пустой файл', 'mimeType: ' + mime + ', кадров нарисовано: ' + rtExport.drawn);
      showExportError(q);
      return false;
    }
    const ext = mime.includes('mp4') ? 'mp4' : 'webm';
    if (language && ext === 'mp4') {
      try { blob = await tagRecording(blob, language); }
      catch (err) { toast('MP4 сохранится без метки языка. ' + errText(err)); }
    } else if (language) toast('WebM не поддерживает выбор языка в этом редакторе');
    const badDur = await checkExportDuration(blob, total);
    if (badDur !== null) {
      setQueueError(q, `браузер записал файл с битой длительностью: ${badDur.toFixed(1)} сек вместо ${total.toFixed(1)}`,
        'mimeType: ' + mime + '. Экспортируй движком ffmpeg (python3 server.py), там длительность проверяется на сервере.');
      showExportError(q);
      return false;
    }
    setExportMetrics({ width: expW, height: expH, durationSec: total,
      expectedFrames: Math.round(total * fps), actualFrames: rtExport.drawn,
      droppedFrames: rtExport.dropped, renderFps: rtExport.emaFps ? +rtExport.emaFps.toFixed(1) : null,
      size: blob.size, encoder: mime });
    const entry = await saveExportBlob(blob, q.name, ext, total);
    const expectFrames = Math.round(total * fps);
    const dropPct = expectFrames ? Math.round(rtExport.dropped / expectFrames * 100) : 0;
    q.status = entry.status === 'error' ? '⚠ не сохранено'
      : `готово ✓ ${ext.toUpperCase()} ${expH}p` + (dropPct >= 5 ? ` · ⚠ выпало ${dropPct}% кадров` : '');
    renderQueue();
    if (entry.status !== 'error' && dropPct >= 5) {
      toast(`⚠ Рендер не держал ${fps} fps: выпало ${rtExport.dropped} кадров (${dropPct}%), файл может дёргаться. ` +
        'Попробуй быстрый движок, там кадров не теряется, или закрой тяжёлые вкладки.', 10000);
    }
    return entry;
  }
  async function exportAll() {
    await ensureSaveReady();
    saveState.batch = [];
    let done = 0;
    try {
      for (let i = 0; i < state.queue.length; i++) {
        const ok = await exportOne(i, true);
        if (!ok) break;
        done++;
      }
    } finally {
      const entries = saveState.batch;
      saveState.batch = null;
      if (entries.length) showSaveResult(entries, { batch: true });
      else if (!done) toast('Пакетный экспорт не дал файлов');
    }
  }

  /* ---------- быстрый экспорт: WebCodecs офлайн-рендер ----------
     Покадрово рисуем 1080×1920 с фиксированным шагом симуляции 1/fps,
     кодируем VideoEncoder (H.264), звук миксируем OfflineAudioContext
     (исходник по триммингу + синтез залипалки по собранным событиям),
     кодируем AAC и муксим в MP4. Демукс/мукс — vendored mediabunny
     (vendor/, MPL-2.0), грузится лениво только для быстрого экспорта.
     Кадры исходника: VideoDecoder через mediabunny, фолбэк — seek по
     отдельному <video>. Если WebCodecs недоступен — честная ошибка:
     realtime сам не включаем, его выбирает только пользователь. */
  function fastExportSupported() {
    return window.isSecureContext &&
      typeof VideoEncoder !== 'undefined' && typeof AudioEncoder !== 'undefined';
  }
  function loadScriptOnce(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => res();
      s.onerror = () => rej(new Error('не загрузился ' + src));
      document.head.appendChild(s);
    });
  }
  let mediabunnyPromise = null;
  function loadMediabunny() {
    if (window.Mediabunny) return Promise.resolve(window.Mediabunny);
    if (!mediabunnyPromise) {
      mediabunnyPromise = loadScriptOnce('vendor/mediabunny-1.35.1.min.js')
        .then(() => window.Mediabunny);
    }
    return mediabunnyPromise;
  }
  async function ensureAacEncoder(MB) {
    // нативный AAC есть не везде (в Linux Chrome его нет) — тогда WASM-энкодер
    if (await MB.canEncodeAudio('aac')) return true;
    if (!window.MediabunnyAacEncoder) {
      try { await loadScriptOnce('vendor/mediabunny-aac-encoder-1.35.1.min.js'); }
      catch (e) { return false; }
    }
    try { window.MediabunnyAacEncoder.registerAacEncoder(); } catch (e) { /* уже зарегистрирован */ }
    return MB.canEncodeAudio('aac');
  }
  let ffmpegHealth = null; // null = ещё не проверяли, false = сервера нет
  async function probeFfmpegServer() {
    if (!/^https?:$/.test(location.protocol)) { ffmpegHealth = false; return false; }
    try {
      const r = await fetch('/api/health', { cache: 'no-store' });
      const j = await r.json();
      ffmpegHealth = j && j.ok ? j : false;
    } catch (e) { ffmpegHealth = false; }
    const logsHint = $('logsHint');
    if (logsHint) {
      logsHint.textContent = ffmpegHealth && ffmpegHealth.logsDir
        ? `Сервер пишет логи в папку: ${ffmpegHealth.logsDir}. Отдельный файл на каждый экспорт, общий журнал export.log, рендер-лог сессии и общий render.log. Ротация: журналы по 1 МБ, отдельных экспортов хранится 50, рендер-сессий 20.`
        : 'Локальный сервер не найден: лог экспорта и рендера живёт в интерфейсе, его можно посмотреть и скопировать кнопками ниже. Для файлов в папке logs/ запусти: python3 server.py';
    }
    updateEngineHint();
    return !!ffmpegHealth;
  }
  function updateEngineHint() {
    const ff = ffmpegHealth;
    $('engineHint').textContent = ff
      ? 'FFmpeg · '+(ff.encoder==='h264_vaapi'?'аппаратное кодирование VAAPI':'libx264')+
        ' · 1080×1920. Простые сцены собираются на сервере. Для сложных слоёв используется полная отрисовка.'
      : 'Запусти python3 server.py и открой http://localhost:8000. Для экспорта нужен FFmpeg.';
    $('expFormat').disabled = true;
  }

  // Есть ли аппаратный H.264-энкодер на 1080×1920. prefer-hardware без
  // железа Chrome честно отклоняет в isConfigSupported (проверено), а вот
  // слепо передавать его в энкодер нельзя — кодек закроется с ошибкой.
  let encoderProbeCache = null;
  async function pickHardwareAcceleration(MB, bitrate) {
    if (encoderProbeCache) return encoderProbeCache;
    let hw = 'no-preference';
    try {
      const okHw = await MB.canEncodeVideo('avc', {
        width: W, height: H, bitrate,
        hardwareAcceleration: 'prefer-hardware', latencyMode: 'realtime',
      });
      if (okHw) hw = 'prefer-hardware';
    } catch (e) { /* старый mediabunny/браузер — остаёмся на no-preference */ }
    encoderProbeCache = hw;
    return hw;
  }
  // в авто-режиме один раз узнали, что быстрый движок медленный, —
  // в пакетном экспорте не замеряем заново на каждом файле
  let lastFastProbe = null;
  let lastFastError = '';

  // Seek с проверкой готовности: раньше по таймауту 1.5 сек продолжали
  // вслепую и в файл попадал старый кадр. Теперь ждём seeked + readyState
  // + фактическое время, повторяем до 3 раз; strict=true бросает ошибку
  // вместо тихого дубля.
  async function seekTo(el, t, opts) {
    const o = opts || {};
    const fps = o.fps || 30;
    const tolerance = Math.max(0.045, 0.75 / fps);
    const ready = () => el.readyState >= 2 && !el.seeking &&
      Math.abs(el.currentTime - t) <= tolerance;
    if (ready()) return true;
    for (let attempt = 0; attempt < 3; attempt++) {
      const ok = await new Promise(res => {
        let done = false;
        const fin = v => {
          if (done) return;
          done = true;
          el.removeEventListener('seeked', onSeeked);
          el.removeEventListener('canplay', onSeeked);
          res(v);
        };
        const onSeeked = () => { if (ready()) fin(true); };
        el.addEventListener('seeked', onSeeked);
        el.addEventListener('canplay', onSeeked);
        try { el.currentTime = t; } catch (e) { fin(false); return; }
        const started = performance.now();
        const poll = () => {
          if (done) return;
          if (ready()) { fin(true); return; }
          if (performance.now() - started > 1500 + attempt * 1000) { fin(false); return; }
          setTimeout(poll, 30);
        };
        poll();
      });
      if (ok) return true;
    }
    if (o.strict) {
      throw new Error(`перемотка видео к ${t.toFixed(2)} сек не подтвердилась ` +
        `(фактически ${el.currentTime.toFixed(2)} сек, readyState ${el.readyState})`);
    }
    return false;
  }

  // Источник кадров через VideoDecoder (mediabunny). Контролируем
  // таймстамп каждого сэмпла: неожиданный дубль (тот же сэмпл, хотя
  // ожидаемое время уже за его концом) или пропуск — повторное
  // декодирование с этого места, а не тихий старый кадр в файле.
  // Легитимный дубль при исходнике 24 fps и экспорте 30 fps дублем
  // не считается: сэмпл ещё покрывает ожидаемое время.
  // Граница конца: длительность контейнера/аудио часто длиннее
  // видеодорожки, и последние запрошенные кадры лежат за её концом.
  // mediabunny там не отдаёт null, а бесконечно повторяет последний
  // сэмпл — раньше это считалось дублем, 3 retry давали тот же сэмпл,
  // и экспорт падал у самого конца («декодер не дал кадр на 54.43»).
  // Поэтому конец именно видеодорожки берём из computeDuration():
  // ожидаемое время за ним — легитимный EOF, последний кадр
  // повторяется до конца тримминга и считается в stats.eofRepeats,
  // а не в дублях. Дубль/пропуск в середине (expected заметно раньше
  // конца дорожки) по-прежнему retry и честная ошибка.
  async function openMbFrameSource(MB, file, timestamps, fps) {
    const input = new MB.Input({ source: new MB.BlobSource(file), formats: MB.ALL_FORMATS });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error('нет видеодорожки');
      if (!(await track.canDecode())) throw new Error('кодек исходника не декодируется браузером');
      let trackEnd = null;
      try {
        const d = await track.computeDuration();
        if (isFinite(d) && d > 0) trackEnd = d;
      } catch (e) { /* без конца дорожки EOF определим по последнему кадру */ }
      const sink = new MB.VideoSampleSink(track);
      let iter = sink.samplesAtTimestamps(timestamps);
      let prev = null, cur = null;
      let lastSampleTs = null;
      const stats = { duplicates: 0, retries: 0, missing: 0, eofRepeats: 0, maxTimestampError: 0 };
      const frameDur = 1 / (fps || 30);
      function sampleCovers(sample, expected) {
        if (!sample) return false;
        const ts = sample.timestamp;
        const dur = sample.duration || frameDur;
        return ts <= expected + frameDur * 0.51 && ts + dur > expected - frameDur * 0.01;
      }
      return {
        kind: 'mediabunny', input, prefetch: true, stats,
        async next(i) {
          const expected = timestamps[i];
          let sample = null;
          for (let attempt = 0; attempt < 3; attempt++) {
            const result = await iter.next();
            sample = result ? result.value : null;
            const staleDuplicate = sample && lastSampleTs !== null &&
              Math.abs(sample.timestamp - lastSampleTs) < 1e-6 &&
              expected >= sample.timestamp + (sample.duration || frameDur) - 1e-6;
            if (sample && sampleCovers(sample, expected) && !staleDuplicate) break;
            // EOF: ожидаемое время на конце видеодорожки или за ним
            // (аудио/контейнер длиннее видео). Если декодер отдал
            // сэмпл новее предыдущего — это и есть последний кадр,
            // берём его; если тот же самый или null — повторяем
            // текущий последний кадр, это не дубль и не пропуск.
            const atEof = trackEnd !== null
              ? expected >= trackEnd - frameDur * 0.01
              : i === timestamps.length - 1;
            if (atEof && sample &&
                (lastSampleTs === null || sample.timestamp > lastSampleTs + 1e-6)) break;
            if (atEof && cur) {
              stats.eofRepeats++;
              if (sample) sample.close();
              sample = null;
              break;
            }
            stats.retries++;
            if (staleDuplicate) stats.duplicates++;
            if (!sample) stats.missing++;
            if (sample) sample.close();
            sample = null;
            if (attempt === 2) {
              throw new Error(
                `декодер не дал кадр на ${expected.toFixed(2)} сек после 3 попыток ` +
                `(дублей: ${stats.duplicates}, пропусков: ${stats.missing})`);
            }
            if (iter.return) { try { await iter.return(); } catch (e) {} }
            iter = sink.samplesAtTimestamps(timestamps.slice(i));
          }
          if (sample) {
            if (prev) prev.close();
            prev = cur;
            cur = sample;
            lastSampleTs = sample.timestamp;
            stats.maxTimestampError = Math.max(
              stats.maxTimestampError, Math.abs(sample.timestamp - expected));
          }
          const use = cur;
          if (!use) throw new Error('декодер не дал ни одного кадра исходника');
          return {
            w: use.displayWidth, h: use.displayHeight,
            timestamp: use.timestamp, expectedTimestamp: expected,
            drawTo(c, dx, dy, dw, dh) { use.draw(c, dx, dy, dw, dh); },
          };
        },
        close() {
          if (prev) prev.close();
          if (cur) cur.close();
          prev = null; cur = null;
          if (iter.return) iter.return().catch(() => {});
          try { input.dispose(); } catch (e) {}
        },
      };
    } catch (e) {
      try { input.dispose(); } catch (err) {}
      throw e;
    }
  }
  // Фолбэк-источник: seek по отдельному <video>, каждый кадр с проверкой
  async function openSeekFrameSource(q, trimStart, fps) {
    const el = document.createElement('video');
    el.muted = true; el.playsInline = true; el.preload = 'auto';
    el.src = q.url;
    await new Promise((res, rej) => {
      const to = setTimeout(() => rej(new Error('видео не открылось для seek-экспорта')), 10000);
      el.onloadedmetadata = () => { clearTimeout(to); res(); };
      el.onerror = () => { clearTimeout(to); rej(new Error('видео не открылось для seek-экспорта')); };
    });
    const stats = { duplicates: 0, retries: 0, missing: 0, eofRepeats: 0, maxTimestampError: 0 };
    let lastTime = null;
    return {
      kind: 'seek', input: null, stats,
      async next(i) {
        const expected = trimStart + i / fps;
        // за концом исходника seek клампится браузером к duration и
        // strict-проверка падала: целимся чуть раньше конца, кадр там
        // последний, повтор честно считаем eofRepeats, а не дублем
        const mediaDur = isFinite(el.duration) ? el.duration : 0;
        const atEof = mediaDur > 0 && expected >= mediaDur - 1e-6;
        const target = mediaDur > 0
          ? Math.min(expected, Math.max(0, mediaDur - 0.001)) : expected;
        await seekTo(el, target, { strict: true, fps });
        if (atEof) stats.eofRepeats++;
        else if (lastTime !== null && Math.abs(el.currentTime - lastTime) < 1e-6 && i > 0) {
          stats.duplicates++;
        }
        lastTime = el.currentTime;
        stats.maxTimestampError = Math.max(
          stats.maxTimestampError, Math.abs(el.currentTime - expected));
        return {
          w: el.videoWidth, h: el.videoHeight,
          timestamp: el.currentTime, expectedTimestamp: expected,
          drawTo(c, dx, dy, dw, dh) { c.drawImage(el, dx, dy, dw, dh); },
        };
      },
      close() { el.removeAttribute('src'); el.load(); },
    };
  }

  // GIF/WebP-баннеры: преддекодируем кадры через ImageDecoder,
  // чтобы анимация шла по времени ролика, а не по реальному времени
  async function prepareBannerFrames() {
    const map = new Map();
    if (typeof ImageDecoder === 'undefined') return map;
    for (const b of state.banners) {
      if (b.kind !== 'image' || !b.file) continue;
      const type = b.file.type;
      if (type !== 'image/gif' && type !== 'image/webp') continue;
      try {
        if (!(await ImageDecoder.isTypeSupported(type))) continue;
        const dec = new ImageDecoder({ data: await b.file.arrayBuffer(), type });
        await dec.tracks.ready;
        const track = dec.tracks.selectedTrack;
        const count = Math.min((track && track.frameCount) || 1, 300);
        if (count <= 1) { dec.close(); continue; }
        const frames = [];
        let total = 0;
        for (let i = 0; i < count; i++) {
          const { image } = await dec.decode({ frameIndex: i });
          // bitmap не крупнее отображаемого размера баннера: полноразмерные
          // кадры GIF съедали сотни мегабайт
          const bmp = await createImageBitmap(image, { resizeWidth: Math.min(720, Math.round(b.w)) });
          if (i % 20 === 19) await new Promise(r => setTimeout(r, 0));
          const dur = Math.max(0.02, (image.duration || 100000) / 1e6);
          image.close();
          frames.push({ bmp, dur });
          total += dur;
        }
        dec.close();
        if (frames.length && total > 0) map.set(b.id, { frames, total });
      } catch (e) { /* не вышло — баннер нарисуется обычным drawImage */ }
    }
    return map;
  }
  function bannerDrawableAt(prep, b, tNow) {
    const p = prep.get(b.id);
    if (!p) return null;
    let t = tNow % p.total;
    for (const f of p.frames) {
      if (t < f.dur) return f.bmp;
      t -= f.dur;
    }
    return p.frames[p.frames.length - 1].bmp;
  }

  async function mbAudioToBuffer(MB, input, trimStart, trimEnd) {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) return null;
    const sink = new MB.AudioSampleSink(track);
    const chunks = [];
    let sr = 48000, ch = 2, end = 0, n = 0;
    for await (const s of sink.samples()) {
      // вне окна тримминга не копим: часовой исходник ради 10 секунд ролика
      // раньше целиком оседал в памяти
      if (trimEnd !== undefined && (s.timestamp + s.duration <= trimStart || s.timestamp >= trimEnd)) {
        s.close(); continue;
      }
      if (++n % 200 === 0) await new Promise(r => setTimeout(r, 0));
      sr = s.sampleRate;
      ch = Math.max(1, Math.min(2, s.numberOfChannels));
      const planes = [];
      for (let c = 0; c < ch; c++) {
        const arr = new Float32Array(s.numberOfFrames);
        s.copyTo(arr, { planeIndex: Math.min(c, s.numberOfChannels - 1), format: 'f32-planar' });
        planes.push(arr);
      }
      chunks.push({ t: s.timestamp - (trimStart || 0), planes });
      end = Math.max(end, s.timestamp - (trimStart || 0) + s.duration);
      s.close();
    }
    if (!chunks.length || end <= 0) return null;
    const buf = new AudioBuffer({
      length: Math.ceil(end * sr), numberOfChannels: ch, sampleRate: sr,
    });
    for (const c of chunks) {
      const off = Math.max(0, Math.round(c.t * sr));
      for (let i = 0; i < ch; i++) {
        if (off < buf.length) buf.copyToChannel(c.planes[i].subarray(0, buf.length - off), i, off);
      }
    }
    return buf;
  }
  async function decodeSourceAudio(MB, q, mbInput, trimStart, totalDur) {
    // большой файл: mediabunny с окном тримминга, без arrayBuffer целиком
    if (mbInput && q.file.size > 64 * 1048576) {
      try {
        const buf = await mbAudioToBuffer(MB, mbInput, trimStart, trimStart + totalDur);
        if (buf) return { buf, offset: 0 };
      } catch (e) { /* падаем в обычный путь */ }
    }
    try {
      const data = await q.file.arrayBuffer();
      const tmp = new OfflineAudioContext(1, 1, 48000);
      return { buf: await tmp.decodeAudioData(data), offset: trimStart };
    } catch (e) { /* формат не по зубам decodeAudioData — пробуем mediabunny */ }
    if (mbInput) {
      try {
        const buf = await mbAudioToBuffer(MB, mbInput, trimStart, trimStart + totalDur);
        if (buf) return { buf, offset: 0 };
      } catch (e) { return null; }
    }
    return null;
  }

  // офлайн-микс звука: исходник по триммингу + синтез залипалки по событиям
  async function renderExportAudio(MB, q, mbInput, trimStart, totalDur, fxEvents, opts) {
    const wantSource = !(opts && opts.fxOnly) && $('expAudio').checked;
    const wantFx = state.soundOn && state.effectOn && fxEvents.length > 0;
    if (!wantSource && !wantFx) return null;
    const sr = 48000;
    const off = new OfflineAudioContext(2, Math.max(1, Math.ceil(totalDur * sr)), sr);
    const comp = off.createDynamicsCompressor();
    comp.threshold.value = -22; comp.ratio.value = 8;
    comp.connect(off.destination);
    let hasAny = false;
    if (wantSource) {
      const decoded = await decodeSourceAudio(MB, q, mbInput, trimStart, totalDur);
      if (decoded) {
        const src = off.createBufferSource();
        src.buffer = decoded.buf;
        const g = off.createGain();
        g.gain.value = 0.92;
        src.connect(g); g.connect(comp);
        src.start(0, decoded.offset, totalDur);
        hasAny = true;
      }
    }
    if (wantFx) {
      const master = off.createGain();
      master.gain.value = state.soundVol / 100 * 0.5;
      master.connect(comp);
      // шум для хруста, как в живом звуке
      const noise = off.createBuffer(1, sr * 0.25, sr);
      const nd = noise.getChannelData(0);
      let seed = 22222;
      for (let i = 0; i < nd.length; i++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        nd[i] = (seed / 0x40000000 - 1) * (1 - i / nd.length);
      }
      const set = state.soundSet;
      const voiceEnds = [];
      const toneAt = (freq, dur, vol, type, at) => {
        // лимит голосов, как в живом звуке
        for (let i = voiceEnds.length - 1; i >= 0; i--) {
          if (voiceEnds[i] <= at) voiceEnds.splice(i, 1);
        }
        if (voiceEnds.length >= 9) return;
        voiceEnds.push(at + dur);
        const osc = off.createOscillator();
        const g = off.createGain();
        osc.type = type || (set === 'glass' ? 'triangle' : set === 'wood' ? 'square' : 'sine');
        osc.frequency.value = freq;
        let peak = vol;
        if (set === 'wood') peak *= 0.55;
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(peak, at + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0008, at + dur);
        let node = osc;
        if (set === 'wood') {
          const f = off.createBiquadFilter();
          f.type = 'lowpass'; f.frequency.value = 1400;
          osc.connect(f); node = f;
        }
        node.connect(g); g.connect(master);
        if (set === 'glass') {
          const o2 = off.createOscillator();
          const g2 = off.createGain();
          o2.type = 'sine'; o2.frequency.value = freq * 2.76;
          g2.gain.setValueAtTime(peak * 0.35, at);
          g2.gain.exponentialRampToValueAtTime(0.0008, at + dur * 0.6);
          o2.connect(g2); g2.connect(master);
          o2.start(at); o2.stop(at + dur);
        }
        osc.start(at); osc.stop(at + dur + 0.03);
      };
      const noiseAt = (dur, vol, freq, at) => {
        const src = off.createBufferSource();
        src.buffer = noise;
        const f = off.createBiquadFilter();
        f.type = 'bandpass'; f.frequency.value = freq || 900; f.Q.value = 0.9;
        const g = off.createGain();
        g.gain.setValueAtTime(vol, at);
        g.gain.exponentialRampToValueAtTime(0.0008, at + dur);
        src.connect(f); f.connect(g); g.connect(master);
        src.start(at); src.stop(at + dur + 0.02);
      };
      const lastAt = {};
      for (const ev of fxEvents) {
        const minGap = (FX_SOUND_MIN_GAP[ev.type] ?? 60) / 1000;
        if (lastAt[ev.type] !== undefined && ev.t - lastAt[ev.type] < minGap) continue;
        lastAt[ev.type] = ev.t;
        fxSoundRecipe(ev.type, ev.pitch,
          (f, d, v, t, dl) => toneAt(f, d, v, t, ev.t + (dl || 0)),
          (d, v, f, dl) => noiseAt(d, v, f, ev.t + (dl || 0)));
      }
      hasAny = true;
    }
    if (!hasAny) return null;
    return off.startRendering();
  }

  // Возвращает entry/false, null = быстрый движок недоступен, 'error' =
  // упал. Медленный офлайн-рендер НЕ бросаем ради realtime: потеря
  // кадров хуже ожидания, скорость честно показываем с ETA.
  async function exportOneFast(index, opts) {
    const auto = !!(opts && opts.auto);
    const q = state.queue[index];
    if (!q) return false;
    if (!fastExportSupported()) return null;
    // Предпросмотр останавливаем сразу, до загрузки библиотек и декодеров:
    // loop() при fastExporting не рисует вообще, видео и баннеры на паузе.
    // Раньше подготовка шла параллельно с предпросмотром, а видимый канвас
    // раздувался до 1080×1920 и композитился поверх экспорта.
    state.exporting = true;
    state.fastExporting = true;
    exportCancel = false;
    pauseVideo();
    state.banners.forEach(b => { if (b.kind === 'video') b.el.pause(); });
    updateExportButtons();
    $('exportBar').hidden = false;
    $('exportFill').style.width = '0%';
    $('exportText').textContent = '⚡ Подготовка экспорта… предпросмотр остановлен';
    const bail = value => {
      state.exporting = false;
      state.fastExporting = false;
      applyPreviewSize();
      $('exportBar').hidden = true;
      updateExportButtons();
      return value;
    };
    let MB;
    try { MB = await loadMediabunny(); } catch (e) { lastFastError = 'не загрузилась библиотека mediabunny: ' + errText(e); return bail(null); }
    if (!MB) { lastFastError = 'библиотека mediabunny недоступна'; return bail(null); }
    const fps = +$('expFps').value || 30;
    const bitrate = exportBitrate();
    setExportMetrics({ actualEngine: 'fast (WebCodecs)', fps, bitrate,
      profile: exportProfile(), width: W, height: H });
    const hardwareAcceleration = await pickHardwareAcceleration(MB, bitrate);
    setExportMetrics({ encoder: 'H.264 WebCodecs ' + hardwareAcceleration });
    const canAvc = await MB.canEncodeVideo('avc', {
      width: W, height: H, bitrate, hardwareAcceleration, latencyMode: 'realtime',
    });
    if (!canAvc) { lastFastError = 'браузер не умеет кодировать H.264 1080×1920 через WebCodecs'; return bail(null); }
    const wantAudio = $('expAudio').checked || (state.soundOn && state.effectOn);
    let canAac = false;
    if (wantAudio) canAac = await ensureAacEncoder(MB);

    if (index !== state.current) {
      loadVideo(index);
      await new Promise(res => {
        const check = () => (video.readyState >= 2 && duration()) ? res() : setTimeout(check, 120);
        check();
      });
    }
    const { trimStart, totalDur, totalFrames, timestamps } = exportFramePlan(fps);
    if (!(totalDur > 0.05)) { lastFastError = 'слишком короткий отрезок для экспорта'; return bail('error'); }
    setExportMetrics({ durationSec: totalDur, expectedFrames: totalFrames });
    q.status = 'быстрый экспорт…'; renderQueue();

    // снимок состояния, которое мутации/эффект изменят за экспорт
    const savedColors = [state.color1, state.color2, state.fxBg];
    const savedMut = { timer: mutateTimer, factor: mutateSpeedFactor, target: mutateSpeedTarget, mix: colorMix };
    let source = null, output = null, bannerPrep = null;
    // рендерим в OffscreenCanvas, видимый канвас НЕ трогаем: он остаётся
    // уменьшенным предпросмотром и не композитится в полном размере
    applyExportPerf();
    const exportCanvas = typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(W, H) : canvas;
    if (exportCanvas === canvas) applyFullSize();
    const prevCtx = ctx;
    if (exportCanvas !== canvas) ctx = exportCanvas.getContext('2d', { alpha: false });
    const fxEvents = [];
    let curFrameT = 0;
    try {
      try {
        source = await openMbFrameSource(MB, q.file, timestamps, fps);
      } catch (e) {
        source = await openSeekFrameSource(q, trimStart, fps);
        toast('Исходник декодирую через seek, будет медленнее');
      }
      bannerPrep = await prepareBannerFrames();
      state.banners.forEach(b => { if (b.kind === 'video') b.el.pause(); });

      output = new MB.Output({
        format: new MB.Mp4OutputFormat({ fastStart: 'in-memory' }),
        target: new MB.BufferTarget(),
      });
      const videoSource = new MB.CanvasSource(exportCanvas, {
        codec: 'avc', bitrate, keyFrameInterval: 2,
        hardwareAcceleration,
        latencyMode: 'realtime', // без lookahead: быстрее, качество на шортсах то же
      });
      const language = state.videoLanguage ? {languageCode: state.videoLanguage} : {};
      output.addVideoTrack(videoSource, { frameRate: fps, ...language });
      let audioSource = null;
      if (wantAudio && canAac) {
        audioSource = new MB.AudioBufferSource({ codec: 'aac', bitrate: 192000 });
        output.addAudioTrack(audioSource, language);
      }
      await output.start();

      // детерминированный старт эффекта и мутаций
      window.FX.reset();
      fxWorkerReset();
      fxTime = 0;
      mutateTimer = 0; mutateSpeedFactor = 1; mutateSpeedTarget = 1; colorMix = 1;
      const fxLastAt = {};
      fxSoundSink = (type, pitch) => {
        if (!state.soundOn || !state.effectOn) return;
        const minGap = (FX_SOUND_MIN_GAP[type] ?? 60) / 1000;
        if (fxLastAt[type] !== undefined && curFrameT - fxLastAt[type] < minGap) return;
        fxLastAt[type] = curFrameT;
        if (fxEvents.length < 60000) fxEvents.push({ type, pitch, t: curFrameT });
      };

      const t0 = performance.now();
      // пайплайн: декод следующего кадра и энкод предыдущих идут параллельно
      // с отрисовкой (CanvasSource захватывает кадр синхронно в add())
      const pendingAdds = [];
      const startNext = i => {
        const p = source.next(i);
        p.catch(() => {}); // ошибка всплывёт при await, без unhandled rejection
        return p;
      };
      let nextFrPromise = source.prefetch ? startNext(0) : null;
      let lastYield = performance.now(), lastProgress = 0;
      // Бенчмарк первых кадров: скорость меряем после прогрева энкодера
      // (метка на 6-м кадре), решение — как только набралось ~1.2 сек
      // замеров, а не на 47%. В авто-режиме медленный быстрый движок
      // бросаем и уходим в обычный (ровно реальное время).
      let probeMark = null, probeDecided = false;
      const yieldMain = () => (window.scheduler && scheduler.yield)
        ? scheduler.yield() : new Promise(r => setTimeout(r, 0));
      for (let i = 0; i < totalFrames; i++) {
        if (exportCancel) break;
        const frameT0 = performance.now();
        curFrameT = i / fps;
        const fr = source.prefetch ? await nextFrPromise : await source.next(i);
        if (source.prefetch && i + 1 < totalFrames) nextFrPromise = startNext(i + 1);
        // видео-баннеры: кадр по времени ролика
        const bannerDrawables = new Map();
        for (const b of state.banners) {
          if (b.kind === 'video' && b.el.duration) {
            await seekTo(b.el, curFrameT % b.el.duration, { strict: false, fps });
          } else {
            const d = bannerDrawableAt(bannerPrep, b, curFrameT);
            if (d) bannerDrawables.set(b.id, d);
          }
        }
        stepMutations(1 / fps);
        fxTime += (1 / fps) * state.speed * mutateSpeedFactor;
        const zonePx = state.effectOn ? Math.round(H * state.zoneH / 100) : 0;
        const fxFrame = await renderFxFrameForExport(
          zonePx, fxTime, totalFrames > 1 ? i / (totalFrames - 1) : 0);
        if (fxFrame && fxSoundSink) {
          fxFrame.sounds.forEach(snd => fxSoundSink(snd.type, snd.pitch));
        }
        drawFrame(true, {
          w: fr.w, h: fr.h, t: curFrameT, frameIndex: i,
          progress: totalFrames > 1 ? i / (totalFrames - 1) : 0,
          drawTo: fr.drawTo, bannerDrawables,
          fxFrame: fxFrame || null,
        });
        const addPromise = videoSource.add(curFrameT, 1 / fps);
        addPromise.catch(() => {});
        pendingAdds.push(addPromise);
        sampleExportFrame(performance.now() - frameT0);
        if (pendingAdds.length >= 2) await pendingAdds.shift();
        // не держим главный поток: каждые ~32 мс отдаём управление,
        // иначе окно помечается «не отвечает» на длинном экспорте
        if (performance.now() - lastYield > 32) {
          lastYield = performance.now();
          await yieldMain();
        }
        const done = i + 1;
        const elapsed = (performance.now() - t0) / 1000;
        if (!probeMark && done >= 6) probeMark = { done, elapsed };
        // честная скорость по кадрам после прогрева, а не средняя с нуля
        const speedX = probeMark && elapsed > probeMark.elapsed
          ? ((done - probeMark.done) / fps) / (elapsed - probeMark.elapsed) : 0;
        if (!probeDecided && probeMark && elapsed - probeMark.elapsed >= 1.2 && done >= 14) {
          probeDecided = true;
          const etaSec = speedX > 0 ? (totalFrames - done) / fps / speedX : Infinity;
          lastFastProbe = { speedX, etaSec, hardwareAcceleration };
          if (speedX < 0.95 && totalDur > 8) {
            toast(`⚠ Офлайн-рендер идёт ${speedX.toFixed(1)}×, медленнее реального времени` +
              (hardwareAcceleration !== 'prefer-hardware' ? ' (аппаратного энкодера нет)' : '') +
              `. Осталось ~${Math.ceil(etaSec)} сек. Качество и кадры не режу: ` +
              'медленный офлайн лучше дёрганого realtime.', 9000);
          }
        }
        if (performance.now() - lastProgress > 400 || i === totalFrames - 1) {
          lastProgress = performance.now();
          const eta = speedX > 0 ? (totalFrames - done) / fps / speedX : 0;
          $('exportFill').style.width = Math.round(done / totalFrames * 100) + '%';
          $('exportText').textContent =
            `⚡ Быстрый экспорт «${q.name}»: ${Math.round(done / totalFrames * 100)}% · кадр ${done}/${totalFrames}` +
            (eta > 1 ? ` · осталось ~${Math.ceil(eta)} сек` : '') +
            (speedX > 0 ? ` · скорость ${speedX.toFixed(1)}×` : ' · замеряю скорость…');
        }
      }
      fxSoundSink = null;
      if (exportCancel) {
        await Promise.allSettled(pendingAdds);
        await output.cancel().catch(() => {});
        q.status = 'отменено'; renderQueue();
        toast('Экспорт отменён');
        return false;
      }
      await Promise.all(pendingAdds);
      // звук: рендерим и добавляем после видео (события известны только теперь)
      if (audioSource) {
        $('exportText').textContent = '⚡ Миксую и кодирую звук…';
        const audioBuf = await renderExportAudio(MB, q, source.input, trimStart, totalDur, fxEvents);
        if (audioBuf) await audioSource.add(audioBuf);
        else toast('⚠ Звук исходника не декодировался, ролик без звука');
      } else if (wantAudio && !canAac) {
        toast('⚠ AAC-кодирование недоступно в этом браузере, ролик без звука');
      }
      $('exportText').textContent = '⚡ Собираю MP4…';
      await output.finalize();
      const buffer = output.target.buffer;
      const blob = new Blob([buffer], { type: 'video/mp4' });
      const badDur = await checkExportDuration(blob, totalDur);
      if (badDur !== null) throw new Error(
        `файл с битой длительностью: ${badDur.toFixed(1)} сек вместо ${totalDur.toFixed(1)}`);
      const took = (performance.now() - t0) / 1000;
      setExportMetrics({ actualFrames: totalFrames, size: blob.size,
        sourceKind: source.kind,
        duplicates: source.stats ? source.stats.duplicates : null,
        retries: source.stats ? source.stats.retries : null,
        missing: source.stats ? source.stats.missing : null,
        eofRepeats: source.stats ? source.stats.eofRepeats : null,
        maxTimestampError: source.stats ? source.stats.maxTimestampError : null });
      exportLogEvent(`fast: кадров ${totalFrames}, декодер дублей ${source.stats ? source.stats.duplicates : '?'}, повторов ${source.stats ? source.stats.retries : '?'}`);
      const entry = await saveExportBlob(blob, q.name, 'mp4', totalDur);
      q.status = entry.status === 'error' ? '⚠ не сохранено'
        : 'готово ✓ MP4 ⚡' + (source.stats && (source.stats.duplicates || source.stats.retries)
          ? ` · дублей исходника: ${source.stats.duplicates}, повторов декода: ${source.stats.retries}` : '');
      renderQueue();
      if (entry.status !== 'error') {
        const x = totalDur / Math.max(took, 0.01);
        toast(x >= 1
          ? `⚡ Экспорт за ${took.toFixed(1)} сек, в ${x.toFixed(1)}× быстрее реального времени`
          : `⚡ Экспорт за ${took.toFixed(1)} сек, скорость ${x.toFixed(1)}× (медленнее реального времени, обычным движком было бы ~${Math.ceil(totalDur)} сек)`);
      }
      return entry;
    } catch (e) {
      console.error('Быстрый экспорт:', e);
      if (output) await output.cancel().catch(() => {});
      lastFastError = errText(e);
      if (!auto) {
        setQueueError(q, 'быстрый движок: ' + lastFastError, e && e.stack ? String(e.stack).slice(0, 600) : '');
        showExportError(q, '⚠ Быстрый экспорт не удался');
      }
      return 'error';
    } finally {
      fxSoundSink = null;
      ctx = prevCtx;
      if (bannerPrep) bannerPrep.forEach(p => p.frames.forEach(f => { try { f.bmp.close(); } catch (e) {} }));
      if (source) source.close();
      state.color1 = savedColors[0]; state.color2 = savedColors[1]; state.fxBg = savedColors[2];
      mutateTimer = savedMut.timer; mutateSpeedFactor = savedMut.factor;
      mutateSpeedTarget = savedMut.target; colorMix = savedMut.mix;
      window.FX.reset();
      fxWorkerReset();
      fxTime = 0;
      state.banners.forEach(b => { if (b.kind === 'video') b.el.play().catch(() => {}); });
      state.exporting = false;
      state.fastExporting = false;
      applyPreviewSize();
      $('exportBar').hidden = true;
      updateExportButtons();
    }
  }

  /* ---------- стабильный экспорт через локальный ffmpeg ----------
     Браузер детерминированно рендерит кадры 1080×1920 и шлёт их локальному
     server.py одним потоком raw BGRA без промежуточного JPEG (JPEG —
     только фолбэк), тот пишет H.264 через ffmpeg pipe (h264_vaapi
     аппаратно, если работает, иначе libx264 fast), затем подмешивает звук исходника по
     триммингу и WAV синтеза залипалки в AAC. Офлайн: кадр считается сколько
     надо, но гарантированно попадает в файл — дырок и дёргания нет. */
  function audioBufferToWav(buf) {
    const ch = Math.min(2, buf.numberOfChannels), sr = buf.sampleRate, n = buf.length;
    const bytes = 44 + n * ch * 2;
    const ab = new ArrayBuffer(bytes), v = new DataView(ab);
    const wstr = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
    wstr(0, 'RIFF'); v.setUint32(4, bytes - 8, true); wstr(8, 'WAVEfmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * ch * 2, true);
    v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
    wstr(36, 'data'); v.setUint32(40, n * ch * 2, true);
    const chans = [];
    for (let c = 0; c < ch; c++) chans.push(buf.getChannelData(c));
    let o = 44;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < ch; c++) {
        const x = Math.max(-1, Math.min(1, chans[c][i]));
        v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true);
        o += 2;
      }
    }
    return new Blob([ab], { type: 'audio/wav' });
  }
  async function ffApi(path, body, isJson) {
    const r = await fetch(path, {
      method: 'POST',
      headers: isJson ? { 'Content-Type': 'application/json' } : {},
      body: isJson ? JSON.stringify(body) : body,
    });
    let j = null;
    try { j = await r.json(); } catch (e) {}
    if (!r.ok || !j || !j.ok) {
      const err = new Error((j && j.error) || ('сервер ответил ' + r.status));
      if (j && j.logUrl) { err.logUrl = j.logUrl; err.logFile = j.logFile; }
      throw err;
    }
    return j;
  }
  // Raw BGRA вместо JPEG: Chrome не умеет VideoFrame.copyTo в I420 из
  // canvas (только RGB-форматы), поэтому шлём сырой BGRA одним потоком,
  // а в YUV BT.709 конвертирует ffmpeg. Промежуточного сжатия с
  // потерями нет. Этот путь нужен для полной отрисовки слоёв в браузере.
  async function probeRawFrameSupport() {
    try {
      if (typeof VideoFrame === 'undefined' || typeof ReadableStream === 'undefined') return null;
      const c = new OffscreenCanvas(64, 64);
      const g = c.getContext('2d');
      g.fillStyle = '#f00'; g.fillRect(0, 0, 64, 64);
      const frame = new VideoFrame(c, { timestamp: 0 });
      const format = String(frame.format || '').toLowerCase();
      const size = frame.allocationSize();
      const buf = new Uint8Array(size);
      await frame.copyTo(buf);
      frame.close();
      return (format === 'bgra' || format === 'rgba') ? format : null;
    } catch (e) { return null; }
  }
  async function canvasToRaw(canvasEl) {
    const frame = new VideoFrame(canvasEl, {
      timestamp: 0,
      colorSpace: {
        primaries: 'bt709', transfer: 'iec61966-2-1',
        matrix: 'bt709', fullRange: true,
      },
    });
    try {
      const size = frame.allocationSize();
      const buf = new Uint8Array(size);
      const layout = await frame.copyTo(buf);
      const rowBytes = W * 4;
      if (size === rowBytes * H && layout[0].stride === rowBytes) return buf;
      const out = new Uint8Array(rowBytes * H);
      for (let y = 0; y < H; y++) {
        out.set(buf.subarray(layout[0].offset + y * layout[0].stride,
          layout[0].offset + y * layout[0].stride + rowBytes), y * rowBytes);
      }
      return out;
    } finally {
      frame.close();
    }
  }
  // Один пакет в пути, один собирается. POST не требует WebSocket-маскирования
  // нескольких мегабайт на каждый кадр. Подтверждение сохраняет порядок и лимит RAM.
  function batchFrameStream(sessionId, frameSize) {
    const limit = Math.max(1, Math.min(4, Math.floor(12*1024*1024/frameSize)));
    let batch = [], sent = 0, pending = Promise.resolve();
    const controller = new AbortController();
    async function flush() {
      await pending;
      if (!batch.length) return;
      const first = sent;
      sent += batch.length;
      const body = new Blob(batch);
      batch = [];
      pending = fetch('/api/export/'+sessionId+'/batch', {
        method:'POST', body, signal:controller.signal, headers:{'X-First-Frame':String(first)},
      }).then(async r => {
        const j = await r.json();
        if (!r.ok || !j.ok || j.frames !== sent) throw new Error(j.error || 'Нарушен порядок кадров');
      });
      pending.catch(()=>{});
    }
    return {
      async write(bytes) {
        if (bytes.byteLength !== frameSize) throw new Error('Изменился размер кадра во время экспорта');
        batch.push(bytes);
        if (batch.length >= limit) await flush();
      },
      async close() { await flush(); await pending; },
      abort() { controller.abort(); batch=[]; },
    };
  }

  function nativeLayout() {
    if (!ffmpegHealth.nativeCompose || state.banners.length || (state.effectOn && state.zoneAlpha!==100) ||
        !video.videoWidth || !video.videoHeight) return null;
    return {
      labels:!!(state.title.trim() || state.watermark.trim()),
      sourceW:video.videoWidth, sourceH:video.videoHeight,
      fxHeight:state.effectOn ? 2*Math.round(H*state.zoneH/200) : 0,
      fill:state.fitMode==='fill', zoom:state.vidScale, x:state.vidX, y:state.vidY,
      bg:state.bgMode, color:state.bgMode==='color' ? state.bgColor : '#000000',
    };
  }

  // Закрепляем один рендерер на весь ролик, чтобы физика не начиналась
  // заново в середине экспорта при задержке ответа воркера.
  function zoneRenderer(height) {
    const useWorker = fxWorker.ready && !fxWorker.busy;
    let g;
    if (!useWorker) {
      const area = document.createElement('canvas');
      area.width=W; area.height=height;
      g=area.getContext('2d',{alpha:false,willReadFrequently:true});
    }
    return async (time, pos) => {
      let pixels;
      if (useWorker) {
        const frame = await requestFxFrame(height,1,time,pos,true);
        if (!frame) throw new Error('Воркер не вернул кадр эффекта');
        for (const snd of frame.sounds) fxSoundSink(snd.type,snd.pitch);
        pixels = new Uint8Array(frame.buffer);
      } else {
        window.FX.draw(state.effect,g,0,0,W,height,time,fxSettings(),pos);
        pixels = g.getImageData(0,0,W,height).data;
      }
      const rgb = parseInt(state.color1.slice(1),16);
      new Uint32Array(pixels.buffer,0,W*6).fill(0xff000000 | (rgb&255)<<16 | rgb&0xff00 | rgb>>>16);
      return pixels;
    };
  }

  // Повтор остаётся на FFmpeg, без захвата экрана в реальном времени.
  async function exportOneFfmpeg(index) {
    const result = await runFfmpeg(index, false);
    if (result !== 'retry' || exportCancel) return result === 'retry' ? false : result;
    toast('Повторяю через FFmpeg с полной отрисовкой в браузере');
    return runFfmpeg(index, true);
  }
  async function runFfmpeg(index, compatibility) {
    const q = state.queue[index];
    if (!q) return false;
    if (!(await probeFfmpegServer())) return null;
    if (!ffmpegHealth.nativeCompose) throw new Error('Перезапусти python3 server.py для обновления FFmpeg-экспорта');
    state.exporting = true;
    state.fastExporting = true;
    exportCancel = false;
    pauseVideo();
    state.banners.forEach(b => { if (b.kind === 'video') b.el.pause(); });
    updateExportButtons();
    $('exportBar').hidden = false;
    $('exportFill').style.width = '0%';
    $('exportText').textContent = '🎞 Подготовка ffmpeg-экспорта… предпросмотр остановлен';
    const bail = value => {
      state.exporting = false; state.fastExporting = false;
      applyPreviewSize(); $('exportBar').hidden = true; updateExportButtons();
      return value;
    };
    let MB = null;

    const fps = exportFps();
    const bitrate = exportBitrate();
    const profile = exportProfile();
    setExportMetrics({ actualEngine: 'ffmpeg', fps, bitrate, profile, width: W, height: H });
    if (index !== state.current) loadVideo(index);
    const deadline = performance.now()+30000;
    while (video.readyState<1 || !duration()) {
      if (exportCancel) return bail(false);
      if (video.error || performance.now()>deadline) {
        setQueueError(q, 'Не удалось прочитать длительность исходника');
        return bail(false);
      }
      await new Promise(resolve=>setTimeout(resolve,80));
    }
    const { trimStart, totalDur, totalFrames, timestamps } = exportFramePlan(fps);
    if (!(totalDur > 0.05)) {
      setQueueError(q, 'слишком короткий отрезок для экспорта');
      showExportError(q);
      return bail(false);
    }
    setExportMetrics({ durationSec: totalDur, expectedFrames: totalFrames });
    q.status = 'ffmpeg-экспорт…'; renderQueue();
    const savedColors = [state.color1, state.color2, state.fxBg];
    const savedMut = { timer: mutateTimer, factor: mutateSpeedFactor, target: mutateSpeedTarget, mix: colorMix };
    let source = null, bannerPrep = null, sessionId = null;
    const layout = compatibility ? null : nativeLayout();
    if (!layout) {
      try { MB = await loadMediabunny(); } catch (e) { /* seek-фолбэк ниже */ }
    }
    let canRetry = false;
    applyExportPerf();
    const exportCanvas = layout ? null : typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(W, H) : canvas;
    if (exportCanvas === canvas) applyFullSize();
    const prevCtx = ctx;
    if (exportCanvas && exportCanvas !== canvas) ctx = exportCanvas.getContext('2d', { alpha: false });
    const fxEvents = [];
    let curFrameT = 0;
    const t0 = performance.now();
    let frameStream = null;
    try {
      const rawFrames = layout ? 'rgba' : await probeRawFrameSupport();
      const start = await ffApi('/api/export/start', {
        fps, bitrate, profile, totalFrames, duration: totalDur, trimStart,
        layout, software: compatibility, frameFormat: rawFrames || 'rgba', width: W, height: H,
        videoLanguage: state.videoLanguage,
        wantSourceAudio: $('expAudio').checked,
        filename: makeExportFilename(q.name, 'mp4'),
        sourceName: q.name, engine: 'ffmpeg',
        renderStats: exportRenderStatsObject(),
      }, true);
      sessionId = start.id;
      if (currentExportLog && start.logUrl) {
        currentExportLog.serverLogUrl = start.logUrl;
        currentExportLog.serverLogFile = start.logFile;
      }
      setExportMetrics({ encoder: start.encoder, frameFormat: rawFrames || 'rgba' });
      exportLogEvent(`ffmpeg: сессия ${sessionId}, энкодер ${start.encoder}, кадры ${rawFrames || 'rgba'}, лог ${start.logFile || '?'}`);
      $('exportText').textContent = '🎞 Загружаю исходник на локальный сервер…';
      const ext = (q.name.match(/\.[^.]+$/) || ['.mp4'])[0];
      await fetch('/api/export/' + sessionId + '/source', {
        method: 'POST', headers: { 'X-Filename': 'source' + ext }, body: q.file,
      }).then(async r => {
        const j = await r.json();
        if (!j.ok) {
          const err = new Error(j.error);
          if (j.logUrl) { err.logUrl = j.logUrl; err.logFile = j.logFile; }
          throw err;
        }
      });
      canRetry = !compatibility && (!!layout || start.encoder === 'h264_vaapi');
      if (layout && layout.labels) {
        await ffApi('/api/export/'+sessionId+'/labels', await labelPng(layout.fxHeight), false);
      }
      await ffApi('/api/export/' + sessionId + '/begin', null, true);
      const sendHeight = layout ? layout.fxHeight : H;
      if (sendHeight) frameStream = batchFrameStream(sessionId, W*sendHeight*4);
      if (!sendHeight) {
        // Без эффекта нет запросов кадров, во время кодирования оставляем отмену доступной.
        $('exportText').textContent = 'FFmpeg кодирует исходник…';
        while (!exportCancel) {
          const status = await ffApi('/api/export/'+sessionId+'/progress', null, true);
          $('exportFill').style.width = Math.min(99,Math.round(status.frames*100/totalFrames))+'%';
          if (status.done) break;
          await new Promise(resolve=>setTimeout(resolve,300));
        }
      }
      if (layout) {
        source = {stats:null,close(){}};
        exportLogEvent('Нативный FFmpeg, байт от браузера на кадр: '+(W*sendHeight*4));
      } else if (MB) {
        try { source = await openMbFrameSource(MB, q.file, timestamps, fps); }
        catch (e) { source = await openSeekFrameSource(q, trimStart, fps); }
      } else {
        source = await openSeekFrameSource(q, trimStart, fps);
      }
      if (!layout) bannerPrep = await prepareBannerFrames();
      window.FX.reset();
      fxWorkerReset();
      fxTime = 0;
      mutateTimer = 0; mutateSpeedFactor = 1; mutateSpeedTarget = 1; colorMix = 1;
      const fxLastAt = {};
      fxSoundSink = (type, pitch) => {
        if (!state.soundOn || !state.effectOn) return;
        const minGap = (FX_SOUND_MIN_GAP[type] ?? 60) / 1000;
        if (fxLastAt[type] !== undefined && curFrameT - fxLastAt[type] < minGap) return;
        fxLastAt[type] = curFrameT;
        if (fxEvents.length < 60000) fxEvents.push({ type, pitch, t: curFrameT });
      };
      const yieldMain = () => (window.scheduler && scheduler.yield)
        ? scheduler.yield() : new Promise(r => setTimeout(r, 0));
      let lastYield = performance.now(), lastProgress = 0;
      // пайплайн: декод следующего кадра параллельно с отправкой текущего
      let nextFrPromise = source.prefetch ? source.next(0) : null;
      if (nextFrPromise) nextFrPromise.catch(() => {});
      const renderZone = layout && sendHeight ? zoneRenderer(sendHeight) : null;
      for (let i = 0; sendHeight && i < totalFrames; i++) {
        if (exportCancel) break;
        const frameT0 = performance.now();
        curFrameT = i / fps;
        stepMutations(1 / fps);
        fxTime += (1 / fps) * state.speed * mutateSpeedFactor;
        if (renderZone) {
          const pos = totalFrames>1 ? i/(totalFrames-1) : 0;
          await frameStream.write(await renderZone(fxTime,pos));
        } else {
          const fr = source.prefetch ? await nextFrPromise : await source.next(i);
          if (source.prefetch && i + 1 < totalFrames) {
            nextFrPromise = source.next(i + 1);
            nextFrPromise.catch(() => {});
          }
          const bannerDrawables = new Map();
          for (const b of state.banners) {
            if (b.kind === 'video' && b.el.duration) await seekTo(b.el, curFrameT % b.el.duration, { strict: false, fps });
            else {
              const d = bannerDrawableAt(bannerPrep, b, curFrameT);
              if (d) bannerDrawables.set(b.id, d);
            }
          }
          const zonePx = state.effectOn ? Math.round(H * state.zoneH / 100) : 0;
          const fxFrame = await renderFxFrameForExport(
            zonePx, fxTime, totalFrames > 1 ? i / (totalFrames - 1) : 0);
          if (fxFrame && fxSoundSink) {
            fxFrame.sounds.forEach(snd => fxSoundSink(snd.type, snd.pitch));
          }
          drawFrame(true, {
            w: fr.w, h: fr.h, t: curFrameT, frameIndex: i,
            progress: totalFrames > 1 ? i / (totalFrames - 1) : 0,
            drawTo: fr.drawTo, bannerDrawables,
            fxFrame: fxFrame || null,
          });
          const pixels = rawFrames ? await canvasToRaw(exportCanvas) : ctx.getImageData(0,0,W,H).data;
          await frameStream.write(pixels);
        }
        sampleExportFrame(performance.now() - frameT0);
        if (performance.now() - lastYield > 32) {
          lastYield = performance.now();
          await yieldMain();
        }
        if (performance.now() - lastProgress > 400 || i === totalFrames - 1) {
          lastProgress = performance.now();
          const done = i + 1;
          const elapsed = (performance.now() - t0) / 1000;
          const speedX = elapsed > 0.5 ? (done / fps) / elapsed : 0;
          const eta = speedX > 0 ? (totalFrames - done) / fps / speedX : 0;
          $('exportFill').style.width = Math.round(done / totalFrames * 100) + '%';
          $('exportText').textContent =
            `🎞 ffmpeg-экспорт «${q.name}»: ${Math.round(done / totalFrames * 100)}% · кадр ${done}/${totalFrames}` +
            (eta > 1 ? ` · осталось ~${Math.ceil(eta)} сек` : '') +
            (speedX > 0 ? ` · скорость ${speedX.toFixed(1)}×` : '');
        }
      }
      fxSoundSink = null;
      if (exportCancel) {
        if (frameStream) frameStream.abort();
        const cancelled = await ffApi('/api/export/' + sessionId + '/cancel', {
          sourceStats: source.stats || null, renderStats: exportRenderStatsObject(),
          clientLog: currentExportLog ? currentExportLog.lines.slice(-120) : [],
        }, true).catch(() => null);
        if (cancelled && currentExportLog && cancelled.logUrl) {
          currentExportLog.serverLogUrl = cancelled.logUrl;
          currentExportLog.serverLogFile = cancelled.logFile;
        }
        q.status = 'отменено'; renderQueue();
        toast('Экспорт отменён');
        return false;
      }
      if (frameStream) await frameStream.close();
      if (exportCancel) throw new Error('Экспорт отменён');
      // звук залипалки: офлайн-рендер в WAV, сервер подмешает в AAC
      if (state.soundOn && state.effectOn && fxEvents.length) {
        $('exportText').textContent = '🎞 Рендерю звук залипалки…';
        const fxBuf = await renderExportAudio(MB, q, null, trimStart, totalDur, fxEvents, { fxOnly: true });
        if (fxBuf) await ffApi('/api/export/' + sessionId + '/fxaudio', audioBufferToWav(fxBuf), false);
      }
      if (exportCancel) throw new Error('Экспорт отменён');
      exportLogEvent('рендер экспорта: ' + JSON.stringify(exportRenderStatsObject()));
      $('exportText').textContent = '🎞 ffmpeg собирает MP4 и подмешивает звук…';
      const fin = await ffApi('/api/export/' + sessionId + '/finish', {
        sourceStats: source.stats || null, renderStats: exportRenderStatsObject(),
        clientLog: currentExportLog ? currentExportLog.lines.slice(-120) : [],
      }, true);
      canRetry = false;
      sessionId = null;
      if (currentExportLog && fin.logUrl) {
        currentExportLog.serverLogUrl = fin.logUrl;
        currentExportLog.serverLogFile = fin.logFile;
      }
      setExportMetrics({ actualFrames: fin.frames, size: fin.size,
        encoder: fin.encoder, filename: fin.file,
        duplicates: source.stats ? source.stats.duplicates : null,
        retries: source.stats ? source.stats.retries : null,
        missing: source.stats ? source.stats.missing : null,
        eofRepeats: source.stats ? source.stats.eofRepeats : null,
        maxTimestampError: source.stats ? source.stats.maxTimestampError : null });
      exportLogEvent(`ffmpeg: файл собран ${fin.file}, кадров ${fin.frames}, размер ${fin.size}, лог ${fin.logFile || '?'}`);
      const response = await fetch(fin.download);
      if (!response.ok) throw new Error('Не удалось получить готовый файл из exports: '+response.status);
      const blob = await response.blob();
      if (blob.size!==fin.size) throw new Error('Файл передан не полностью. Копия в exports: '+fin.file);
      const entry = await saveExportBlob(blob, q.name, 'mp4', totalDur);
      q.status = entry.status === 'error' ? '⚠ не сохранено'
        : 'готово ✓ MP4 🎞' + (source.stats && (source.stats.duplicates || source.stats.retries)
          ? ` · дублей исходника: ${source.stats.duplicates}, повторов декода: ${source.stats.retries}` : '');
      renderQueue();
      const took = (performance.now() - t0) / 1000;
      if (entry.status !== 'error') {
        const x = totalDur / Math.max(took, 0.01);
        toast(`🎞 ffmpeg-экспорт за ${took.toFixed(1)} сек (${x.toFixed(1)}×), энкодер ${fin.encoder}. ` +
          `Копия файла: папка exports на сервере (${fin.file})`, 7000);
      }
      return entry;
    } catch (e) {
      console.error('ffmpeg-экспорт:', e);
      if (frameStream) frameStream.abort();
      if (currentExportLog && e && e.logUrl) {
        currentExportLog.serverLogUrl = e.logUrl;
        currentExportLog.serverLogFile = e.logFile;
      }
      if (sessionId) {
        const cancelled = await ffApi('/api/export/' + sessionId + '/cancel', {
          error: errText(e),
          sourceStats: source && source.stats ? source.stats : null,
          renderStats: exportRenderStatsObject(),
          clientLog: currentExportLog ? currentExportLog.lines.slice(-120) : [],
        }, true).catch(() => null);
        if (cancelled && currentExportLog && cancelled.logUrl) {
          currentExportLog.serverLogUrl = cancelled.logUrl;
          currentExportLog.serverLogFile = cancelled.logFile;
        }
      }
      if (exportCancel) {
        q.status = 'отменено'; renderQueue(); return false;
      }
      if (canRetry) {
        exportLogEvent('Сборка не удалась: '+errText(e)+'. Повтор через FFmpeg.');
        return 'retry';
      }
      setQueueError(q, 'ffmpeg-движок: ' + errText(e), e && e.stack ? String(e.stack).slice(0, 600) : '');
      showExportError(q, '⚠ ffmpeg-экспорт не удался');
      return false;
    } finally {
      fxSoundSink = null;
      ctx = prevCtx;
      if (bannerPrep) bannerPrep.forEach(p => p.frames.forEach(f => { try { f.bmp.close(); } catch (e) {} }));
      if (source) source.close();
      state.color1 = savedColors[0]; state.color2 = savedColors[1]; state.fxBg = savedColors[2];
      mutateTimer = savedMut.timer; mutateSpeedFactor = savedMut.factor;
      mutateSpeedTarget = savedMut.target; colorMix = savedMut.mix;
      window.FX.reset();
      fxWorkerReset();
      fxTime = 0;
      state.banners.forEach(b => { if (b.kind === 'video') b.el.play().catch(() => {}); });
      state.exporting = false;
      state.fastExporting = false;
      applyPreviewSize();
      $('exportBar').hidden = true;
      updateExportButtons();
    }
  }


  async function exportOne(index, inBatch) {
    if (!inBatch) await ensureSaveReady();
    const engine = 'ffmpeg';
    const q = state.queue[index];
    if (!q) return false;
    const log = createExportLog(q, engine);
    let result = false;
    try {
      clearQueueError(q);
      result = await exportOneFfmpeg(index);
      if (result === null) {
        setQueueError(q, 'FFmpeg недоступен', 'Запусти python3 server.py и открой http://localhost:8000.');
        showExportError(q, '⚠ FFmpeg недоступен');
        result = false;
      }
    } catch (e) {
      setQueueError(q, 'экспорт упал: ' + errText(e), e && e.stack ? String(e.stack).slice(0, 600) : '');
      showExportError(q);
      result = false;
    }
    await finalizeExportLog(log, q, result);
    renderExportHistory();
    if (!inBatch && result && typeof result === 'object') showSaveResult([result]);
    else if (!inBatch && q.error) showExportError(q);
    return result;
  }

  /* ---------- пресеты ---------- */
  function getPresets() {
    try { return JSON.parse(localStorage.getItem('shorts-presets') || '{}'); } catch (e) { return {}; }
  }
  function renderPresets() {
    const wrap = $('presetList');
    const presets = getPresets();
    wrap.innerHTML = '';
    const names = Object.keys(presets);
    if (!names.length) { wrap.innerHTML = '<p class="hint">Пресетов пока нет.</p>'; return; }
    names.forEach(name => {
      const d = document.createElement('div');
      d.className = 'preset-item';
      d.innerHTML = `<span class="nm"></span><button class="load">Применить</button><button class="del">✕</button>`;
      d.querySelector('.nm').textContent = name;
      d.querySelector('.load').onclick = () => { applySettings(presets[name]); autosave(); toast('Пресет применён: ' + name); };
      d.querySelector('.del').onclick = () => {
        const p = getPresets(); delete p[name];
        localStorage.setItem('shorts-presets', JSON.stringify(p));
        renderPresets();
      };
      wrap.appendChild(d);
    });
  }

  /* ---------- обрезка ---------- */
  function updateTrimLabel() {
    $('trimLen').textContent = fmt(Math.max(0, trimEndEff() - state.trimStart));
  }
  function bindTrim() {
    $('trimStart').oninput = e => {
      state.trimStart = Math.min(+e.target.value, trimEndEff() - 0.2);
      $('trimStartNum').value = fmt(state.trimStart);
      video.currentTime = state.trimStart;
      updateTrimLabel();
    };
    $('trimStartNum').onchange = e => {
      state.trimStart = Math.max(0, Math.min(+e.target.value || 0, duration()));
      $('trimStart').value = state.trimStart;
      video.currentTime = state.trimStart;
      updateTrimLabel();
    };
    $('trimEnd').oninput = e => {
      const v = +e.target.value;
      state.trimEnd = v >= duration() - 0.05 ? 0 : Math.max(v, state.trimStart + 0.2);
      $('trimEndNum').value = fmt(trimEndEff());
      updateTrimLabel();
    };
    $('trimEndNum').onchange = e => {
      const v = +e.target.value || 0;
      state.trimEnd = v <= 0 || v >= duration() ? 0 : v;
      $('trimEnd').value = trimEndEff();
      updateTrimLabel();
    };
  }

  /* ---------- события ---------- */
  function bind() {
    const dz = $('dropZone');
    dz.onclick = () => $('fileInput').click();
    $('fileInput').onchange = e => { addVideos(e.target.files); e.target.value = ''; };
    ['dragover', 'dragenter'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('drag'); }));
    document.addEventListener('drop', e => {
      const files = [...e.dataTransfer.files];
      const vids = files.filter(f => f.type.startsWith('video/'));
      const imgs = files.filter(f => f.type.startsWith('image/'));
      if (vids.length && state.current >= 0 && e.target.closest && e.target.closest('#tab-banners')) addBanners(vids);
      else if (vids.length) addVideos(vids);
      if (imgs.length) addBanners(imgs);
    });

    $('btnPlay').onclick = () => state.playing ? pauseVideo() : playVideo();
    $('btnMute').onclick = () => {
      video.muted = !video.muted;
      $('btnMute').textContent = video.muted ? '🔇 Без звука' : '🔊 Звук';
    };
    $('seek').oninput = e => { video.currentTime = +e.target.value; };

    $('bgMode').onchange = e => { state.bgMode = e.target.value; $('bgColorRow').hidden = state.bgMode !== 'color'; autosave(); };
    $('bgColor').oninput = e => { state.bgColor = e.target.value; autosave(); };
    $('vidScale').oninput = e => { state.vidScale = +e.target.value; $('scaleVal').textContent = state.vidScale + '%'; autosave(); };
    $('vidX').oninput = e => { state.vidX = +e.target.value; autosave(); };
    $('vidY').oninput = e => { state.vidY = +e.target.value; autosave(); };
    $('btnFit').onclick = () => { state.fitMode = 'fit'; state.vidScale = 100; syncUIFromState(); autosave(); };
    $('btnFill').onclick = () => { state.fitMode = 'fill'; state.vidScale = 100; syncUIFromState(); autosave(); };
    $('btnResetPos').onclick = () => { state.vidX = 0; state.vidY = 0; state.vidScale = 100; syncUIFromState(); autosave(); };

    $('titleText').oninput = e => { state.title = e.target.value; autosave(); };
    $('titleSize').oninput = e => { state.titleSize = +e.target.value; $('titleSizeVal').textContent = state.titleSize; autosave(); };
    $('titleColor').oninput = e => { state.titleColor = e.target.value; autosave(); };
    $('titleBg').oninput = e => { state.titleBg = e.target.value; autosave(); };
    $('titleBgOn').onchange = e => { state.titleBgOn = e.target.checked; autosave(); };
    $('watermark').oninput = e => { state.watermark = e.target.value; autosave(); };

    $('pressCycles').oninput=e=>{ state.pressCycles=+e.target.value; syncCountControl(); autosave(); };
    $('pressMaterial').onchange=e=>{ state.pressMaterial=e.target.value; fxTime=0; syncCountControl(); autosave(); };
    $('pressShuffle').onclick=()=>{
      state.pressSeed=1+Math.floor(Math.random()*0xfffffffe);
      fxTime=0; autosave(); toast('Новый порядок предметов сохранён');
    };
    $('pressSlow').onchange=e=>{ state.pressSlow=e.target.checked; autosave(); };
    $('fxGroup').onchange = buildEffectsGrid;
    $('story').onchange = e => {
      state.story=e.target.checked;
      window.FX.reset(); fxWorkerReset(); autosave();
    };
    $('effectOn').onchange = e => { state.effectOn = e.target.checked; buildEffectsGrid(); autosave(); };
    $('zoneH').oninput = e => { state.zoneH = +e.target.value; $('zoneVal').textContent = state.zoneH + '%'; autosave(); };
    $('fxCount').oninput = e => {
      if (state.effect === 'spiral-multiply') state.spiralMult = Math.max(2, Math.min(10, Math.round(+e.target.value) || 3));
      else state.count = +e.target.value;
      syncCountControl(); autosave();
    };
    $('fxSpeed').oninput = e => { state.speed = +e.target.value / 100; $('speedVal').textContent = state.speed.toFixed(1) + '×'; autosave(); };
    $('fxSize').oninput = e => { state.size = +e.target.value / 100; $('sizeVal').textContent = state.size.toFixed(1) + '×'; autosave(); };
    $('zoneAlpha').oninput = e => { state.zoneAlpha = +e.target.value; $('zoneAlphaVal').textContent = state.zoneAlpha + '%'; autosave(); };
    $('fxColor1').oninput = e => { state.color1 = e.target.value; autosave(); };
    $('fxColor2').oninput = e => { state.color2 = e.target.value; autosave(); };
    $('fxBg').oninput = e => { state.fxBg = e.target.value; autosave(); };

    $('soundOn').onchange = e => {
      state.soundOn = e.target.checked;
      if (state.soundOn) ensureAudio();
      applySoundSettings(); autosave();
    };
    $('soundVol').oninput = e => {
      state.soundVol = +e.target.value;
      $('soundVolVal').textContent = state.soundVol + '%';
      applySoundSettings(); autosave();
    };
    $('soundSet').onchange = e => { state.soundSet = e.target.value; ensureAudio(); autosave(); };
    $('mutateOn').onchange = e => { state.mutateOn = e.target.checked; mutateTimer = 0; autosave(); };
    $('mutateEvery').onchange = e => { state.mutateEvery = +e.target.value; mutateTimer = 0; autosave(); };
    $('previewQuality').onchange = e => {
      state.previewQuality = e.target.value;
      adaptive.resetQuality();
      previewScheduler.reset();
      lastRenderTs = 0;
      applyPreviewSize(); autosave();
    };

    $('btnRandom').onclick = () => {
      const list = window.FX.list;
      state.effect = list[Math.floor(Math.random() * list.length)].id;
      state.effectOn = true;
      const p = PALETTES[Math.floor(Math.random() * PALETTES.length)];
      state.color1 = p[0]; state.color2 = p[1]; state.fxBg = p[2];
      state.count = 25 + Math.round(Math.random() * 70);
      state.spiralMult = 2 + Math.floor(Math.random() * 5);
      state.speed = 0.7 + Math.random() * 0.9;
      syncUIFromState(); autosave();
      toast('🎲 ' + list.find(f => f.id === state.effect).name);
    };
    $('btnSafe').onclick = () => {
      state.safeZones = !state.safeZones;
      $('btnSafe').style.borderColor = state.safeZones ? '#22d3ee' : '';
    };

    document.querySelectorAll('.tab').forEach(tab => {
      tab.onclick = () => {
        document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.tabpage').forEach(p => p.classList.remove('active'));
        tab.classList.add('active');
        $('tab-' + tab.dataset.tab).classList.add('active');
      };
    });

    $('btnAddBanner').onclick = () => $('bannerInput').click();
    $('bannerInput').onchange = e => { addBanners(e.target.files); e.target.value = ''; };

    $('videoLanguage').onchange = e => { state.videoLanguage = e.target.value; autosave(); };
    $('expEngine').onchange = () => { updateEngineHint(); autosave(); };
    if ($('expProfile')) $('expProfile').onchange = () => { updateEngineHint(); autosave(); };
    $('expFormat').onchange = () => { updateFormatHint(); autosave(); };
    $('expFps').onchange = () => { updateEngineHint(); autosave(); };
    if ($('expRes')) $('expRes').onchange = () => autosave();
    $('expBitrate').onchange = autosave;
    $('expFxQuality').onchange = e => { state.expFxQuality = e.target.value; autosave(); };
    $('btnExport').onclick = () => exportOne(state.current);
    $('btnExport2').onclick = () => exportOne(state.current);
    $('btnExportAll').onclick = exportAll;
    $('btnCancelExport').onclick = () => { exportCancel = true; };
    $('btnPickFolder').onclick = () => pickSaveFolder();
    $('btnClearFolder').onclick = () => clearSaveFolder();
    if ($('btnRenderLog')) $('btnRenderLog').onclick = async () => {
      const url = await diag.flushRenderLog();
      if (url) window.open(url, '_blank');
      else openLogViewer('Лог рендера сессии', diag.renderText(), '');
    };
    if ($('btnCopyRenderLog')) $('btnCopyRenderLog').onclick = () =>
      copyText(diag.renderText(), '📋 Лог рендера скопирован');
    if ($('btnLastExportLog')) $('btnLastExportLog').onclick = () => {
      const logRef = diag.lastExportLog;
      if (!logRef) { toast('Экспортов ещё не было'); return; }
      if (logRef.serverLogUrl) window.open(logRef.serverLogUrl, '_blank');
      else openLogViewer('Лог экспорта', logRef.text ||
        buildExportLogText(logRef, logRef.status, null, null), '');
    };
    if ($('btnLogViewerClose')) $('btnLogViewerClose').onclick = () => { $('logViewer').hidden = true; };
    window.addEventListener('error', e => {
      diag.renderError('window error: ' + (e.message || e.type || 'unknown'));
    });
    window.addEventListener('unhandledrejection', e => {
      diag.renderError('unhandled rejection: ' + errText(e.reason));
    });
    setInterval(() => { diag.flushRenderLog(); }, 15000);
    window.addEventListener('beforeunload', () => {
      if (!diag.unsent.length || !ffmpegHealth) return;
      try {
        navigator.sendBeacon('/api/render-log', new Blob(
          [JSON.stringify({ session: diag.session, lines: diag.unsent })],
          { type: 'application/json' }));
      } catch (e) {}
    });

    $('btnSavePreset').onclick = () => {
      const name = $('presetName').value.trim() || ('Пресет ' + new Date().toLocaleTimeString('ru-RU'));
      const p = getPresets();
      p[name] = collectSettings();
      localStorage.setItem('shorts-presets', JSON.stringify(p));
      $('presetName').value = '';
      renderPresets();
      toast('Пресет сохранён: ' + name);
    };

    document.addEventListener('keydown', e => {
      if (pressDemo.open) return;
      if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
        e.preventDefault();
        state.playing ? pauseVideo() : playVideo();
      }
    });
  }

  // Крупный просмотр работает и без исходного видео. Пока открыт, обычный
  // предпросмотр не конкурирует с ним за время рисования.
  const pressDemo = $('pressDemo');
  const catalogue=window.PressItems;
  for(const [name,ids] of Object.entries(catalogue.groups)) {
    const group=document.createElement('optgroup');
    group.label=name;
    for(const id of ids) group.appendChild(new Option(catalogue.items[id].title,id));
    $('pressMaterial').appendChild(group);
  }
  function openPressDemo(showcase=false) {
    if (state.exporting || pressDemo.open) return;
    const wasPlaying=state.playing;
    if(wasPlaying) pauseVideo();
    const screen=$('pressScreen'), g=screen.getContext('2d',{alpha:false});
    const seek=$('pressSeek'), toggle=$('pressToggle'), material=$('pressSample');
    const config=fxSettings();
    if(showcase) {
      const item=new URLSearchParams(location.search).get('item');
      Object.assign(config,{size:1,baseSpeed:1,pressCycles:0,pressSlow:true,pressSeed:0,
        duration:0,pressMaterial:catalogue.ids.includes(item)?item:'mix',
        color1:'#ff3b7a',color2:'#22d3ee',bg:'#0b1020'});
    }
    material.innerHTML=$('pressMaterial').innerHTML;
    material.value=config.pressMaterial;
    let playing=true, time=0, last=0, handle, dirty=true;
    function setDuration() {
      const {count,duration}=catalogue.timing(config);
      if(!config.story || !config.duration) config.baseSpeed=1;
      Object.assign(config,{pressCycles:count,duration,story:true});
      seek.max=duration; seek.value=0;
      time=0;last=0;dirty=true;
    }
    setDuration();
    function draw(now) {
      if (!pressDemo.open) return;
      handle=requestAnimationFrame(draw);
      if(!dirty && (!playing || now-last<1000/65)) return;
      if(playing && last) time=(time+Math.min(.1,(now-last)/1000))%config.duration;
      last=now;dirty=false;
      seek.value=time;
      window.FX.draw('press',g,0,0,screen.width,screen.height,time,config,time/config.duration);
    }
    function play(value) {
      playing=value;last=0;
      toggle.textContent=playing?'Ⅱ Пауза':'▶ Играть';
    }
    function selectItem(id) {
      material.value=config.pressMaterial=id;
      config.pressCycles=config.duration=0;
      setDuration();play(true);
    }
    function jump(delta) {
      const ids=catalogue.ids;
      if(delta && (config.pressMaterial!=='mix'||config.pressCycles===1)) {
        const index=ids.indexOf(catalogue.pick(config.pressMaterial,0,config.pressCycles,config.pressSeed));
        selectItem(ids[(index+delta+ids.length)%ids.length]);
        return;
      }
      const {count,duration,end}=catalogue.timing(config);
      const u=Math.min(1,time/(duration*end)), speed=Math.max(-.9,Math.min(.9,config.baseSpeed-1));
      const current=Math.min(count-1,Math.floor(count*(u+speed*u*(1-u))));
      const index=(current+delta+count)%count;
      // Обратное преобразование темпа из drawStage, чтобы попасть в начало хода.
      const p=(index+(delta?.13:.28))/count;
      time=duration*end*2*p/(1+speed+Math.sqrt((1+speed)**2-4*speed*p));
      dirty=true;play(true);
    }
    material.onchange=()=>selectItem(material.value);
    $('pressPrev').onclick=()=>jump(-1);
    $('pressNext').onclick=()=>jump(1);
    $('pressReplay').onclick=()=>jump(0);
    toggle.onclick=()=>play(!playing);
    seek.oninput=()=>{ play(false); time=+seek.value; dirty=true; };
    pressDemo.onkeydown=e=>{
      if(e.target===material || e.target===seek) return;
      if(e.key==='ArrowLeft'||e.key==='ArrowRight') {
        e.preventDefault();jump(e.key==='ArrowLeft'?-1:1);
      }
    };
    $('pressUse').onclick=()=>{
      state.effect='press';state.effectOn=true;
      state.pressMaterial=config.pressMaterial;state.pressSeed=config.pressSeed;
      if(showcase) {
        state.zoneH=33; state.speed=1; state.size=1;
        state.pressSlow=true; state.pressCycles=0;
        state.color1=config.color1; state.color2=config.color2; state.fxBg=config.bg;
      }
      fxTime=0; syncUIFromState(); autosave(); pressDemo.close();
    };
    $('pressClose').onclick=()=>pressDemo.close();
    pressDemo.onclose=()=>{
      cancelAnimationFrame(handle);
      if(state.effect==='press') { window.FX.reset(); fxWorkerReset(); }
      if(wasPlaying) playVideo();
    };
    play(true);pressDemo.showModal();handle=requestAnimationFrame(draw);
  }
  $('pressPreview').onclick=()=>openPressDemo();

  /* ---------- старт ---------- */
  buildTemplates();
  buildPalettes();
  bind();
  bindTrim();
  renderBanners();
  renderPresets();
  try {
    const saved = JSON.parse(localStorage.getItem('shorts-settings') || 'null');
    if (saved) applySettings(saved); else syncUIFromState();
  } catch (e) { syncUIFromState(); }
  updateEngineHint();
  probeFfmpegServer();
  updateExportButtons();
  renderSaveFolder();
  renderExportHistory();
  restoreSaveFolder();
  document.addEventListener('visibilitychange', () => {
    state.banners.forEach(b => {
      if (b.kind !== 'video') return;
      if (document.hidden) b.el.pause();
      else if (!state.exporting) b.el.play().catch(() => {});
    });
  });
  initFxWorker();
  if (new URLSearchParams(location.search).get('demo')==='press') openPressDemo(true);
  // Диагностика для проверок: состояние воркера/адаптива/планировщика
  window.ShortsDebug = { state, fxWorker, adaptive, previewScheduler, exportBitrate, exportProfile, diag };
  requestAnimationFrame(loop);
})();

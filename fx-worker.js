/* Web Worker залипалок: физика и отрисовка зоны эффекта вне main thread.
   Главный поток только композитит видео/баннеры/заголовок и готовый
   кадр зоны. Экспорт запрашивает кадры по одному и ждёт каждый,
   поэтому детерминированность офлайн-рендера сохраняется. */
'use strict';
self.window = self;
self.document = {
  createElement(tag) {
    if (tag !== 'canvas') throw new Error('fx-worker: unsupported element ' + tag);
    return new OffscreenCanvas(1, 1);
  },
};
importScripts('press-items.js?v=25', 'press.js?v=25', 'challenges.js?v=25', 'effects.js?v=25');

let canvas = null;
let ctx = null;
let sounds = [];
self.FX.onSound = (type, pitch) => { sounds.push({ type, pitch }); };

self.onmessage = event => {
  const msg = event.data || {};
  try {
    if (msg.type === 'perf') {
      self.FX.setPerf(msg.perf || null);
      return;
    }
    if (msg.type === 'reset') {
      self.FX.reset();
      return;
    }
    if (msg.type === 'keepOnly') {
      if (self.FX.keepOnly) self.FX.keepOnly(msg.effect);
      return;
    }
    if (msg.type !== 'render') return;
    const scale = Math.max(0.1, Math.min(1, msg.scale || 1));
    const pw = Math.max(2, Math.round(msg.w * scale));
    const ph = Math.max(2, Math.round(msg.h * scale));
    if (!canvas) {
      canvas = new OffscreenCanvas(pw, ph);
      ctx = canvas.getContext('2d', { alpha: false });
    }
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    sounds = [];
    const renderT0 = performance.now();
    self.FX.draw(msg.effect, ctx, 0, 0, msg.w, msg.h, msg.t, msg.settings, msg.progress);
    // ImageData + transferable buffer, а не ImageBitmap: в headless
    // Chrome bitmap на каждый кадр утекал гигабайтами (растер-кэш),
    // а буфер просто переиспользуется GC после отрисовки.
    const imageData = ctx.getImageData(0, 0, pw, ph);
    const buffer = imageData.data.buffer;
    self.postMessage({
      type: 'frame', seq: msg.seq, awaitable: !!msg.awaitable,
      key: msg.key, buffer, width: pw, height: ph, sounds,
      renderMs: performance.now() - renderT0,
    }, [buffer]);
  } catch (e) {
    self.postMessage({
      type: 'error', seq: msg.seq, awaitable: !!msg.awaitable,
      error: String((e && e.message) || e),
    });
  }
};
self.postMessage({ type: 'ready' });

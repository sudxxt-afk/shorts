/* Планировщик кадров и адаптивное качество предпросмотра.
   Чистая логика без DOM: используется app.js и проверяется симуляциями в Node. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ShortsPerf = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Дедлайн-планировщик: срок следующего кадра сдвигается ровно на интервал,
  // а не на «сейчас + интервал». Поэтому на 75/90/144 Гц средняя частота
  // совпадает с выбранной, хотя отдельные интервалы квантуются монитором.
  function createFrameScheduler() {
    let nextDue = null;
    let targetMs = null;
    return {
      reset() { nextDue = null; targetMs = null; },
      shouldRender(ts, intervalMs) {
        if (!(intervalMs > 0)) return true;
        if (nextDue === null || targetMs !== intervalMs) {
          targetMs = intervalMs;
          nextDue = ts + intervalMs;
          return true;
        }
        if (ts + 0.5 < nextDue) return false;
        // Не догоняем долг пачкой кадров: один кадр сейчас, расписание
        // сдвигаем вперёд с сохранением фазы.
        do { nextDue += intervalMs; } while (nextDue <= ts + 0.5);
        return true;
      },
    };
  }

  // Адаптив только по активному воспроизведению/эффекту. Пауза, скрытая
  // вкладка и экспорт в замеры не попадают: вызывающий код передаёт
  // active=false, и контроллер просто сбрасывает накопленные окна.
  // Восстановление достижимо: хороший кадр — интервал не хуже 1.18× цели
  // и отрисовка не дороже 0.72× цели; 2 секунды таких кадров поднимают
  // качество на ступень. Плохой — интервал хуже 1.45× или отрисовка
  // дороже 0.95× цели в течение 0.75 секунды.
  function createAdaptiveQuality(options) {
    const o = Object.assign({ minScale: 0.55, maxDegrade: 3 }, options || {});
    const state = {
      scale: 1,
      degrade: 0,
      emaIntervalRatio: 1,
      emaDrawRatio: 0,
      goodSec: 0,
      badSec: 0,
      cooldownSec: 0,
      samples: 0,
    };
    function resetQuality() {
      state.scale = 1;
      state.degrade = 0;
      state.emaIntervalRatio = 1;
      state.emaDrawRatio = 0;
      state.goodSec = 0;
      state.badSec = 0;
      state.cooldownSec = 0;
      state.samples = 0;
    }
    function resetWindows() {
      state.goodSec = 0;
      state.badSec = 0;
      state.samples = 0;
    }
    // sample: {active, intervalMs, targetMs, drawMs, dtSec}
    // возвращает true, если scale/degrade изменились
    function update(sample) {
      if (!sample || !sample.active || !(sample.targetMs > 0) ||
          !(sample.intervalMs > 0) || !(sample.dtSec > 0)) {
        resetWindows();
        return false;
      }
      const dt = Math.min(0.25, sample.dtSec);
      const intervalRatio = Math.min(3, sample.intervalMs / sample.targetMs);
      const drawRatio = Math.min(3, Math.max(0, sample.drawMs || 0) / sample.targetMs);
      if (!state.samples) {
        state.emaIntervalRatio = intervalRatio;
        state.emaDrawRatio = drawRatio;
      } else {
        state.emaIntervalRatio = state.emaIntervalRatio * 0.82 + intervalRatio * 0.18;
        state.emaDrawRatio = state.emaDrawRatio * 0.82 + drawRatio * 0.18;
      }
      state.samples++;
      if (state.cooldownSec > 0) {
        state.cooldownSec = Math.max(0, state.cooldownSec - dt);
        state.goodSec = 0;
        state.badSec = 0;
        return false;
      }
      const bad = state.emaIntervalRatio > 1.45 || state.emaDrawRatio > 0.95;
      const good = state.emaIntervalRatio < 1.18 && state.emaDrawRatio < 0.72;
      if (bad) {
        state.badSec += dt;
        state.goodSec = 0;
      } else if (good) {
        state.goodSec += dt;
        state.badSec = 0;
      } else {
        state.badSec = Math.max(0, state.badSec - dt);
        state.goodSec = Math.max(0, state.goodSec - dt * 0.5);
      }
      if (state.badSec >= 0.75) {
        state.badSec = 0;
        state.cooldownSec = 1;
        if (state.scale > o.minScale) {
          state.scale = Math.max(o.minScale, state.scale * 0.82);
          return true;
        }
        if (state.degrade < o.maxDegrade) {
          state.degrade++;
          return true;
        }
        return false;
      }
      if (state.goodSec >= 2) {
        state.goodSec = 0;
        state.cooldownSec = 0.5;
        if (state.degrade > 0) {
          state.degrade--;
          return true;
        }
        if (state.scale < 1) {
          state.scale = Math.min(1, state.scale * 1.16);
          return true;
        }
      }
      return false;
    }
    return { state, update, resetQuality, resetWindows };
  }

  return { createFrameScheduler, createAdaptiveQuality };
});

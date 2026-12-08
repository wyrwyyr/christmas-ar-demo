/**
 * Winter Starlight V15.2 (干脆快闪收尾版 · 爆发后 2.4 秒即迅速同步渐隐)
 *
 * 调整节奏：
 * - 张嘴触发爆发后，`burst_vfx.mp4` 以 1.65x 轻快速率显现；
 * - 停留时间从 5.2 秒大幅缩短至 2.4 秒，元素出来亮一下后立刻进入 0.85 秒全局同步渐隐，
 *   整体“出来 -> 闪耀 -> 一起淡出”一气呵成、毫不拖沓。
 */

const MEDIAPIPE_CDN = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
const FACE_LANDMARKER_MODEL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const MOBILE_VIEWPORT_QUERY = "(max-width: 767px)";

const STATE = {
  IDLE: "IDLE",
  PLAYING_GIFT: "PLAYING_GIFT",
  PLAYING_BURST: "PLAYING_BURST",
  UNIFIED_EXIT: "UNIFIED_EXIT",
};

const THRESHOLDS = {
  SMILE_ON: 0.36,
  JAW_ON: 0.34,
  JAW_OFF: 0.18,
  INFER_INTERVAL_MS: 50,
  FALLBACK_GIFT_MS: 9500,
  BURST_DURATION_MS: 2400, // 爆发出现后仅停留 2.4 秒，立刻进入同步渐隐
};

const DOM = {
  stageFrame: document.getElementById("stageFrame"),
  video: document.getElementById("cameraVideo"),
  canvas: document.getElementById("arCanvas"),
  liveDot: document.getElementById("liveDot"),
  perfToggle: document.getElementById("perfToggle"),
  perfDrawer: document.getElementById("perfDrawer"),
  fpsValue: document.getElementById("fpsValue"),
  hudFps: document.getElementById("hudFps"),
  hudInfer: document.getElementById("hudInfer"),
  hudParticles: document.getElementById("hudParticles"),
  hudSmile: document.getElementById("hudSmile"),
  hudJaw: document.getElementById("hudJaw"),
  hudState: document.getElementById("hudState"),
  promptText: document.getElementById("promptText"),
  startOverlay: document.getElementById("startOverlay"),
  cameraErrorMsg: document.getElementById("cameraErrorMsg"),
  hudBottom: document.getElementById("hudBottom"),
  btnStartCamera: document.getElementById("btnStartCamera"),
  btnStartDemo: document.getElementById("btnStartDemo"),
  btnSimSmile: document.getElementById("btnSimSmile"),
  btnSimBurst: document.getElementById("btnSimBurst"),
  btnReset: document.getElementById("btnReset"),
  btnToggleCamera: document.getElementById("btnToggleCamera"),
};

const ctx = DOM.canvas.getContext("2d", { alpha: false });

const giftVideo = document.createElement("video");
giftVideo.src = "./assets/gift_vfx.mp4";
giftVideo.loop = false;
giftVideo.muted = true;
giftVideo.playsInline = true;
giftVideo.preload = "auto";

const burstVideo = document.createElement("video");
burstVideo.src = "./assets/burst_vfx.mp4";
burstVideo.loop = false;
burstVideo.muted = true;
burstVideo.playsInline = true;
burstVideo.preload = "auto";
burstVideo.playbackRate = 1.65;

for (const effectVideo of [giftVideo, burstVideo]) {
  effectVideo.setAttribute("playsinline", "");
  effectVideo.setAttribute("webkit-playsinline", "");
  effectVideo.setAttribute("muted", "");
  effectVideo.setAttribute("preload", "auto");
  effectVideo.style.position = "fixed";
  effectVideo.style.width = "1px";
  effectVideo.style.height = "1px";
  effectVideo.style.opacity = "0.001";
  effectVideo.style.pointerEvents = "none";
  document.body.appendChild(effectVideo);
}

const app = {
  width: 540,
  height: 960,
  dpr: 1,
  running: false,
  paused: false,
  cameraActive: false,
  demoMode: false,
  faceLandmarker: null,
  modelLoading: false,
  lastInferTime: 0,

  smileRaw: 0,
  jawRaw: 0,
  smileSmooth: 0,
  jawSmooth: 0,
  jawArmed: true,
  simSmile: false,
  simBurst: false,

  faceCx: 0.5,
  faceCy: 0.40,
  giftReady: false,
  burstReady: false,
  giftVideoFailed: false,
  burstVideoFailed: false,

  state: STATE.IDLE,
  playStartTime: 0,
  burstStartTime: 0,
  exitProgress: 0,
  masterAlpha: 0,
  giftAlpha: 0,
  burstAlpha: 0,
  flashAlpha: 0,
  shockwaves: [],

  frameCount: 0,
  fpsLastSample: performance.now(),
  currentFps: 60,

  sprites: {},
  snowflakes: [],
  burstSparks: [],
  exitDust: [],
};

/* ==================== 1. 离屏发光精灵 ==================== */

function easeInOutSine(t) {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

function createRadialGlowSprite(size, innerColor, midColor, outerColor) {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d");
  const half = size / 2;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, innerColor);
  grad.addColorStop(0.4, midColor);
  grad.addColorStop(1, outerColor);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

function createSnowflakeSprite(size = 72) {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d");
  const half = size / 2;

  const glow = g.createRadialGradient(half, half, 0, half, half, half);
  glow.addColorStop(0, "rgba(255, 255, 255, 0.65)");
  glow.addColorStop(0.35, "rgba(205, 238, 255, 0.22)");
  glow.addColorStop(1, "rgba(255, 255, 255, 0)");
  g.fillStyle = glow;
  g.fillRect(0, 0, size, size);

  g.translate(half, half);
  g.strokeStyle = "rgba(255, 255, 255, 0.94)";
  g.lineCap = "round";
  for (let i = 0; i < 6; i++) {
    g.save();
    g.rotate((Math.PI / 3) * i);
    g.lineWidth = 2.0;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -half * 0.74);
    g.stroke();

    g.lineWidth = 1.4;
    for (const r of [0.36, 0.56]) {
      const y = -half * r;
      const len = half * (0.24 - r * 0.13);
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(-len, y - len * 0.72);
      g.moveTo(0, y);
      g.lineTo(len, y - len * 0.72);
      g.stroke();
    }
    g.restore();
  }
  return c;
}

function createStarFlareSprite(size = 128) {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d");
  const half = size / 2;

  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, "rgba(255, 255, 255, 0.92)");
  grad.addColorStop(0.24, "rgba(255, 228, 165, 0.58)");
  grad.addColorStop(0.58, "rgba(130, 224, 255, 0.15)");
  grad.addColorStop(1, "rgba(130, 224, 255, 0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);

  g.fillStyle = "rgba(255, 255, 255, 0.90)";
  g.beginPath();
  g.moveTo(half, 6);
  g.quadraticCurveTo(half, half, size - 6, half);
  g.quadraticCurveTo(half, half, half, size - 6);
  g.quadraticCurveTo(half, half, 6, half);
  g.quadraticCurveTo(half, half, half, 6);
  g.fill();
  return c;
}

function buildSprites() {
  app.sprites.snow = createSnowflakeSprite(72);
  app.sprites.sparkGold = createRadialGlowSprite(
    16,
    "rgba(255, 253, 240, 1)",
    "rgba(255, 218, 130, 0.75)",
    "rgba(235, 180, 80, 0)"
  );
  app.sprites.sparkAurora = createRadialGlowSprite(
    16,
    "rgba(235, 255, 255, 1)",
    "rgba(105, 232, 245, 0.75)",
    "rgba(60, 195, 235, 0)"
  );
  app.sprites.starFlare = createStarFlareSprite(128);
}

function initSnowPool() {
  const W = app.width;
  const H = app.height;
  app.snowflakes = Array.from({ length: 60 }, (_, i) => {
    const layer = i < 28 ? 0 : i < 48 ? 1 : 2;
    return {
      layer,
      x: Math.random() * W,
      y: -20 - Math.random() * H * 0.9,
      size: layer === 0 ? 7 + Math.random() * 6 : layer === 1 ? 15 + Math.random() * 11 : 28 + Math.random() * 16,
      vy: layer === 0 ? 38 + Math.random() * 20 : layer === 1 ? 68 + Math.random() * 30 : 104 + Math.random() * 38,
      vxBase: (Math.random() - 0.5) * 16,
      swayAmp: 12 + Math.random() * 20,
      swayFreq: 0.65 + Math.random() * 1.0,
      phase: Math.random() * Math.PI * 2,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.85,
      alpha: layer === 0 ? 0.38 + Math.random() * 0.24 : layer === 1 ? 0.72 + Math.random() * 0.20 : 0.45 + Math.random() * 0.25,
    };
  });
}

function resetSnowAboveScreen() {
  const W = app.width;
  const H = app.height;
  for (const s of app.snowflakes) {
    s.x = Math.random() * W;
    s.y = -20 - Math.random() * H * 0.7;
  }
}

/* ==================== 2. 物理微粒辅助 ==================== */

function spawnBurstMicroSparks() {
  const W = app.width;
  const H = app.height;
  const cx = W * 0.5;
  const cy = H * 0.72;

  app.burstSparks = Array.from({ length: 120 }, (_, i) => {
    const angle = (i / 120) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
    const speed = 190 + Math.random() * 360;
    return {
      x: cx + (Math.random() - 0.5) * 60,
      y: cy + (Math.random() - 0.5) * 40,
      px: cx,
      py: cy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - (70 + Math.random() * 110),
      size: 1.1 + Math.random() * 1.3,
      gold: i % 2 === 0,
      life: 1,
      phase: Math.random() * Math.PI * 2,
    };
  });
}

/* ==================== 3. 双视频状态机（快闪爆发 + 迅速同步渐隐） ==================== */

function startGiftPlayback(now) {
  syncEffectVideoReadiness();
  app.state = STATE.PLAYING_GIFT;
  app.playStartTime = now;
  app.exitProgress = 0;
  app.masterAlpha = 0.05;
  app.giftAlpha = 1;
  app.burstAlpha = 0;
  app.jawArmed = true;
  resetSnowAboveScreen();

  if (app.burstReady) {
    burstVideo.pause();
    burstVideo.currentTime = 0;
  }

  if (app.giftReady || isEffectVideoReady(giftVideo)) {
    app.giftReady = true;
    try {
      giftVideo.currentTime = 0;
      playEffectVideo(giftVideo, "giftReady", "giftVideoFailed");
    } catch (_) {}
    updatePrompt("✨ 圣诞礼遇演出中！“哇”一声张嘴，触发圣诞元素大迸发");
  } else if (app.giftVideoFailed) {
    updatePrompt("⚠️ 圣诞礼物视频无法播放，请刷新页面后重试");
  } else {
    giftVideo.load();
    updatePrompt("正在加载圣诞礼物效果…");
  }
}

function triggerBurstVideo(now) {
  if (app.state !== STATE.PLAYING_GIFT) return;
  app.state = STATE.PLAYING_BURST;
  app.burstStartTime = now;
  app.jawArmed = false;
  app.flashAlpha = 0.42;

  if (app.giftReady) giftVideo.pause();
  if (app.burstReady) {
    try {
      burstVideo.playbackRate = 1.65;
      burstVideo.currentTime = 0;
      playEffectVideo(burstVideo, "burstReady", "burstVideoFailed");
    } catch (_) {}
  }

  spawnBurstMicroSparks();
  app.shockwaves.push({
    x: app.width * 0.5,
    y: app.height * 0.72,
    radius: 14,
    targetRadius: app.width * 0.85,
    color: "135, 232, 255",
    width: 2.8,
    alpha: 0.75,
  });

  updatePrompt("💥 圣诞惊喜迸发中 · 即将同步渐隐");
}

function triggerUnifiedExit() {
  if (app.state === STATE.UNIFIED_EXIT || app.state === STATE.IDLE) return;
  const W = app.width;
  const H = app.height;
  app.exitDust = Array.from({ length: 90 }, () => ({
    x: W * (0.12 + Math.random() * 0.76),
    y: H * (0.55 + Math.random() * 0.40),
    vx: (Math.random() - 0.5) * 35 - 18,
    vy: -28 - Math.random() * 68,
    size: 1.2 + Math.random() * 1.4,
    gold: Math.random() < 0.45,
    phase: Math.random() * Math.PI * 2,
  }));

  app.state = STATE.UNIFIED_EXIT;
  app.exitProgress = 0;
  app.simSmile = false;
  app.simBurst = false;
  syncSimButtons();
  updatePrompt("✨ 演出结束 · 画面所有特效同步渐隐…");
}

function updatePrompt(text) {
  if (DOM.promptText.textContent !== text) {
    DOM.promptText.textContent = text;
  }
}

function isMobileViewport() {
  return window.matchMedia?.(MOBILE_VIEWPORT_QUERY).matches ?? false;
}

function isEffectVideoReady(video) {
  return video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0;
}

function syncEffectVideoReadiness() {
  if (!app.giftReady && isEffectVideoReady(giftVideo)) {
    app.giftReady = true;
    app.giftVideoFailed = false;
    if (app.state === STATE.PLAYING_GIFT) {
      playEffectVideo(giftVideo, "giftReady", "giftVideoFailed");
      updatePrompt("✨ 圣诞礼遇演出中！“哇”一声张嘴，触发圣诞元素大迸发");
    }
  }
  if (!app.burstReady && isEffectVideoReady(burstVideo)) {
    app.burstReady = true;
    app.burstVideoFailed = false;
    if (app.state === STATE.PLAYING_BURST) {
      playEffectVideo(burstVideo, "burstReady", "burstVideoFailed");
    }
  }
}

let mobileVideosPrimed = false;

function playEffectVideo(video, readyKey, failedKey) {
  if (!app[readyKey] || app[failedKey]) return;
  try {
    video.muted = true;
    const playPromise = video.play();
    if (playPromise?.catch) {
      playPromise.catch(() => {
        updatePrompt("👆 轻触屏幕任意位置，即可激活圣诞特效视频");
      });
    }
  } catch (_) {
    updatePrompt("👆 轻触屏幕任意位置，即可激活圣诞特效视频");
  }
}

function primeMobileEffectVideos() {
  if (mobileVideosPrimed) return;
  mobileVideosPrimed = true;

  // 必须在用户点击手势的同步栈内（await 之前）预热静音视频，
  // 且不能调用 video.load()，才能通过 iOS Safari / 微信内置浏览器的播放限制。
  for (const video of [giftVideo, burstVideo]) {
    try {
      video.muted = true;
      const playPromise = video.play();
      if (playPromise?.then) {
        playPromise
          .then(() => {
            if (app.state === STATE.IDLE) {
              video.pause();
              video.currentTime = 0;
            }
          })
          .catch(() => {
            mobileVideosPrimed = false;
          });
      }
    } catch (_) {
      mobileVideosPrimed = false;
    }
  }
}

function updateInteractionState(dt, now) {
  const effectiveSmile = app.simSmile ? 0.85 : app.smileRaw;
  const effectiveJaw = app.simBurst ? 0.82 : app.jawRaw;

  app.smileSmooth += (effectiveSmile - app.smileSmooth) * Math.min(1, dt * 10);
  app.jawSmooth += (effectiveJaw - app.jawSmooth) * Math.min(1, dt * 12);
  app.flashAlpha = Math.max(0, app.flashAlpha - dt * 2.5);

  if (app.jawSmooth < THRESHOLDS.JAW_OFF && !app.simBurst) {
    app.jawArmed = true;
  }

  if (app.state === STATE.IDLE) {
    app.masterAlpha = 0;
    app.giftAlpha = 0;
    app.burstAlpha = 0;
    if (app.smileSmooth >= THRESHOLDS.SMILE_ON) {
      startGiftPlayback(now);
    }
  } else if (app.state === STATE.PLAYING_GIFT) {
    app.masterAlpha = Math.min(1, app.masterAlpha + dt * 2.8);
    app.giftAlpha = Math.min(1, app.giftAlpha + dt * 5.0);
    app.burstAlpha = Math.max(0, app.burstAlpha - dt * 5.0);

    if (app.jawArmed && app.jawSmooth >= THRESHOLDS.JAW_ON) {
      triggerBurstVideo(now);
      return;
    }

    const giftEnded =
      app.giftReady &&
      (giftVideo.ended || (giftVideo.duration > 0.5 && giftVideo.currentTime >= giftVideo.duration - 0.12));
    const fallbackEnded = !app.giftReady && now - app.playStartTime >= THRESHOLDS.FALLBACK_GIFT_MS;
    if (giftEnded || fallbackEnded) {
      triggerUnifiedExit();
    }
  } else if (app.state === STATE.PLAYING_BURST) {
    app.masterAlpha = Math.min(1, app.masterAlpha + dt * 2.5);
    app.giftAlpha = Math.max(0, app.giftAlpha - dt * 7.0);
    app.burstAlpha = Math.min(1, app.burstAlpha + dt * 7.0);

    const elapsedBurst = now - app.burstStartTime;
    const burstEnded = app.burstReady && burstVideo.ended;
    if (elapsedBurst >= THRESHOLDS.BURST_DURATION_MS || burstEnded) {
      triggerUnifiedExit();
    }
  } else if (app.state === STATE.UNIFIED_EXIT) {
    // 0.85 秒干脆同步渐隐，不拖泥带水
    app.exitProgress = Math.min(1, app.exitProgress + dt * 1.18);
    const fade = 1 - easeInOutSine(app.exitProgress);
    app.masterAlpha = fade;

    if (app.exitProgress >= 1) {
      app.state = STATE.IDLE;
      app.masterAlpha = 0;
      app.giftAlpha = 0;
      app.burstAlpha = 0;
      app.exitDust = [];
      if (app.giftReady) {
        giftVideo.pause();
        giftVideo.currentTime = 0;
      }
      if (app.burstReady) {
        burstVideo.pause();
        burstVideo.currentTime = 0;
      }
      updatePrompt("😊 对着镜头微笑，触发完整圣诞特效演出");
    }
  }
}

/* ==================== 4. 物理更新 ==================== */

function updatePhysics(dt, timeSec) {
  const W = app.width;
  const H = app.height;
  const burstWind = app.state === STATE.PLAYING_BURST ? 1.6 : 1.0;

  if (app.state !== STATE.IDLE) {
    const exitLiftY = app.state === STATE.UNIFIED_EXIT ? -60 * app.exitProgress : 0;
    const exitDriftX = app.state === STATE.UNIFIED_EXIT ? -32 * app.exitProgress : 0;

    for (const s of app.snowflakes) {
      s.y += (s.vy * burstWind + exitLiftY) * dt;
      s.x += (s.vxBase + Math.sin(timeSec * s.swayFreq + s.phase) * s.swayAmp + exitDriftX) * dt * burstWind;
      s.rot += s.rotSpeed * dt;
      if (app.state !== STATE.UNIFIED_EXIT) {
        if (s.y > H + s.size) {
          s.y = -s.size;
          s.x = Math.random() * W;
        }
        if (s.x < -s.size) s.x = W + s.size;
        if (s.x > W + s.size) s.x = -s.size;
      }
    }
  }

  for (let i = app.burstSparks.length - 1; i >= 0; i--) {
    const sp = app.burstSparks[i];
    sp.px = sp.x;
    sp.py = sp.y;
    sp.vx *= Math.pow(0.95, dt * 60);
    sp.vy = (sp.vy + 65 * dt) * Math.pow(0.95, dt * 60);
    sp.x += sp.vx * dt;
    sp.y += sp.vy * dt;
    sp.life -= dt * 1.1;
    if (sp.life <= 0) app.burstSparks.splice(i, 1);
  }

  if (app.state === STATE.UNIFIED_EXIT) {
    for (const d of app.exitDust) {
      d.x += d.vx * dt;
      d.y += d.vy * dt;
    }
  }

  for (let i = app.shockwaves.length - 1; i >= 0; i--) {
    const sw = app.shockwaves[i];
    sw.radius += (sw.targetRadius - sw.radius) * Math.min(1, dt * 7.2);
    sw.alpha -= dt * 1.8;
    if (sw.alpha <= 0.01) app.shockwaves.splice(i, 1);
  }
}

/* ==================== 5. 渲染管线 ==================== */

function drawBackgroundAndAurora() {
  const W = app.width;
  const H = app.height;

  if (app.cameraActive && DOM.video.readyState >= 2) {
    const vw = DOM.video.videoWidth || 720;
    const vh = DOM.video.videoHeight || 1280;
    const videoRatio = vw / vh;
    const canvasRatio = W / H;
    let drawW, drawH, offsetX, offsetY;

    // 桌面端与移动端统一采用 100% 满屏 cover 裁切，消除上下留黑/留白空隙
    if (videoRatio > canvasRatio) {
      drawH = H;
      drawW = H * videoRatio;
      offsetX = (W - drawW) * 0.5;
      offsetY = 0;
    } else {
      drawW = W;
      drawH = W / videoRatio;
      offsetX = 0;
      offsetY = (H - drawH) * 0.5;
    }

    ctx.save();
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(DOM.video, offsetX, offsetY, drawW, drawH);
    ctx.restore();
  } else {
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, "#121f45");
    bgGrad.addColorStop(0.46, "#1f3266");
    bgGrad.addColorStop(1, "#0d1633");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);
  }

  if (app.masterAlpha > 0.005) {
    const a = app.masterAlpha;

    const edgeVig = ctx.createRadialGradient(W * 0.5, H * 0.42, W * 0.36, W * 0.5, H * 0.46, H * 0.76);
    edgeVig.addColorStop(0, "rgba(18, 35, 78, 0)");
    edgeVig.addColorStop(0.75, `rgba(18, 35, 78, ${0.10 * a})`);
    edgeVig.addColorStop(1, `rgba(12, 24, 58, ${0.32 * a})`);
    ctx.fillStyle = edgeVig;
    ctx.fillRect(0, 0, W, H);

    const botContrast = ctx.createLinearGradient(0, H * 0.55, 0, H);
    botContrast.addColorStop(0, "rgba(12, 26, 62, 0)");
    botContrast.addColorStop(1, `rgba(12, 26, 62, ${0.22 * a})`);
    ctx.fillStyle = botContrast;
    ctx.fillRect(0, H * 0.55, W, H * 0.45);
  }
}

function drawDualVideoLayers() {
  syncEffectVideoReadiness();
  const W = app.width;
  const H = app.height;

  const drawVideoScreen = (vid, alpha) => {
    if (alpha <= 0.005 || vid.readyState < 2) return;
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = alpha * app.masterAlpha;
    if ("filter" in ctx) {
      ctx.filter = "brightness(0.94) contrast(1.16) saturate(1.32)";
    }
    if (app.state === STATE.UNIFIED_EXIT) {
      const lift = app.exitProgress * 18;
      const sc = 1 + app.exitProgress * 0.035;
      ctx.translate(W * 0.5, H * 0.5 - lift);
      ctx.scale(sc, sc);
      ctx.drawImage(vid, -W * 0.5, -H * 0.5, W, H);
    } else {
      ctx.drawImage(vid, 0, 0, W, H);
    }
    ctx.restore();
  };

  if (app.giftReady || isEffectVideoReady(giftVideo)) drawVideoScreen(giftVideo, app.giftAlpha);
  if (app.burstReady || isEffectVideoReady(burstVideo)) drawVideoScreen(burstVideo, app.burstAlpha);
}

function drawSparksAndSnow(timeSec) {
  if (app.masterAlpha <= 0.005 && app.shockwaves.length === 0) return;
  const W = app.width;
  const H = app.height;
  const fCx = W * app.faceCx;
  const fCy = H * app.faceCy;

  ctx.save();
  ctx.globalCompositeOperation = "lighter";

  for (const sw of app.shockwaves) {
    ctx.beginPath();
    ctx.arc(sw.x, sw.y, Math.max(1, sw.radius), 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(${sw.color}, ${sw.alpha})`;
    ctx.lineWidth = sw.width;
    ctx.stroke();
  }

  if (app.flashAlpha > 0.01) {
    const fSize = W * 0.46 * (1.1 + (1 - app.flashAlpha) * 0.35);
    ctx.globalAlpha = app.flashAlpha;
    ctx.drawImage(app.sprites.starFlare, W * 0.5 - fSize * 0.5, H * 0.72 - fSize * 0.5, fSize, fSize);
  }

  if (app.burstSparks.length > 0) {
    ctx.lineCap = "round";
    for (const sp of app.burstSparks) {
      const a = Math.max(0, sp.life) * app.masterAlpha;
      ctx.strokeStyle = sp.gold
        ? `rgba(255, 228, 160, ${0.60 * a})`
        : `rgba(145, 236, 255, ${0.60 * a})`;
      ctx.lineWidth = sp.size * 0.75;
      ctx.beginPath();
      ctx.moveTo(sp.px, sp.py);
      ctx.lineTo(sp.x, sp.y);
      ctx.stroke();

      const img = sp.gold ? app.sprites.sparkGold : app.sprites.sparkAurora;
      const sz = sp.size * 1.9;
      ctx.globalAlpha = a;
      ctx.drawImage(img, sp.x - sz, sp.y - sz, sz * 2, sz * 2);
    }
  }

  if (app.state === STATE.UNIFIED_EXIT && app.masterAlpha > 0.005) {
    for (const d of app.exitDust) {
      const sp = d.gold ? app.sprites.sparkGold : app.sprites.sparkAurora;
      const twinkle = 0.6 + 0.4 * Math.sin(timeSec * 9 + d.phase);
      const sz = d.size * 1.9;
      ctx.globalAlpha = app.masterAlpha * twinkle;
      ctx.drawImage(sp, d.x - sz, d.y - sz, sz * 2, sz * 2);
    }
  }

  if (app.masterAlpha > 0.005) {
    for (const s of app.snowflakes) {
      if (s.y < -s.size || s.y > H + s.size) continue;
      const distFace = Math.hypot((s.x - fCx) / (W * 0.24), (s.y - fCy) / (H * 0.17));
      const faceFade = distFace < 1.0 ? 0.22 + 0.78 * distFace : 1.0;
      ctx.save();
      ctx.globalAlpha = s.alpha * faceFade * app.masterAlpha;
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);
      ctx.drawImage(app.sprites.snow, -s.size * 0.5, -s.size * 0.5, s.size, s.size);
      ctx.restore();
    }
  }

  ctx.restore();
}

function render(now) {
  if (!app.running) return;
  requestAnimationFrame(render);
  if (app.paused) return;

  const dt = Math.min(0.05, (now - (app.lastFrameTime || now)) / 1000);
  app.lastFrameTime = now;
  const timeSec = now / 1000;

  if (app.cameraActive && app.faceLandmarker && DOM.video.readyState >= 2) {
    if (now - app.lastInferTime >= THRESHOLDS.INFER_INTERVAL_MS) {
      app.lastInferTime = now;
      runFaceInference(now);
    }
  }

  updateInteractionState(dt, now);
  updatePhysics(dt, timeSec);

  drawBackgroundAndAurora();
  drawDualVideoLayers();
  drawSparksAndSnow(timeSec);

  app.frameCount++;
  // 手机端用更长的采样窗口，避免状态栏因短时抖动频繁跳数；
  // 计算方式不变，桌面端仍使用原来的 400ms 窗口。
  const fpsSampleWindow = isMobileViewport() ? 1000 : 400;
  if (now - app.fpsLastSample >= fpsSampleWindow) {
    app.currentFps = Math.round((app.frameCount * 1000) / (now - app.fpsLastSample));
    app.frameCount = 0;
    app.fpsLastSample = now;
    updateHud();
  }
}

function updateHud() {
  const activeCount =
    app.state === STATE.IDLE
      ? 0
      : app.snowflakes.length +
        app.burstSparks.length +
        (app.state === STATE.UNIFIED_EXIT ? app.exitDust.length : 0);

  DOM.fpsValue.textContent = `${app.currentFps} FPS`;
  DOM.hudFps.textContent = `${app.currentFps} FPS`;
  DOM.hudInfer.textContent = app.cameraActive ? "20 Hz" : "SIM";
  DOM.hudParticles.textContent = String(activeCount);
  DOM.hudSmile.textContent = app.smileSmooth.toFixed(2);
  DOM.hudJaw.textContent = app.jawSmooth.toFixed(2);
  DOM.hudState.textContent = app.state;
}

/* ==================== 6. MediaPipe 接入与事件 ==================== */

async function ensureFaceLandmarker() {
  if (app.faceLandmarker || app.modelLoading) return;
  app.modelLoading = true;
  updatePrompt("正在加载轻量级人脸表情模型 (首次约 2-4 秒)...");
  try {
    const vision = await import(MEDIAPIPE_CDN);
    const filesetResolver = await vision.FilesetResolver.forVisionTasks(`${MEDIAPIPE_CDN}/wasm`);
    app.faceLandmarker = await vision.FaceLandmarker.createFromOptions(filesetResolver, {
      baseOptions: {
        modelAssetPath: FACE_LANDMARKER_MODEL,
        delegate: "GPU",
      },
      outputFaceBlendshapes: true,
      runningMode: "VIDEO",
      numFaces: 1,
    });
    updatePrompt("😊 摄像头就绪！对着镜头微笑，触发完整圣诞特效演出");
  } catch (err) {
    console.error("MediaPipe 加载失败:", err);
    updatePrompt("模型加载受限，可点击下方「模拟微笑」体验");
  } finally {
    app.modelLoading = false;
  }
}

function runFaceInference(now) {
  try {
    const res = app.faceLandmarker.detectForVideo(DOM.video, now);
    if (res.faceBlendshapes && res.faceBlendshapes.length > 0) {
      const cats = res.faceBlendshapes[0].categories;
      let smileL = 0;
      let smileR = 0;
      let jaw = 0;
      for (const c of cats) {
        if (c.categoryName === "mouthSmileLeft") smileL = c.score;
        else if (c.categoryName === "mouthSmileRight") smileR = c.score;
        else if (c.categoryName === "jawOpen") jaw = c.score;
      }
      app.smileRaw = (smileL + smileR) * 0.5;
      app.jawRaw = jaw;
    } else {
      app.smileRaw = 0;
      app.jawRaw = 0;
    }

    if (res.faceLandmarks && res.faceLandmarks.length > 0) {
      const nose = res.faceLandmarks[0][1];
      if (nose) {
        app.faceCx = 1 - nose.x;
        app.faceCy = nose.y;
      }
    }
  } catch (err) {
    console.warn("单帧推理跳过:", err);
  }
}

function resizeCanvas() {
  const rect = DOM.stageFrame.getBoundingClientRect();
  app.dpr = Math.min(window.devicePixelRatio || 1, 2);
  app.width = Math.max(320, Math.round(rect.width));
  app.height = Math.max(568, Math.round(rect.height));
  DOM.canvas.width = Math.round(app.width * app.dpr);
  DOM.canvas.height = Math.round(app.height * app.dpr);
  ctx.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
  initSnowPool();
}

async function startCameraExperience() {
  DOM.cameraErrorMsg.textContent = "";
  // 同步手势栈内第一时间解锁特效视频
  primeMobileEffectVideos();
  try {
    const videoConstraints = isMobileViewport()
      ? { facingMode: "user", width: { ideal: 960 }, height: { ideal: 1280 } }
      : { facingMode: "user", width: { ideal: 720 }, height: { ideal: 1280 } };
    const stream = await navigator.mediaDevices.getUserMedia({
      video: videoConstraints,
      audio: false,
    });
    DOM.video.srcObject = stream;
    await DOM.video.play();

    app.cameraActive = true;
    app.demoMode = false;
    app.simSmile = false;
    app.simBurst = false;
    app.state = STATE.IDLE;
    app.masterAlpha = 0;
    app.giftAlpha = 0;
    app.burstAlpha = 0;

    DOM.liveDot.classList.remove("active");
    DOM.liveDot.classList.add("camera");
    DOM.startOverlay.classList.add("hidden");
    DOM.hudBottom.classList.remove("hidden");
    DOM.btnToggleCamera.textContent = "关闭摄像头";
    syncSimButtons();

    await ensureFaceLandmarker();
  } catch (err) {
    console.error("摄像头开启失败:", err);
    DOM.cameraErrorMsg.textContent = "无法访问摄像头，请先点击「无摄像头 · 模拟模式」体验！";
  }
}

function stopCamera() {
  const stream = DOM.video.srcObject;
  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
    DOM.video.srcObject = null;
  }
  app.cameraActive = false;
  DOM.liveDot.classList.remove("camera");
  DOM.liveDot.classList.add("active");
  DOM.btnToggleCamera.textContent = "开启摄像头";
}

function startDemoExperience() {
  primeMobileEffectVideos();
  stopCamera();
  app.demoMode = true;
  app.simSmile = true;
  app.simBurst = false;
  DOM.startOverlay.classList.add("hidden");
  DOM.hudBottom.classList.remove("hidden");
  syncSimButtons();
  startGiftPlayback(performance.now());
}

function syncSimButtons() {
  DOM.btnSimSmile.classList.toggle("active", app.simSmile);
  DOM.btnSimBurst.classList.toggle("active", app.simBurst);
}

function bindEvents() {
  window.addEventListener("resize", resizeCanvas);

  document.addEventListener("visibilitychange", () => {
    app.paused = document.hidden;
    if (app.paused) {
      if (app.giftReady) giftVideo.pause();
      if (app.burstReady) burstVideo.pause();
    } else {
      app.lastFrameTime = performance.now();
      if (app.state === STATE.PLAYING_GIFT) playEffectVideo(giftVideo, "giftReady", "giftVideoFailed");
      if (app.state === STATE.PLAYING_BURST) playEffectVideo(burstVideo, "burstReady", "burstVideoFailed");
    }
  });

  const markGiftReady = () => {
    app.giftReady = true;
    app.giftVideoFailed = false;
    if (app.state === STATE.PLAYING_GIFT) {
      giftVideo.currentTime = 0;
      playEffectVideo(giftVideo, "giftReady", "giftVideoFailed");
      updatePrompt("✨ 圣诞礼遇演出中！“哇”一声张嘴，触发圣诞元素大迸发");
    }
  };
  const markBurstReady = () => {
    app.burstReady = true;
    app.burstVideoFailed = false;
    if (app.state === STATE.PLAYING_BURST) {
      burstVideo.currentTime = 0;
      playEffectVideo(burstVideo, "burstReady", "burstVideoFailed");
    }
  };

  giftVideo.addEventListener("loadeddata", markGiftReady);
  giftVideo.addEventListener("canplay", markGiftReady);
  giftVideo.addEventListener("error", () => {
    app.giftVideoFailed = true;
  });
  burstVideo.addEventListener("loadeddata", markBurstReady);
  burstVideo.addEventListener("canplay", markBurstReady);
  burstVideo.addEventListener("error", () => {
    app.burstVideoFailed = true;
  });

  // 兼容缓存命中或 loadeddata 早于事件绑定的情况。
  if (giftVideo.readyState >= 2) markGiftReady();
  if (burstVideo.readyState >= 2) markBurstReady();
  giftVideo.load();
  burstVideo.load();

  giftVideo.addEventListener("ended", () => {
    if (app.state === STATE.PLAYING_GIFT) triggerUnifiedExit();
  });
  burstVideo.addEventListener("ended", () => {
    if (app.state === STATE.PLAYING_BURST) triggerUnifiedExit();
  });

  DOM.stageFrame.addEventListener("pointerdown", () => {
    primeMobileEffectVideos();
    if (app.state === STATE.PLAYING_GIFT && giftVideo.paused) {
      playEffectVideo(giftVideo, "giftReady", "giftVideoFailed");
    } else if (app.state === STATE.PLAYING_BURST && burstVideo.paused) {
      playEffectVideo(burstVideo, "burstReady", "burstVideoFailed");
    }
  });

  DOM.perfToggle.addEventListener("click", () => {
    DOM.perfDrawer.classList.toggle("hidden");
  });

  DOM.btnStartCamera.addEventListener("click", startCameraExperience);
  DOM.btnStartDemo.addEventListener("click", startDemoExperience);

  DOM.btnSimSmile.addEventListener("click", () => {
    if (app.state === STATE.IDLE || app.state === STATE.UNIFIED_EXIT) {
      app.simSmile = true;
      startGiftPlayback(performance.now());
    } else {
      app.simSmile = false;
      triggerUnifiedExit();
    }
    syncSimButtons();
  });

  DOM.btnSimBurst.addEventListener("click", () => {
    if (app.state === STATE.IDLE) {
      app.simSmile = true;
      startGiftPlayback(performance.now());
    }
    app.simBurst = true;
    app.jawArmed = true;
    syncSimButtons();
  });

  DOM.btnReset.addEventListener("click", () => {
    app.simSmile = false;
    app.simBurst = false;
    app.state = STATE.IDLE;
    app.masterAlpha = 0;
    app.giftAlpha = 0;
    app.burstAlpha = 0;
    app.burstSparks = [];
    app.exitDust = [];
    if (app.giftReady) {
      giftVideo.pause();
      giftVideo.currentTime = 0;
    }
    if (app.burstReady) {
      burstVideo.pause();
      burstVideo.currentTime = 0;
    }
    syncSimButtons();
    updatePrompt("😊 对着镜头微笑，触发完整圣诞特效演出");
  });

  DOM.btnToggleCamera.addEventListener("click", () => {
    if (app.cameraActive) startDemoExperience();
    else startCameraExperience();
  });
}

function bootstrap() {
  buildSprites();
  resizeCanvas();
  bindEvents();
  app.running = true;
  app.lastFrameTime = performance.now();
  requestAnimationFrame(render);
}

bootstrap();
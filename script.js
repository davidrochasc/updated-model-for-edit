// v4: refined black→image crossfade on transition + masked fade-in, no stray text
const $ = (s)=>document.querySelector(s);
const canvas = $("#stage");
const ctx = canvas.getContext("2d");
const W = canvas.width, H = canvas.height;

const form = $("#controlsForm");
const btnStop = $("#btnStop");
const aDownload = $("#downloadLink");

const inputCity = $("#cityInput");
const inputSpeed = $("#speedInput");
const inputLift = $("#liftSec");
const inputHoldWhite = $("#holdWhite");
const inputMaskSlide = $("#maskSlide");
const inputTrans = $("#transitionSec");
const inputTotal = $("#totalSec");
const inputFinalFade = $("#finalFade");
const inputFiles = $("#fileInput");
const recordToggle = $("#recordToggle");

let imgs = [];
let startTime = 0;
let rafId = null;
let recorder = null;
let recordedChunks = [];

// Ease
const easeOutCubic = t => 1 - Math.pow(1 - t, 3);

// Helpers
function drawImageCover(img, alpha=1) {
  if (!img) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const iw = img.width, ih = img.height;
  const s = Math.max(W/iw, H/ih);
  const dw = iw*s, dh = ih*s;
  const dx = (W - dw)/2, dy = (H - dh)/2;
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
}

function measureTextBox(text, maxWidthRatio=0.9, base=180) {
  let fontSize = base;
  ctx.save();
  ctx.font = `900 ${fontSize}px system-ui, Arial`;
  let w = ctx.measureText(text).width;
  const limit = W * maxWidthRatio;
  while (w > limit && fontSize > 40) {
    fontSize -= 4;
    ctx.font = `900 ${fontSize}px system-ui, Arial`;
    w = ctx.measureText(text).width;
  }
  ctx.restore();
  const h = fontSize * 0.95;
  return { fontSize, w, h };
}

function drawText(text, y, color="#fff", alpha=1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const { fontSize } = measureTextBox(text);
  ctx.font = `900 ${fontSize}px system-ui, Arial`;
  ctx.fillStyle = color;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(text, W/2, y);
  ctx.restore();
}

// Center-out reveal + global black fade
function revealCenterFade(progress, baseRect, globalFade=1) {
  // draw semi-transparent black overlay that thins out with progress,
  // plus a stronger hold near the edges that opens from the center rectangle.
  ctx.save();
  // global crossfade of black
  ctx.globalAlpha = Math.max(0, Math.min(1, globalFade));
  ctx.fillStyle = "#000";
  ctx.fillRect(0,0,W,H);
  ctx.restore();

  // Now punch a growing window to accelerate the reveal from the text area
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  const w = baseRect.w + (W - baseRect.w) * progress;
  const h = baseRect.h + (H - baseRect.h) * progress;
  const x = (W - w)/2, y = (H - h)/2;
  const r = Math.min(24, Math.min(w,h)/20);
  ctx.beginPath();
  ctx.moveTo(x+r, y);
  ctx.lineTo(x+w-r, y);
  ctx.quadraticCurveTo(x+w, y, x+w, y+r);
  ctx.lineTo(x+w, y+h-r);
  ctx.quadraticCurveTo(x+w, y+h, x+w-r, y+h);
  ctx.lineTo(x+r, y+h);
  ctx.quadraticCurveTo(x, y+h, x, y+h-r);
  ctx.lineTo(x, y+r);
  ctx.quadraticCurveTo(x, y, x+r, y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// Recording
function startRecording(totalSec, fps=30) {
  if (!recordToggle.checked) return;
  const stream = canvas.captureStream(fps);
  const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9") ? "video/webm;codecs=vp9" :
               (MediaRecorder.isTypeSupported("video/webm;codecs=vp8") ? "video/webm;codecs=vp8" : "video/webm");
  recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
  recordedChunks = [];
  recorder.ondataavailable = e => { if (e.data?.size) recordedChunks.push(e.data); };
  recorder.onstop = () => {
    const blob = new Blob(recordedChunks, { type: recorder.mimeType || "video/webm" });
    const url = URL.createObjectURL(blob);
    aDownload.href = url;
    aDownload.classList.remove("hidden");
  };
  recorder.start();
  setTimeout(() => { if (recorder && recorder.state !== "inactive") recorder.stop(); }, totalSec*1000 + 800);
}
const stopRecording = () => { if (recorder && recorder.state !== "inactive") recorder.stop(); };

// Render
function render(p, now) {
  const { text, speedMs, liftSec, holdWhite, maskSlide, transitionSec, totalSec, finalFade } = p;
  const t = (now - startTime) / 1000;
  const tLiftEnd = liftSec;
  const tWhiteEnd = tLiftEnd + holdWhite;
  const tMaskEnd = tWhiteEnd + maskSlide;
  const tTransEnd = tMaskEnd + transitionSec;
  const tFadeStart = Math.max(totalSec - finalFade, tTransEnd);
  const tEnd = totalSec;

  // current image
  const frameIdx = Math.floor((now - startTime) / speedMs) % Math.max(imgs.length, 1);
  const img = imgs[frameIdx];

  // base black
  ctx.fillStyle = "#000";
  ctx.fillRect(0,0,W,H);

  // 1) Lift-in + 2) Hold white
  if (t <= tLiftEnd) {
    const pLift = easeOutCubic(Math.min(1, t / Math.max(0.001, liftSec)));
    const y = H * (1 - 0.5 * pLift);
    drawText(text, y, "#fff", 1);
  } else if (t <= tWhiteEnd) {
    drawText(text, H/2, "#fff", 1);
  }
  // 3) Masked slideshow with fade-in of the imagery inside the text (first 200ms)
  else if (t <= tMaskEnd) {
    if (img) {
      const pMask = (t - tWhiteEnd) / Math.max(0.001, maskSlide);
      const alphaIn = Math.min(1, pMask / 0.2); // 0.2s fade-in
      drawImageCover(img, alphaIn);
      ctx.globalCompositeOperation = "destination-in";
      drawText(text, H/2, "#fff", 1); // mask text
      ctx.globalCompositeOperation = "source-over";
    }
  }
  // 4) Transition: black→image crossfade + center-out reveal starting from text box
  else if (t <= tTransEnd) {
    const pr = (t - tMaskEnd) / Math.max(0.001, transitionSec); // 0..1
    if (img) drawImageCover(img, 1);
    const m = measureTextBox(text);
    // Global black crossfade (black opacity goes from 1 → 0)
    revealCenterFade(pr, { w: m.w, h: m.h }, 1 - pr);
  }
  // 5) Fullscreen slideshow
  else if (t < tFadeStart) {
    if (img) drawImageCover(img, 1);
  }
  // 6) Final fade to black
  else if (t <= tEnd) {
    if (img) drawImageCover(img, 1);
    const fp = (t - tFadeStart) / Math.max(0.001, (tEnd - tFadeStart));
    ctx.fillStyle = `rgba(0,0,0,${Math.min(1, fp)})`;
    ctx.fillRect(0,0,W,H);
  }

  if (t < tEnd) {
    rafId = requestAnimationFrame(ts => render(p, ts));
  } else {
    stopRecording();
  }
}

// Boot
async function filesToBitmaps(files) {
  const arr = Array.from(files || []);
  return Promise.all(arr.map(async f => {
    const url = URL.createObjectURL(f);
    const bmp = await createImageBitmap(await (await fetch(url)).blob());
    return bmp;
  }));
}

form.addEventListener("submit", async (e)=>{
  e.preventDefault();
  cancelAnimationFrame(rafId);
  stopRecording();
  aDownload.classList.add("hidden");
  ctx.fillStyle = "#000"; ctx.fillRect(0,0,W,H);

  if (!inputFiles.files.length) return alert("Seleciona fotos primeiro.");
  imgs = await filesToBitmaps(inputFiles.files);

  const params = {
    text: inputCity.value.trim() || "Cidade",
    speedMs: Math.max(10, parseInt(inputSpeed.value,10) || 100),
    liftSec: Math.max(0.2, parseFloat(inputLift.value) || 1.0),
    holdWhite: Math.max(0.1, parseFloat(inputHoldWhite.value) || 0.5),
    maskSlide: Math.max(0.5, parseFloat(inputMaskSlide.value) || 1.0),
    transitionSec: Math.max(0.3, parseFloat(inputTrans.value) || 0.8),
    totalSec: Math.max(5, parseFloat(inputTotalSec.value) || 10),
    finalFade: Math.max(0.3, parseFloat(inputFinalFade.value) || 1.2),
  };

  startTime = performance.now();
  if (recordToggle.checked) startRecording(params.totalSec, 30);
  rafId = requestAnimationFrame(ts => render(params, ts));
});

btnStop.addEventListener("click", ()=>{
  stopRecording();
  cancelAnimationFrame(rafId);
});

// initial black
ctx.fillStyle = "#000"; ctx.fillRect(0,0,W,H);
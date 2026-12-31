import { fitTransform, screenToImage, isInsideImage, stampRadius, findNearbyStamp, isClearTap, nextStampNumber, SIZE_LEVELS } from "./core.js";
import { loadWorkspace, saveWorkspace, clearWorkspace } from "./storage.js";
import { createCountSpeech, loadSpeechSettings, saveSpeechSettings } from "./speech.js";
import { createPhotoReview } from "./photo-review.js";

const $ = (selector) => document.querySelector(selector);
const canvas = $("#canvas");
const ctx = canvas.getContext("2d");
const workspace = $("#workspace");
const DEFAULT_STAMP_TYPE = "number";

const initialState = () => ({
  image: null,
  imageBlob: null,
  imageName: "",
  stamps: [],
  redo: [],
  countMode: false,
  stampType: DEFAULT_STAMP_TYPE,
  sizeLevel: 3,
  color: "#ff3b30",
  zoom: 1,
  panX: 0,
  panY: 0,
  pendingPoint: null,
});
const state = initialState();
const speechSettings = loadSpeechSettings();
const countSpeech = createCountSpeech(updateSpeechUI);
const photoReview = createPhotoReview(setImage, showToast);

const pointers = new Map();
let pinchStart = null;
let multiTouchGesture = false;
let saveTimer = null;
let pendingSave = Promise.resolve();
let clearingWorkspace = false;
let workspaceRevision = 0;
let toastTimer = null;

function currentTransform() {
  if (!state.image) return { scale: 1, x: 0, y: 0 };
  return fitTransform(canvas.clientWidth, canvas.clientHeight, state.image.naturalWidth, state.image.naturalHeight, state.zoom, state.panX, state.panY);
}

function resizeCanvas() {
  const ratio = Math.min(window.devicePixelRatio || 1, 3);
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width * ratio));
  const height = Math.max(1, Math.round(rect.height * ratio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  render();
}

function drawStamp(context, stamp, scale = 1, exportMode = false) {
  const radius = stamp.radius * scale;
  const x = stamp.x * scale;
  const y = stamp.y * scale;
  context.save();
  context.translate(x, y);
  context.lineJoin = "round";
  context.lineCap = "round";
  context.shadowColor = "rgba(0,0,0,.55)";
  context.shadowBlur = exportMode ? Math.max(2, radius * .16) : Math.max(1, radius * .12);
  context.strokeStyle = stamp.color;
  context.fillStyle = stamp.color;
  if (stamp.type === "dot") {
    context.beginPath(); context.arc(0, 0, radius * .62, 0, Math.PI * 2); context.fill();
    context.strokeStyle = contrastingColor(stamp.color);
    context.lineWidth = Math.max(1.5 / scale, radius * .11);
    context.stroke();
  } else if (stamp.type === "number") {
    context.beginPath(); context.arc(0, 0, radius, 0, Math.PI * 2);
    context.fillStyle = "rgba(10,12,14,.72)"; context.fill();
    context.strokeStyle = stamp.color; context.lineWidth = Math.max(2 / scale, radius * .16); context.stroke();
    const digits = String(stamp.number).length;
    const fontSize = radius * (digits <= 2 ? 1.05 : digits === 3 ? .78 : Math.max(.48, 2.5 / digits));
    context.shadowBlur = 0;
    context.fillStyle = stamp.color;
    context.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
    context.textAlign = "center"; context.textBaseline = "middle";
    context.fillText(String(stamp.number), 0, radius * .04);
  } else {
    context.lineWidth = Math.max(2 / scale, radius * .18);
    context.beginPath(); context.arc(0, 0, radius, 0, Math.PI * 2); context.stroke();
    context.beginPath(); context.arc(0, 0, radius * .42, 0, Math.PI * 2); context.fill();
    context.strokeStyle = contrastingColor(stamp.color);
    context.lineWidth = Math.max(1.2 / scale, radius * .08); context.stroke();
  }
  context.restore();
}

function contrastingColor(color) {
  return ["#111111", "#0b0d0f"].includes(color.toLowerCase()) ? "#ffffff" : "rgba(5,7,9,.9)";
}

function render() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  ctx.clearRect(0, 0, width, height);
  if (!state.image) return;
  const transform = currentTransform();
  ctx.save();
  ctx.translate(transform.x, transform.y);
  ctx.scale(transform.scale, transform.scale);
  ctx.drawImage(state.image, 0, 0);
  for (const stamp of state.stamps) drawStamp(ctx, stamp);
  ctx.restore();
}

function updateUI() {
  const hasImage = Boolean(state.image);
  $("#countValue").textContent = state.stamps.length.toLocaleString("ja-JP");
  $("#emptyState").hidden = hasImage;
  $("#newCountButton").hidden = !hasImage;
  $("#saveButton").disabled = !hasImage;
  $("#modeButton").disabled = !hasImage;
  $("#undoButton").disabled = !state.stamps.length;
  $("#redoButton").disabled = !state.redo.length;
  $("#clearButton").disabled = !state.stamps.length;
  $("#modeButton").classList.toggle("on", state.countMode);
  $("#modeButton").classList.toggle("off", !state.countMode);
  $("#modeButton").setAttribute("aria-pressed", String(state.countMode));
  $("#modeLabel").textContent = state.countMode ? "COUNT ON" : "COUNT OFF";
  $("#modeHint").hidden = !hasImage;
  $("#modeHint").textContent = state.countMode ? "タップでスタンプを追加" : "ドラッグで移動・ピンチで拡大";
  document.querySelectorAll("[data-stamp-type]").forEach((button) => {
    const selected = button.dataset.stampType === state.stampType;
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  const stampPreview = $("#stampPreview");
  const previewLabel = state.stampType === "number" ? "数字" : state.stampType === "dot" ? "●" : "◉";
  stampPreview.textContent = state.stampType === "number" ? "123" : previewLabel;
  stampPreview.style.fontSize = `${state.stampType === "number" ? 13 + state.sizeLevel * 2 : 19 + state.sizeLevel * 3}px`;
  stampPreview.style.color = state.color;
  stampPreview.setAttribute("aria-label", `現在のスタンプ: ${previewLabel}、サイズ ${state.sizeLevel + 1} / ${SIZE_LEVELS.length}`);
  $("#sizeDown").disabled = state.sizeLevel === 0;
  $("#sizeUp").disabled = state.sizeLevel === SIZE_LEVELS.length - 1;
  document.querySelectorAll("[data-color]").forEach((button) => button.classList.toggle("selected", button.dataset.color === state.color));
}

function updateSpeechUI(available) {
  const enabled = available && speechSettings.enabled;
  $("#speechButton").disabled = !available;
  $("#speechButton").setAttribute("aria-pressed", String(enabled));
  $("#speechEnabled").disabled = !available;
  $("#speechEnabled").checked = enabled;
  $("#speechUnavailable").hidden = available;
  $("#speechOptions").disabled = !enabled;
  $("#speechRate").value = speechSettings.rate;
  $("#speechRateValue").textContent = `${speechSettings.rate.toFixed(1)}倍`;
  $("#speechInterval").value = speechSettings.interval;
}

function setSpeechEnabled(enabled) {
  speechSettings.enabled = enabled;
  if (!enabled) countSpeech.stop();
  saveSpeechSettings(speechSettings);
  countSpeech.refreshVoice();
}

function announceCount(undoing = false) {
  if (!speechSettings.enabled) return;
  const count = state.stamps.length;
  if (undoing || count % speechSettings.interval === 0) countSpeech.read(count, speechSettings.rate);
}

function scheduleSave() {
  clearTimeout(saveTimer);
  if (clearingWorkspace || !state.imageBlob) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    // Only one save can reach IndexedDB at a time. A queued save checks for clearing before writing.
    pendingSave = pendingSave.then(() => {
      if (clearingWorkspace) return;
      return saveWorkspace({
        version: 1,
        imageBlob: state.imageBlob,
        imageName: state.imageName,
        stamps: state.stamps,
        redo: state.redo,
        stampType: state.stampType,
        sizeLevel: state.sizeLevel,
        color: state.color,
      });
    }).catch((error) => {
      console.error("Autosave failed", error);
      if (!clearingWorkspace) showToast("自動保存に失敗しました。端末の空き容量を確認してください。", 4200);
    });
  }, 180);
}

async function imageFromBlob(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function setImage(file, restoreData = null) {
  if (clearingWorkspace) return;
  countSpeech.stop();
  const revision = workspaceRevision;
  try {
    const image = await imageFromBlob(file);
    if (clearingWorkspace || revision !== workspaceRevision) return;
    countSpeech.stop();
    state.image = image;
    state.imageBlob = file;
    state.imageName = restoreData?.imageName || file.name || "photo";
    state.stamps = restoreData?.stamps || [];
    state.redo = restoreData?.redo || [];
    state.stampType = restoreData?.stampType || DEFAULT_STAMP_TYPE;
    state.sizeLevel = Number.isInteger(restoreData?.sizeLevel) ? restoreData.sizeLevel : 3;
    state.color = restoreData?.color || "#ff3b30";
    state.countMode = false;
    state.zoom = 1; state.panX = 0; state.panY = 0;
    updateUI(); resizeCanvas(); scheduleSave();
    showToast(restoreData ? "前回の作業を復元しました" : "画像を読み込みました");
    return true;
  } catch (error) {
    console.error("Image load failed", error);
    showToast("この画像を読み込めませんでした", 3500);
  }
}

function requestImage(input) {
  if (state.image && (state.stamps.length || state.imageBlob)) {
    if (!confirm("現在のカウント結果を破棄して新しい画像を開きますか？")) return;
    countSpeech.stop();
  }
  input.value = "";
  input.click();
}

function handleFile(event) {
  const file = event.target.files?.[0];
  if (file) {
    countSpeech.stop();
    photoReview.open(file, event.target);
  }
}

function addStamp(point) {
  const radius = stampRadius(state.sizeLevel, state.image.naturalWidth, state.image.naturalHeight);
  const stamp = {
    id: crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`,
    x: point.x, y: point.y, radius,
    type: state.stampType, color: state.color,
    number: nextStampNumber(state.stamps),
  };
  state.stamps.push(stamp);
  state.redo = [];
  state.pendingPoint = null;
  updateUI(); render(); scheduleSave();
  announceCount();
  if (navigator.vibrate) navigator.vibrate(12);
}

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function pointerDown(event) {
  if (clearingWorkspace || !state.image) return;
  canvas.setPointerCapture(event.pointerId);
  const point = canvasPoint(event);
  pointers.set(event.pointerId, { start: point, current: point, previous: point, startedAt: performance.now() });
  if (pointers.size > 1) multiTouchGesture = true;
  if (!state.countMode && pointers.size === 2) {
    const values = [...pointers.values()];
    pinchStart = {
      distance: Math.hypot(values[0].current.x - values[1].current.x, values[0].current.y - values[1].current.y),
      zoom: state.zoom,
      panX: state.panX,
      panY: state.panY,
      center: { x: (values[0].current.x + values[1].current.x) / 2, y: (values[0].current.y + values[1].current.y) / 2 },
    };
  }
}

function pointerMove(event) {
  if (clearingWorkspace) return;
  const pointer = pointers.get(event.pointerId);
  if (!pointer) return;
  const point = canvasPoint(event);
  pointer.previous = pointer.current;
  pointer.current = point;
  if (state.countMode) return;
  if (pointers.size === 1) {
    state.panX += point.x - pointer.previous.x;
    state.panY += point.y - pointer.previous.y;
  } else if (pointers.size === 2 && pinchStart) {
    const values = [...pointers.values()];
    const distance = Math.hypot(values[0].current.x - values[1].current.x, values[0].current.y - values[1].current.y);
    const center = { x: (values[0].current.x + values[1].current.x) / 2, y: (values[0].current.y + values[1].current.y) / 2 };
    const oldZoom = state.zoom;
    state.zoom = Math.min(8, Math.max(1, pinchStart.zoom * (distance / Math.max(1, pinchStart.distance))));
    const ratio = state.zoom / oldZoom;
    state.panX = center.x - canvas.clientWidth / 2 - (center.x - canvas.clientWidth / 2 - state.panX) * ratio;
    state.panY = center.y - canvas.clientHeight / 2 - (center.y - canvas.clientHeight / 2 - state.panY) * ratio;
  }
  render();
}

function pointerUp(event) {
  const pointer = pointers.get(event.pointerId);
  if (!pointer) return;
  const wasMultiTouch = multiTouchGesture || pointers.size > 1 || Boolean(pinchStart);
  pointers.delete(event.pointerId);
  if (pointers.size < 2) pinchStart = null;
  if (pointers.size === 0) multiTouchGesture = false;
  if (clearingWorkspace || !state.countMode || wasMultiTouch) return;
  if (!isClearTap(pointer.start, pointer.current, performance.now() - pointer.startedAt)) return;
  const imagePoint = screenToImage(pointer.current, currentTransform());
  if (!isInsideImage(imagePoint, state.image.naturalWidth, state.image.naturalHeight)) return;
  const radius = stampRadius(state.sizeLevel, state.image.naturalWidth, state.image.naturalHeight);
  if (findNearbyStamp(state.stamps, imagePoint, radius)) {
    state.pendingPoint = imagePoint;
    openSheet("#duplicateSheet");
  } else addStamp(imagePoint);
}

function undo() {
  const stamp = state.stamps.pop();
  if (!stamp) return;
  state.redo.push(stamp);
  updateUI(); render(); scheduleSave(); showToast(`スタンプ ${stamp.number} を取り消しました`);
  announceCount(true);
}

function redo() {
  const stamp = state.redo.pop();
  if (!stamp) return;
  state.stamps.push(stamp);
  updateUI(); render(); scheduleSave(); showToast(`スタンプ ${stamp.number} を戻しました`);
  announceCount();
}

function openSheet(selector) {
  $("#scrim").hidden = false;
  $(selector).hidden = false;
  requestAnimationFrame(() => $(selector).querySelector("button")?.focus());
}

function closeSheets() {
  $("#scrim").hidden = true;
  $("#duplicateSheet").hidden = true;
  $("#settingsSheet").hidden = true;
}

function showToast(message, duration = 2200) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, duration);
}

async function exportPNG() {
  if (!state.image) return;
  const output = document.createElement("canvas");
  output.width = state.image.naturalWidth;
  output.height = state.image.naturalHeight;
  const out = output.getContext("2d");
  out.drawImage(state.image, 0, 0);
  for (const stamp of state.stamps) drawStamp(out, stamp, 1, true);
  const shortEdge = Math.min(output.width, output.height);
  const fontSize = Math.max(32, Math.round(shortEdge * .045));
  const label = `COUNT ${state.stamps.length.toLocaleString("ja-JP")}`;
  out.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
  const padding = Math.round(fontSize * .45);
  const boxWidth = out.measureText(label).width + padding * 2;
  const boxHeight = fontSize + padding * 1.35;
  out.fillStyle = "rgba(5,7,9,.78)";
  roundedRect(out, padding, padding, boxWidth, boxHeight, padding * .45);
  out.fill();
  out.fillStyle = "#ffffff";
  out.textBaseline = "middle";
  out.fillText(label, padding * 2, padding + boxHeight / 2);
  const base = state.imageName.replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{N}_-]+/gu, "_") || "TapCount";
  const filename = `${base}_count_${state.stamps.length}.png`;
  const blob = await new Promise((resolve) => output.toBlob(resolve, "image/png"));
  if (!blob) return showToast("PNGを生成できませんでした", 3200);
  const file = new File([blob], filename, { type: "image/png" });
  try {
    const isAppleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (isAppleMobile && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: "TapCount カウント結果" });
    } else {
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = file.name; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
    showToast("PNGを作成しました");
  } catch (error) {
    if (error.name !== "AbortError") showToast("保存を完了できませんでした", 3200);
  }
}

function roundedRect(context, x, y, width, height, radius) {
  context.beginPath();
  context.roundRect ? context.roundRect(x, y, width, height, radius) : context.rect(x, y, width, height);
}

async function clearStamps() {
  if (!state.stamps.length || !confirm("すべてのスタンプを削除しますか？この操作は元に戻せません。")) return;
  countSpeech.stop();
  state.stamps = []; state.redo = [];
  closeSheets(); updateUI(); render(); scheduleSave(); showToast("すべてのスタンプを削除しました");
}

async function startNewCount() {
  if (clearingWorkspace || !state.image) return;
  if (!confirm("現在の写真とカウント結果を破棄して、写真選択画面に戻りますか？この操作は元に戻せません。")) return;

  countSpeech.stop();
  clearingWorkspace = true;
  $("#app").inert = true;
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    await pendingSave;
    await clearWorkspace();
  } catch (error) {
    console.error("Workspace deletion failed", error);
    showToast("作業を消去できませんでした。もう一度お試しください。", 4200);
    clearingWorkspace = false;
    $("#app").inert = false;
    scheduleSave();
    $("#newCountButton").focus();
    return;
  }

  workspaceRevision++;
  Object.assign(state, initialState());
  pointers.clear();
  pinchStart = null;
  multiTouchGesture = false;
  $("#cameraInput").value = "";
  $("#libraryInput").value = "";
  closeSheets();
  updateUI();
  render();
  clearingWorkspace = false;
  $("#app").inert = false;
  $("#libraryButton").focus();
  showToast("写真とカウント結果を消去しました");
}

function bindEvents() {
  $("#speechButton").addEventListener("click", () => setSpeechEnabled(!speechSettings.enabled));
  $("#speechEnabled").addEventListener("change", (event) => setSpeechEnabled(event.target.checked));
  $("#speechRate").addEventListener("input", (event) => {
    speechSettings.rate = event.target.valueAsNumber;
    $("#speechRateValue").textContent = `${speechSettings.rate.toFixed(1)}倍`;
    saveSpeechSettings(speechSettings);
  });
  $("#speechInterval").addEventListener("change", (event) => {
    speechSettings.interval = Number(event.target.value);
    saveSpeechSettings(speechSettings);
  });
  window.addEventListener("pagehide", countSpeech.stop);
  $("#cameraButton").addEventListener("click", () => requestImage($("#cameraInput")));
  $("#libraryButton").addEventListener("click", () => requestImage($("#libraryInput")));
  $("#cameraInput").addEventListener("change", handleFile);
  $("#libraryInput").addEventListener("change", handleFile);
  $("#modeButton").addEventListener("click", () => { state.countMode = !state.countMode; updateUI(); });
  $("#undoButton").addEventListener("click", undo);
  $("#redoButton").addEventListener("click", redo);
  $("#saveButton").addEventListener("click", exportPNG);
  $("#newCountButton").addEventListener("click", startNewCount);
  $("#settingsButton").addEventListener("click", () => {
    countSpeech.refreshVoice();
    openSheet("#settingsSheet");
  });
  $("#settingsClose").addEventListener("click", closeSheets);
  $("#scrim").addEventListener("click", () => { state.pendingPoint = null; closeSheets(); });
  $("#duplicateCancel").addEventListener("click", () => { state.pendingPoint = null; closeSheets(); });
  $("#duplicateConfirm").addEventListener("click", () => { if (state.pendingPoint) addStamp(state.pendingPoint); closeSheets(); });
  $("#clearButton").addEventListener("click", clearStamps);
  $("#changeImageButton").addEventListener("click", () => { closeSheets(); requestImage($("#libraryInput")); });
  document.querySelectorAll("[data-stamp-type]").forEach((button) => button.addEventListener("click", () => { state.stampType = button.dataset.stampType; updateUI(); scheduleSave(); }));
  document.querySelectorAll("[data-color]").forEach((button) => button.addEventListener("click", () => { state.color = button.dataset.color; updateUI(); scheduleSave(); }));
  $("#sizeDown").addEventListener("click", () => { state.sizeLevel = Math.max(0, state.sizeLevel - 1); updateUI(); scheduleSave(); });
  $("#sizeUp").addEventListener("click", () => { state.sizeLevel = Math.min(SIZE_LEVELS.length - 1, state.sizeLevel + 1); updateUI(); scheduleSave(); });
  canvas.addEventListener("pointerdown", pointerDown);
  canvas.addEventListener("pointermove", pointerMove);
  canvas.addEventListener("pointerup", pointerUp);
  canvas.addEventListener("pointercancel", (event) => {
    pointers.delete(event.pointerId);
    pinchStart = null;
    if (pointers.size === 0) multiTouchGesture = false;
  });
  window.addEventListener("resize", resizeCanvas);
  window.addEventListener("orientationchange", () => setTimeout(resizeCanvas, 120));
  window.addEventListener("keydown", (event) => {
    if (clearingWorkspace || photoReview.isOpen()) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") { event.preventDefault(); event.shiftKey ? redo() : undo(); }
    if (event.key === "Escape") { state.pendingPoint = null; closeSheets(); }
  });
}

async function init() {
  bindEvents(); updateUI(); resizeCanvas();
  countSpeech.refreshVoice();
  try {
    const saved = await loadWorkspace();
    if (saved?.imageBlob) await setImage(saved.imageBlob, saved);
  } catch (error) {
    console.error("Restore failed", error);
    showToast("前回の作業を復元できませんでした", 3500);
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch((error) => console.warn("Service worker registration failed", error));
}

window.__tapCountDebug = { state, setImage, addStamp, render, clearSavedWorkspace: clearWorkspace, exportPNG };
init();

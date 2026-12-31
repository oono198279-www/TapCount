// Keep selection coordinates in source-image pixels, independent of preview size.
export function createPhotoReview(onUse, onError) {
  const $ = (id) => document.getElementById(id);
  const dialog = $("photoReview");
  const stage = $("photoReviewStage");
  const frame = $("photoReviewFrame");
  const image = $("photoReviewImage");
  const selection = $("cropSelection");
  let file, input, url, bounds, drag, busy = false, revision = 0;

  function layout() {
    if (!dialog.open || !image.naturalWidth) return;
    const scale = Math.min(
      Math.max(1, stage.clientWidth - 44) / image.naturalWidth,
      Math.max(1, stage.clientHeight - 44) / image.naturalHeight
    );
    frame.style.width = `${image.naturalWidth * scale}px`;
    frame.style.height = `${image.naturalHeight * scale}px`;
    renderSelection();
  }

  function renderSelection() {
    if (!bounds) return;
    const { left, top, right, bottom } = bounds;
    selection.style.left = `${left / image.naturalWidth * 100}%`;
    selection.style.top = `${top / image.naturalHeight * 100}%`;
    selection.style.width = `${(right - left) / image.naturalWidth * 100}%`;
    selection.style.height = `${(bottom - top) / image.naturalHeight * 100}%`;
    if (!selection.hidden) $("photoReviewStatus").textContent = `四隅・辺をドラッグ · ${Math.round(right - left)} × ${Math.round(bottom - top)} px`;
  }

  function setCropMode(crop) {
    drag = null;
    selection.hidden = !crop;
    $("photoReviewActions").hidden = crop;
    $("cropActions").hidden = !crop;
    $("photoReviewTitle").textContent = crop ? "トリミング" : "写真を確認";
    $("photoReviewClose").hidden = crop;
    $("photoReviewStatus").textContent = "使用する写真を選んでください。";
    layout();
  }

  function close() {
    revision++;
    drag = null;
    bounds = null;
    file = null;
    image.removeAttribute("src");
    if (url) URL.revokeObjectURL(url);
    url = null;
    if (dialog.open) dialog.close();
  }

  async function open(nextFile, sourceInput) {
    close();
    const token = revision;
    file = nextFile;
    input = sourceInput;
    url = URL.createObjectURL(file);
    image.src = url;
    try {
      await image.decode();
      if (token !== revision) return;
      bounds = { left: 0, top: 0, right: image.naturalWidth, bottom: image.naturalHeight };
      $("photoRetry").textContent = input.id === "cameraInput" ? "再撮影" : "写真を選び直す";
      dialog.showModal();
      setCropMode(false);
    } catch {
      if (token === revision) { close(); onError("この画像を読み込めませんでした"); }
    }
  }

  function setBusy(value) {
    busy = value;
    dialog.querySelectorAll("button").forEach((button) => { button.disabled = value; });
  }

  async function use(crop) {
    if (busy || !file) return;
    setBusy(true);
    try {
      let result = file;
      if (crop) {
        const left = Math.round(bounds.left), top = Math.round(bounds.top);
        const width = Math.round(bounds.right) - left, height = Math.round(bounds.bottom) - top;
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        try {
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Canvas unavailable");
          ctx.drawImage(image, left, top, width, height, 0, 0, width, height);
          const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
          if (!blob) throw new Error("Crop encoding failed");
          result = new File([blob], `${file.name.replace(/\.[^.]+$/, "")}_crop.png`, { type: "image/png" });
        } finally {
          canvas.width = canvas.height = 1;
        }
      }
      if (await onUse(result)) close();
      else $("photoReviewStatus").textContent = "写真を使用できませんでした。もう一度お試しください。";
    } catch (error) {
      console.error("Crop failed", error);
      $("photoReviewStatus").textContent = "切り取りに失敗しました。範囲を小さくしてお試しください。";
    } finally {
      setBusy(false);
    }
  }

  frame.addEventListener("pointerdown", (event) => {
    if (busy || selection.hidden || drag || event.button !== 0) return;
    const edge = event.target.closest("[data-edge]")?.dataset.edge;
    if (!edge) return;
    event.preventDefault();
    frame.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, edge, x: event.clientX, y: event.clientY, bounds: { ...bounds } };
  });
  frame.addEventListener("pointermove", (event) => {
    if (busy || drag?.id !== event.pointerId) return;
    const rect = frame.getBoundingClientRect();
    const dx = (event.clientX - drag.x) * image.naturalWidth / rect.width;
    const dy = (event.clientY - drag.y) * image.naturalHeight / rect.height;
    const start = drag.bounds;
    // Keep handles usable on small touch screens while allowing freely chosen aspect ratios.
    const minX = Math.min(image.naturalWidth, Math.max(1, 48 * image.naturalWidth / rect.width));
    const minY = Math.min(image.naturalHeight, Math.max(1, 48 * image.naturalHeight / rect.height));
    if (drag.edge.includes("w")) bounds.left = Math.max(0, Math.min(start.right - minX, start.left + dx));
    if (drag.edge.includes("e")) bounds.right = Math.min(image.naturalWidth, Math.max(start.left + minX, start.right + dx));
    if (drag.edge.includes("n")) bounds.top = Math.max(0, Math.min(start.bottom - minY, start.top + dy));
    if (drag.edge.includes("s")) bounds.bottom = Math.min(image.naturalHeight, Math.max(start.top + minY, start.bottom + dy));
    renderSelection();
  });
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
    frame.addEventListener(event, (e) => { if (drag?.id === e.pointerId) drag = null; });
  }
  new ResizeObserver(() => { drag = null; layout(); }).observe(stage);
  $("photoReviewClose").addEventListener("click", close);
  $("photoRetry").addEventListener("click", () => {
    close();
    input.value = "";
    input.click();
  });
  $("photoCrop").addEventListener("click", () => setCropMode(true));
  $("cropBack").addEventListener("click", () => setCropMode(false));
  $("photoUse").addEventListener("click", () => use(false));
  $("cropUse").addEventListener("click", () => use(true));
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    if (busy) return;
    if (!selection.hidden) setCropMode(false);
    else close();
  });
  return { open, isOpen: () => dialog.open };
}

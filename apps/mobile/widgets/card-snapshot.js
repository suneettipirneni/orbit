// Runs in an isolated WKContentWorld. Never evaluate template-provided JS.
// Anki has already resolved the fields and cloze ordinals for this side.
// oxlint-disable-next-line no-unused-vars -- Invoked by HomeReviewRenderer in the same content world.
async function renderCard() {
  const body = document.body;
  let needsApp = !!body.querySelector("audio,video,input,iframe");
  for (const node of body.querySelectorAll("audio,video")) {
    node.replaceWith(document.createTextNode("▶ Play in Orbit"));
  }
  await Promise.all(
    Array.from(document.images, async (image) => {
      image.loading = "eager";
      try {
        await image.decode();
      } catch {
        needsApp = true;
      }
    }),
  );
  for (const image of document.images) {
    if (!image.complete || !image.naturalWidth) {
      image.alt ||= "Image unavailable";
      needsApp = true;
    }
  }

  // Stock image occlusion usually relies on Anki's reviewer.js. Rebuild
  // just its drawing layer from the normalized shape attributes.
  const masks = body.querySelectorAll("[data-shape]");
  if (masks.length || body.querySelector("#image-occlusion-canvas")) {
    const image = body.querySelector("#image-occlusion-container img") || document.images[0];
    if (
      !image?.naturalWidth ||
      !body.querySelector(".cloze[data-shape],.cloze-highlight[data-shape]")
    )
      return null;
    // Keep a single aspect ratio for the image and every mask. Avoid a
    // canvas readback, which needs the GPU process even for a static card.
    const w = image.naturalWidth;
    const h = image.naturalHeight;
    const scale = Math.min(300 / w, 148 / h);
    const layer = document.createElement("span");
    layer.style.cssText =
      "position:relative;display:inline-block;max-width:100%;vertical-align:middle";
    layer.style.width = w * scale + "px";
    layer.style.aspectRatio = w + "/" + h;
    const overlay = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    overlay.setAttribute("viewBox", [0, 0, w, h].join(" "));
    image.style.cssText = overlay.style.cssText =
      "position:absolute;inset:0;width:100%;height:100%;display:block";
    for (const mask of masks) {
      const d = mask.dataset;
      const inactive = mask.classList.contains("cloze-inactive");
      if (inactive && d.occludeinactive !== "1") continue;
      const highlight = mask.classList.contains("cloze-highlight");
      if (!["rect", "ellipse", "polygon", "text"].includes(d.shape)) return null;
      const node = document.createElementNS(overlay.namespaceURI, d.shape);
      const x = Number(d.left ?? 0) * w;
      const y = Number(d.top ?? 0) * h;
      // Anki stores rotations in ten-thousandths of a turn.
      const degrees = (Number(d.angle ?? 0) * 360) / 10000;
      if (![x, y, degrees].every(Number.isFinite)) return null;
      node.setAttribute("transform", `translate(${x} ${y}) rotate(${degrees})`);
      if (d.shape === "rect") {
        if (!(d.width > 0 && d.height > 0)) return null;
        node.setAttribute("width", d.width * w);
        node.setAttribute("height", d.height * h);
      } else if (d.shape === "ellipse") {
        if (!(d.rx > 0 && d.ry > 0)) return null;
        for (const key of ["rx", "cx"]) node.setAttribute(key, d.rx * w);
        for (const key of ["ry", "cy"]) node.setAttribute(key, d.ry * h);
      } else if (d.shape === "polygon") {
        const points = d.points
          .trim()
          .split(/\s+/)
          .map((pair) => {
            const [a, b] = pair.split(",").map(Number);
            return [a * w, b * h];
          });
        if (points.length < 3 || !points.flat().every(Number.isFinite)) return null;
        const left = Math.min(...points.map(([a]) => a));
        const top = Math.min(...points.map(([, b]) => b));
        node.setAttribute("points", points.map(([a, b]) => [a - left, b - top]).join(" "));
      } else {
        node.setAttribute("font-size", Number(d.fontSize ?? 0.05) * Number(d.scale ?? 1) * h);
        node.setAttribute("dominant-baseline", "hanging");
        node.textContent = d.text;
      }
      node.setAttribute(
        "fill",
        d.shape === "text"
          ? "#111"
          : highlight
            ? "rgba(70,220,120,0.15)"
            : inactive
              ? "#ffeba0"
              : "#ff9298",
      );
      if (d.shape !== "text") {
        node.setAttribute("stroke-width", w / 220);
        node.setAttribute("stroke", highlight ? "#148145" : "#333");
      }
      overlay.append(node);
    }
    image.replaceWith(layer);
    image.alt = "";
    layer.append(image, overlay);
    body.querySelector("#image-occlusion-canvas")?.remove();
    body.querySelector("#toggle")?.remove();
    for (const mask of masks) mask.remove();
  }

  if (typeof temml !== "undefined") {
    temml.renderMathInElement(body, {
      trust: false,
      maxExpand: 500,
      maxSize: [12, 12],
      throwOnError: false,
    });
  }
  await document.fonts.ready;
  const text = body.innerText.trim();
  if (!text && !body.querySelector("img,canvas,svg,math")) return null;
  // Give long paragraphs more room to wrap before scaling the entire
  // illustration. Aim for the space above the buttons on a large widget.
  const root = document.documentElement;
  const targetRatio = 0.7;
  if (root.scrollHeight > 320 * targetRatio) {
    const compact = document.createElement("style");
    compact.textContent =
      "body.card :is(p,ul,ol,blockquote,h1,h2,h3){margin-block:0.3em} body.card>:first-child{margin-top:0} body.card>:last-child{margin-bottom:0}";
    document.head.append(compact);
    for (let width = 320; width < 640 && root.scrollHeight > width * targetRatio;) {
      width = Math.min(640, width + 48);
      root.style.width = width + "px";
    }
  }
  return {
    height: root.scrollHeight,
    width: root.scrollWidth,
    label: (
      [text, ...Array.from(document.images, (image) => image.alt)].filter(Boolean).join(" ") ||
      "Illustrated card"
    ).slice(0, 800),
    needsApp,
  };
}

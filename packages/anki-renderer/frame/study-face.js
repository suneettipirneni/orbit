// Only stock templates opt in. Move existing nodes to preserve card media and interactions.
function label(text) {
  const element = document.createElement("div");
  element.className = "orbit-side-label";
  element.textContent = text;
  return element;
}

function formatClozeHints(content) {
  // Anki wraps active hints in literal brackets. Keep the hint's own inline markup.
  for (const hint of content.querySelectorAll(".cloze[data-cloze][data-ordinal]")) {
    const first = hint.firstChild;
    const last = hint.lastChild;
    if (
      first?.nodeType !== Node.TEXT_NODE ||
      last?.nodeType !== Node.TEXT_NODE ||
      !first.data.startsWith("[") ||
      !last.data.endsWith("]")
    )
      continue;
    if (first === last && first.data === "[...]") {
      first.data = "…";
      hint.classList.add("orbit-blank");
      hint.setAttribute("role", "img");
      hint.setAttribute("aria-label", "Blank");
    } else {
      first.deleteData(0, 1);
      last.deleteData(last.length - 1, 1);
    }
  }
}

function formatContent(content) {
  if (content.parentElement.hasAttribute("data-cloze-card")) formatClozeHints(content);
  // Long answers and structured material need a reading size, even on a short card.
  if (
    content.innerText.trim().length > 240 ||
    content.querySelector("p ~ p, h1, h2, h3, h4, ol, ul, table, pre, blockquote")
  )
    content.classList.add("orbit-prose");
  presentTables(content);
}

// Only align whole, unambiguous columns. Spans, nested tables and authored alignment
// stay under the author's control. Never promote the first line of data to a header.
function alignColumns(table) {
  if (table.querySelector("table, [colspan], [rowspan]")) return;
  const columns = [];
  for (const row of table.rows) {
    for (const cell of row.cells) (columns[cell.cellIndex] ??= []).push(cell);
  }
  for (const column of columns) {
    const values = column
      .filter((cell) => cell.localName === "td")
      .map((cell) => cell.textContent.trim())
      .filter((text) => text && text !== "—");
    if (values.length && values.every((text) => /^[+−-]?\p{N}[\p{N},.\s]*%?$/u.test(text))) {
      for (const cell of column)
        if (!cell.hasAttribute("align")) cell.classList.add("orbit-number");
    }
  }
}

function presentTables(content) {
  for (const table of content.querySelectorAll("table")) {
    if (table.parentElement.closest("table, .orbit-table-scroll")) continue;
    const scroller = document.createElement("div");
    scroller.className = "orbit-table-scroll";
    scroller.setAttribute("role", "region");
    scroller.setAttribute("aria-label", table.caption?.textContent.trim() || "Card table");
    scroller.tabIndex = 0;
    alignColumns(table);
    table.before(scroller);
    scroller.append(table);
  }
}

function arrangeFace() {
  if (document.documentElement.hasAttribute("data-stock-preview")) {
    presentTables(faceRoot);
    return;
  }
  if (
    document.getElementById("study-css") &&
    !document.documentElement.hasAttribute("data-stock-review")
  )
    return;
  const face = document.querySelector("#qa > .orbit-face[data-side]");
  if (!face || face.firstElementChild?.classList.contains("orbit-side-label")) return;
  const separator =
    face.dataset.side === "reviewAnswer" && face.querySelector(":scope > hr#answer");
  // Cloze and image occlusion replace their prompt in place on reveal.
  const answerOnly = face.dataset.side === "reviewAnswer" && !separator;
  const caption = label(answerOnly ? "Answer" : "Question");
  if (answerOnly) caption.dataset.answer = "";
  if (face.querySelector(":scope > #image-occlusion-container")) {
    // Anki sizes the image and mask together and binds the reveal controls to this tree.
    face.prepend(caption);
    return;
  }
  const body = document.createElement("div");
  body.className = answerOnly ? "orbit-answer" : "orbit-question";
  const focused = face.contains(document.activeElement) ? document.activeElement : null;
  const boundary = separator || (answerOnly && face.querySelector(":scope > .orbit-cloze-extra"));
  while (face.firstChild && face.firstChild !== boundary) body.append(face.firstChild);
  face.prepend(caption, body);
  formatContent(body);
  if (answerOnly && boundary) presentTables(boundary);
  if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  if (separator) {
    const answer = label("Answer");
    answer.dataset.answer = "";
    const content = document.createElement("div");
    content.className = "orbit-answer";
    separator.after(answer, content);
    while (content.nextSibling) content.append(content.nextSibling);
    formatContent(content);
  }
}

const faceRoot = document.querySelector("#qa");
if (faceRoot) {
  new MutationObserver(arrangeFace).observe(faceRoot, { childList: true });
  arrangeFace();
  // Report the intrinsic height, including late-loading media, across the two native webviews.
  let lastHeight = 0;
  function reportSize() {
    const face = faceRoot.querySelector(":scope > .orbit-face");
    const height =
      face && getComputedStyle(faceRoot).getPropertyValue("--group-review").trim() === "1"
        ? Math.ceil(faceRoot.getBoundingClientRect().height)
        : 0;
    if (height !== lastHeight && typeof window.pycmd === "function") {
      lastHeight = height;
      window.pycmd("orbit:face-height:" + height);
    }
  }
  new ResizeObserver(reportSize).observe(faceRoot);
  new MutationObserver(reportSize).observe(faceRoot, { childList: true });
  // A breakpoint can change grouping without changing the card's intrinsic height.
  window.addEventListener("resize", reportSize);
}

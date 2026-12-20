import { scrollEdgeStyle, staticStudyStyle } from "./static-study-style.ts";
import { reviewMedia } from "@orbit/study-sync";

// Template fonts and background images use CSS URLs instead of HTML
// attributes. Pass their decoded names through the same local-file filter.
function styleFiles(css: string) {
  const files: string[] = [];
  for (const match of css.matchAll(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^)'"]+))\s*\)/gi)) {
    const path = (match[1] ?? match[2] ?? match[3].trim()).split(/[?#]/, 1)[0];
    try {
      files.push(decodeURIComponent(path));
    } catch {
      files.push(path);
    }
  }
  return files;
}

export function cardDocument(side: string, css: string, dark: boolean) {
  const content = side.replace(
    /\[sound:([^\]"/<>]+)\]/gi,
    (_, file: string) =>
      '<audio controls src="' + encodeURIComponent(file.replaceAll("&amp;", "&")) + '"></audio>',
  );
  const html =
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src file: data:; media-src file: data:; font-src file: data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">" +
    (dark
      ? '<meta name="color-scheme" content="dark">'
      : '<meta name="color-scheme" content="light">') +
    "<style>" +
    css +
    " body.card{padding:20px;overflow-wrap:anywhere;margin:0}img,video,audio{max-width:100%}" +
    (dark ? "body.card{color:#eff0f3;background:transparent}.card .cloze{color:#80bfff}" : "") +
    (side.startsWith('<div data-orbit-study="') ? staticStudyStyle : "") +
    scrollEdgeStyle +
    '</style><body class="card ' +
    (dark ? "nightMode" : "") +
    '">' +
    content +
    "</body>";
  return { html, ...reviewMedia([side], styleFiles(css)) };
}

// Run as a WKUserScript, outside the template. Page JavaScript stays disabled.
// Match the native tap thresholds and leave scrolling and selection to WebKit.
export const revealOnTap = `
(() => {
  let start;
  document.addEventListener("pointerdown", event => {
    start = event.isPrimary && event.button === 0 &&
      !event.target.closest("a,audio,video,input,select,button,textarea,summary,label,[contenteditable]")
      ? event : null;
  });
  document.addEventListener("pointercancel", () => { start = null; });
  function moved(event) {
    return start && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > 9;
  }
  document.addEventListener("pointermove", event => {
    if (moved(event)) start = null;
  });
  document.addEventListener("pointerup", event => {
    const tap = start && start.pointerId === event.pointerId && !moved(event) &&
      event.timeStamp - start.timeStamp <= 320 && window.getSelection().isCollapsed;
    start = null;
    if (tap) window.ReactNativeWebView.postMessage("reveal");
  });
})(); true;
`;

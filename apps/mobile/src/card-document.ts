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

const download = document.querySelector("#download");
const notes = document.querySelector("#notes");
const version = document.querySelector("#version");

async function refresh() {
  const response = await fetch("/api/release", { signal: AbortSignal.timeout(6000) });
  if (!response.ok) return;
  const installer = await response.json();
  if (!installer) {
    download.href = "https://github.com/suneettipirneni/orbit/archive/refs/heads/main.zip";
    download.querySelector("span").textContent = "Download source";
    notes.parentElement.href =
      "https://github.com/suneettipirneni/orbit/blob/main/docs/source-build.md";
    notes.textContent = "Build guide";
    document.querySelector("#notice").textContent =
      "The first Apple silicon Mac installer is coming soon.";
    return;
  }
  download.href = installer.url;
  notes.parentElement.href = installer.notes;
  version.textContent = installer.tag + " · ";
}

// The static GitHub link works even if the API or JavaScript is unavailable.
refresh().catch(() => {});

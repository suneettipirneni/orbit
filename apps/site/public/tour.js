const tour = document.querySelector(".tour");
const player = tour.querySelector(".player");
const video = player.querySelector("video");
const chapters = [...tour.querySelectorAll(".chapters a")];
const play = player.querySelector("#play");
const expand = player.querySelector("#expand");
const progress = player.querySelector(".progress div");
const motion = matchMedia("(prefers-reduced-motion: reduce)");

let current = 0;
let visible = false;
let requested = !motion.matches && !navigator.connection?.saveData;

function updateButton() {
  const paused = video.paused;
  play.setAttribute("aria-label", paused ? "Play tour" : "Pause tour");
  play.querySelector("use").setAttribute("href", paused ? "/art.svg#Play" : "/art.svg#Pause");
}

function syncPlayback() {
  if (!requested || (!visible && !document.fullscreenElement) || document.hidden) {
    video.pause();
    return;
  }
  if (!video.hasAttribute("src")) video.src = chapters[current].href;
  video.play().catch((error) => {
    // A chapter change can interrupt a pending play request.
    if (error.name !== "AbortError") {
      requested = false;
      updateButton();
    }
  });
}

function selectChapter(index) {
  current = (index + chapters.length) % chapters.length;
  chapters.forEach((chapter, i) => {
    chapter.nextElementSibling.hidden = i !== current;
    if (i === current) chapter.setAttribute("aria-current", "step");
    else chapter.removeAttribute("aria-current");
  });
  const chapter = chapters[current];
  video.pause();
  video.removeAttribute("src");
  video.poster = chapter.href.replace(/\.mp4$/, ".png");
  video.setAttribute("aria-label", chapter.querySelector("span").textContent);
  video.setAttribute("aria-describedby", chapter.getAttribute("aria-describedby"));
  video.load();
  progress.style.width = "0";
  player.querySelector("#position").textContent = current + 1 + " / " + chapters.length;
  syncPlayback();
}

function chooseChapter(event) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  selectChapter(chapters.indexOf(event.currentTarget));
}
chapters.forEach((chapter) => chapter.addEventListener("click", chooseChapter));
player.querySelector("#next").addEventListener("click", () => selectChapter(current + 1));
player.querySelector("#previous").addEventListener("click", () => selectChapter(current - 1));
play.addEventListener("click", () => {
  requested = video.paused;
  syncPlayback();
});
video.addEventListener("play", updateButton);
video.addEventListener("pause", updateButton);
video.addEventListener("timeupdate", () => {
  if (video.duration) progress.style.width = (100 * video.currentTime) / video.duration + "%";
});
video.addEventListener("ended", () => {
  if (requested && !motion.matches && current < chapters.length - 1) selectChapter(current + 1);
  else {
    requested = false;
    updateButton();
  }
});
video.addEventListener("error", () => {
  // If this browser can't decode the clips, retain the chapter text and file links.
  tour.classList.remove("enhanced");
  player.hidden = true;
  requested = false;
  chapters.forEach((chapter) => {
    chapter.nextElementSibling.hidden = false;
    chapter.removeAttribute("aria-current");
    chapter.removeEventListener("click", chooseChapter);
  });
});
expand.addEventListener("click", async () => {
  if (!video.hasAttribute("src")) video.src = chapters[current].href;
  try {
    if (video.requestFullscreen) await video.requestFullscreen();
    else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
    else location.assign(chapters[current].href);
  } catch {
    location.assign(chapters[current].href);
  }
});
motion.addEventListener("change", () => {
  if (motion.matches) {
    requested = false;
    syncPlayback();
  }
});
document.addEventListener("visibilitychange", syncPlayback);
document.addEventListener("fullscreenchange", () => {
  video.controls = document.fullscreenElement === video;
});
new IntersectionObserver(
  ([entry]) => {
    visible = entry.intersectionRatio >= 0.45;
    syncPlayback();
  },
  { threshold: [0, 0.45] },
).observe(player);
player.hidden = false;
tour.classList.add("enhanced");
selectChapter(0);

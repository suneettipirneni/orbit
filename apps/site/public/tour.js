const tour = document.querySelector(".tour");
const player = tour.querySelector(".player");
const video = player.querySelector("video");
const still = player.querySelector("canvas");
const chapters = [...tour.querySelectorAll(".chapters a")];
const play = player.querySelector("#play");
const expand = player.querySelector("#expand");
const progress = player.querySelector(".progress div");
const motion = matchMedia("(prefers-reduced-motion: reduce)");

let current = 0;
let visible = false;
let requested = !motion.matches && !navigator.connection?.saveData;
let transition;

function finishSlide() {
  if (!transition) return;
  transition.abort();
  transition = null;
  still.hidden = true;
  still.width = 0;
  still.style.backgroundImage = "";
}

// Keep the outgoing frame in place until the new clip (or paused poster) is ready.
// Only the live video owns playback, progress, and fullscreen state.
function holdFrame(direction) {
  const decoded = video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
  const waiting = transition && !decoded && !video.getAnimations().length;
  transition?.abort();
  if (!waiting) {
    still.width = video.videoWidth || video.width;
    still.height = video.videoHeight || video.height;
    still.style.backgroundImage = decoded ? "" : `url("${video.poster}")`;
    if (decoded) still.getContext("2d").drawImage(video, 0, 0);
    still.hidden = false;
  }
  transition = new AbortController();
  const { signal } = transition;
  return () => {
    if (signal.aborted) return;
    const timing = { duration: 460, easing: "cubic-bezier(.32,.72,.24,1)", fill: "forwards" };
    const outgoing = still.animate(
      [
        { transform: "translateX(0)" },
        { transform: `translateX(${-direction * 18}%)`, opacity: 0.45 },
      ],
      timing,
    );
    const incoming = video.animate(
      [
        { transform: `translateX(${direction * 100}%)`, zIndex: 1 },
        { transform: "translateX(0)", zIndex: 1 },
      ],
      timing,
    );
    signal.addEventListener("abort", () => {
      incoming.cancel();
      outgoing.cancel();
    });
    incoming.onfinish = () => {
      if (!signal.aborted) finishSlide();
    };
  };
}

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
      finishSlide();
      updateButton();
    }
  });
}

function selectChapter(index) {
  const direction = Math.sign(index - current);
  const animate =
    direction &&
    visible &&
    !motion.matches &&
    !document.fullscreenElement &&
    !video.webkitDisplayingFullscreen;
  const slide = animate ? holdFrame(direction) : null;
  if (!slide) finishSlide();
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
  if (slide) {
    const { signal } = transition;
    // A paused chapter has no video source until the visitor presses Play.
    if (video.paused) {
      const poster = new Image();
      poster.src = video.poster;
      poster.decode().then(slide, slide);
    } else video.addEventListener("loadeddata", slide, { once: true, signal });
  }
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
  finishSlide();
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
  finishSlide();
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
    finishSlide();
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

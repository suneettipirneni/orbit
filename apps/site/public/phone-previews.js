const previews = document.querySelector(".phone-previews");
const phones = [...previews.querySelectorAll("video")];
const toggle = document.querySelector("#phone-playback");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
let requested = !motion.matches && !navigator.connection?.saveData;
let visible = false;

function updateControl() {
  const playing = phones.some((phone) => !phone.paused);
  toggle.querySelector("span").textContent = playing ? "Pause previews" : "Play previews";
  toggle.querySelector("use").setAttribute("href", playing ? "/art.svg#Pause" : "/art.svg#Play");
}

function syncPreviews() {
  for (const phone of phones) {
    if (requested && visible && !document.hidden) {
      phone.play().catch(updateControl);
    } else {
      phone.pause();
    }
  }
  updateControl();
}

toggle.addEventListener("click", () => {
  requested = phones.every((phone) => phone.paused);
  syncPreviews();
});
motion.addEventListener("change", () => {
  if (motion.matches) {
    requested = false;
    syncPreviews();
  }
});
document.addEventListener("visibilitychange", syncPreviews);
for (const phone of phones) {
  phone.addEventListener("play", updateControl);
  phone.addEventListener("pause", updateControl);
}
// Include the nearby play button in the threshold on narrow screens.
new IntersectionObserver(
  ([entry]) => {
    visible = entry.isIntersecting;
    syncPreviews();
  },
  { rootMargin: "90px 0px" },
).observe(previews);
toggle.hidden = false;

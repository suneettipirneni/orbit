const phone = document.querySelector(".phone-preview video");
const toggle = document.querySelector("#phone-playback");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
let requested = !motion.matches && !navigator.connection?.saveData;
let visible = false;

function updateControl() {
  const playing = !phone.paused;
  toggle.querySelector("span").textContent = playing ? "Pause preview" : "Play preview";
  toggle.querySelector("use").setAttribute("href", playing ? "/art.svg#Pause" : "/art.svg#Play");
}

function syncPreview() {
  if (requested && visible && !document.hidden) {
    phone.play().catch(updateControl);
  } else {
    phone.pause();
  }
  updateControl();
}

toggle.addEventListener("click", () => {
  requested = phone.paused;
  syncPreview();
});
motion.addEventListener("change", () => {
  if (motion.matches) {
    requested = false;
    syncPreview();
  }
});
document.addEventListener("visibilitychange", syncPreview);
phone.addEventListener("play", updateControl);
phone.addEventListener("pause", updateControl);
// Include the nearby play button in the threshold on narrow screens.
new IntersectionObserver(
  ([entry]) => {
    visible = entry.isIntersecting;
    syncPreview();
  },
  { rootMargin: "90px 0px" },
).observe(phone);
toggle.hidden = false;

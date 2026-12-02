// Browser fallback for hosts without Anki's native audio player.
window.orbitPlayback = (() => {
  let currentMedia;
  let speech;
  let generation = 0;
  let onState;

  function stop() {
    generation++;
    const notify = onState;
    onState = undefined;
    if (currentMedia) {
      currentMedia.onended = null;
      currentMedia.onerror = null;
      currentMedia.pause();
      currentMedia.removeAttribute("src");
      currentMedia.load();
      currentMedia.remove();
      currentMedia = undefined;
    }
    if (speech) {
      speech.onend = null;
      speech.onerror = null;
      window.speechSynthesis?.cancel();
      speech = undefined;
    }
    notify?.(false);
  }

  function play(tags, onError, onPlaybackState) {
    stop();
    const ticket = generation;
    onState = onPlaybackState;
    if (!tags.length) {
      onState = undefined;
      onPlaybackState?.(false);
      return;
    }
    onState?.(true);
    function fail(message) {
      if (ticket !== generation) return;
      stop();
      onError(message);
    }
    let index = 0;
    function next() {
      if (ticket !== generation) return;
      if (index >= tags.length) {
        generation++;
        const notify = onState;
        onState = undefined;
        notify?.(false);
        return;
      }
      const tag = tags[index++];
      const entry = index;
      const ended = () => {
        if (entry === index) next();
      };
      const failed = (message) => {
        if (entry === index) fail(message);
      };
      if (tag.kind === "tts" && window.speechSynthesis) {
        speech = new SpeechSynthesisUtterance(tag.text);
        speech.lang = tag.lang;
        speech.rate = tag.speed;
        const voices = speechSynthesis.getVoices();
        const voice = tag.voices
          .map((name) =>
            voices.find((v) => v.name === name || v.name.replaceAll(" ", "_") === name),
          )
          .find(Boolean);
        if (voice) speech.voice = voice;
        speech.onend = ended;
        speech.onerror = (event) => failed("Speech synthesis: " + event.error);
        try {
          speechSynthesis.speak(speech);
        } catch (error) {
          failed(error.message);
        }
      } else if (tag.kind === "file" && tag.filename && !/[\\/]/.test(tag.filename)) {
        const video = /\.(?:mp4|m4v|webm|mov|mkv|avi)$/i.test(tag.filename);
        currentMedia?.remove();
        const player = document.createElement(video ? "video" : "audio");
        currentMedia = player;
        player.controls = video;
        player.src = encodeURIComponent(tag.filename);
        document.getElementById("orbit-playback").appendChild(player);
        player.onended = ended;
        player.onerror = () => failed("Could not play " + tag.filename);
        player.play().catch((error) => {
          fail(error.message);
        });
      } else {
        fail("No browser player is available for this sound.");
      }
    }
    next();
  }
  return { play, stop };
})();

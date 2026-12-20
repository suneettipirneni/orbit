// Runs only in the sandboxed card document. No Node, collection or Qt bridge is exposed.
(() => {
  // Sandboxed reviewer frames have opaque origins. Give template scripts
  // storage for a single card, including its reveal, without origin access.
  for (const name of ["localStorage", "sessionStorage"]) {
    const items = new Map();
    Object.defineProperty(window, name, {
      value: {
        get length() {
          return items.size;
        },
        key(index) {
          return Array.from(items.keys())[index] ?? null;
        },
        getItem(key) {
          return items.get(String(key)) ?? null;
        },
        setItem(key, value) {
          items.set(String(key), String(value));
        },
        removeItem(key) {
          items.delete(String(key));
        },
        clear() {
          items.clear();
        },
      },
    });
  }

  let port;
  let side;
  let revision;
  let audio = { question: [], answer: [] };
  let navigation = false;
  let previewControls = false;
  let nativePlayback = false;
  let review = false;
  let inline = false;
  let includeQuestionAudio = false;
  function playEntries(entries) {
    if (
      !Array.isArray(entries) ||
      entries.some(
        (entry) =>
          (entry?.side !== "question" && entry?.side !== "answer") ||
          !Number.isSafeInteger(entry.index) ||
          !audio[entry.side][entry.index],
      )
    )
      return;
    if (nativePlayback) {
      send({ type: "play-sequence", entries });
    } else {
      window.orbitPlayback.play(
        entries.map((entry) => audio[entry.side][entry.index]),
        (error) => send({ type: "playback-error", error }),
        (playing) => send({ type: "playback-state", playing }),
      );
    }
  }
  function playback(side, indices) {
    playEntries(indices.map((index) => ({ side, index })));
  }
  function send(message) {
    port?.postMessage({ ...message, revision });
  }
  function reveal() {
    if (side === "question")
      send({ type: "reveal", typedAnswer: document.querySelector("input#typeans")?.value || "" });
  }
  // Swap only the affected asset. A full render would rerun template
  // scripts and interrupt typing, playback and the answer timer.
  function refreshMedia(names) {
    for (const node of document.querySelectorAll(
      "#qa img[src], #qa audio[src], #qa video[src], #qa source[src]",
    )) {
      const url = new URL(node.src, location.href);
      if (url.origin !== location.origin) continue;
      let filename;
      try {
        filename = decodeURIComponent(url.pathname.split("/").at(-1));
      } catch {
        continue;
      }
      if (!names.includes(filename)) continue;
      if (node instanceof HTMLImageElement) {
        url.searchParams.set("orbit-media", String(Date.now()));
        node.src = url.href;
      } else {
        const player = node.closest("audio,video");
        if (player?.paused && player.error) player.load();
      }
    }
  }
  function replay() {
    if (!side) return;
    const sides = side === "answer" && includeQuestionAudio ? ["question", "answer"] : [side];
    const entries = sides.flatMap((s) => audio[s].map((_, index) => ({ side: s, index })));
    if (nativePlayback) send({ type: "play-sequence", entries });
    else
      window.orbitPlayback.play(
        entries.map((e) => audio[e.side][e.index]),
        (error) => send({ type: "playback-error", error }),
        (playing) => send({ type: "playback-state", playing }),
      );
  }
  window.bridgeCommand = window.pycmd = function (command) {
    if (command === "ans") reveal();
    if (typeof command !== "string") return false;
    if ((review || inline) && /^orbit:face-height:\d{1,8}$/.test(command))
      send({ type: "height", height: Number(command.slice("orbit:face-height:".length)) });
    const match = /^play:([qa]):(\d+)$/.exec(command);
    if (match) playback(match[1] === "q" ? "question" : "answer", [Number(match[2])]);
    return false;
  };
  window.addEventListener("message", function connect(event) {
    if (event.source !== parent || event.data !== "orbit:connect" || !event.ports[0]) return;
    window.removeEventListener("message", connect);
    port = event.ports[0];
    port.onmessage = ({ data }) => {
      if (data.type === "reveal") return reveal();
      if (data.type === "replay") return replay();
      if (data.type === "media") return refreshMedia(data.names);
      if (data.type === "theme" || data.type === "render") {
        const root = document.documentElement;
        if (data.theme === "light" || data.theme === "dark") root.dataset.orbitTheme = data.theme;
        else delete root.dataset.orbitTheme;
      }
      if (data.type !== "render") return;
      // Questions refreshed after an editor save keep the learner's in-progress answer.
      const typed =
        data.review && side === "question" && data.side === side
          ? document.querySelector("input#typeans")?.value
          : undefined;
      if (typed) {
        const root = document.getElementById("qa");
        const restore = new MutationObserver(() => {
          const input = root.querySelector("#typeans");
          if (input instanceof HTMLInputElement) input.value = typed;
          restore.disconnect();
        });
        restore.observe(root, { childList: true });
      }
      review = !!data.review;
      inline = !!data.inline;
      // The width-slider family builds the prompt asynchronously. Preserve
      // its DOM and scripts inside the same reading surface as stock cards.
      const slider =
        review &&
        data.html.includes('class="slidecontainer"') &&
        data.html.includes('id="myRange"') &&
        data.html.includes("slider.oninput") &&
        data.html.includes("querySelector('.card')");
      const styled = !!data.stock || slider;
      document.documentElement.toggleAttribute("data-inline-preview", inline && !!data.stock);
      document.documentElement.toggleAttribute("data-orbit-review", review);
      document.documentElement.toggleAttribute("data-stock-review", review && styled);
      document.documentElement.toggleAttribute("data-stock-preview", !review && !!data.stock);
      document.getElementById("study-css").media = styled ? "all" : "not all";
      let html = data.html;
      if (review && styled) {
        if (data.stock?.extraLength && html.slice(0, -data.stock.extraLength).endsWith("<br>\n")) {
          html =
            html.slice(0, -data.stock.extraLength - 5) +
            '<div class="orbit-cloze-extra">' +
            html.slice(-data.stock.extraLength) +
            "</div>";
        }
        const cloze =
          data.stock?.kind === "cloze" || (slider && html.includes('id="cloze-js-rendered"'))
            ? " data-cloze-card"
            : "";
        html =
          '<div class="orbit-face" data-side="' +
          (data.side === "answer" ? "reviewAnswer" : "reviewQuestion") +
          '"' +
          cloze +
          (slider ? " data-slider-card" : "") +
          ">" +
          html +
          "</div>";
      }
      revision = data.revision;
      side = data.side;
      audio = data.audio;
      navigation = !!data.navigation;
      previewControls = !!data.previewControls;
      nativePlayback = data.nativePlayback;
      includeQuestionAudio = data.replayQuestionOnAnswer;
      window.orbitPlayback.stop();
      if (data.autoplay) {
        if (data.autoplaySequence !== undefined) playEntries(data.autoplaySequence);
        else if (audio[side].length)
          playback(
            side,
            audio[side].map((_, index) => index),
          );
      }
      document.documentElement.classList.toggle("night-mode", data.night);
      // Apply before scripts run as well as in Anki's asynchronous render hook.
      document.body.className = data.bodyClass;
      // The reviewer normally focuses #typeans after showing a question.
      // An inline preview must not take focus from the Browser's selected row.
      if (inline) document.getElementById("qa").inert = true;
      if (side === "question") window._showQuestion(html, "", data.bodyClass);
      else window._showAnswer(html, data.bodyClass);
      // The first DOM mutation happens while Anki still has #qa hidden. Wait
      // for its render job (including scripts and typesetting) to finish.
      window._queueAction(() => {
        if (revision !== data.revision) return;
        if (inline) document.getElementById("qa").inert = false;
        send({ type: "ready" });
        if (review && data.scheduling && side === "question") {
          const renderedRevision = revision;
          window.orbitScheduling.run(data.scheduling).then(
            (states) => {
              if (revision === renderedRevision)
                send({ type: "scheduling-result", turn: data.scheduling.turn, states });
            },
            (error) => {
              if (revision === renderedRevision)
                send({
                  type: "scheduling-error",
                  turn: data.scheduling.turn,
                  error: String(error?.message || error),
                });
            },
          );
        }
      });
    };
    port.start();
  });
  window.addEventListener("keydown", (event) => {
    if (
      !event.isTrusted ||
      event.defaultPrevented ||
      event.repeat ||
      event.isComposing ||
      event.metaKey
    )
      return;
    if (review && !event.shiftKey && event.code === "KeyI" && event.ctrlKey && event.altKey) {
      event.preventDefault();
      send({ type: "info", position: "previous" });
      return;
    }
    if (event.ctrlKey || event.altKey) return;
    if (
      review &&
      side === "question" &&
      event.key === "Enter" &&
      event.target.matches?.("input#typeans")
    ) {
      event.preventDefault();
      reveal();
      return;
    }
    if (event.target.closest?.("input,textarea,select,button,a,[contenteditable]")) return;
    if (previewControls && !event.shiftKey && event.key === "Enter") {
      event.preventDefault();
      send({ type: "navigate", direction: 1 });
      return;
    }
    if (previewControls && !event.shiftKey && event.key === "b") {
      event.preventDefault();
      send({ type: "preview-back-only" });
      return;
    }
    if (review && event.shiftKey && event.code === "KeyA") {
      event.preventDefault();
      send({ type: "auto-advance" });
      return;
    }
    if (review && event.key === "i") {
      event.preventDefault();
      send({ type: "info", position: "current" });
      return;
    }
    if (!event.shiftKey && (event.key === "r" || (review && event.key === "e"))) {
      event.preventDefault();
      if (event.key === "e") send({ type: "edit" });
      else replay();
      return;
    }
    if (
      navigation &&
      !(
        document.documentElement.hasAttribute("data-stock-preview") &&
        event.target instanceof HTMLElement &&
        event.target.closest(".orbit-table-scroll")
      ) &&
      !event.shiftKey &&
      (event.key === "ArrowLeft" || event.key === "ArrowRight")
    ) {
      event.preventDefault();
      send({ type: "navigate", direction: event.key === "ArrowLeft" ? -1 : 1 });
      return;
    }
    if (side === "question" && (event.code === "Space" || event.key === "Enter")) {
      event.preventDefault();
      reveal();
    } else if (
      side === "answer" &&
      (/^[1-4]$/.test(event.key) || (review && (event.code === "Space" || event.key === "Enter")))
    ) {
      event.preventDefault();
      send({ type: "rate", rating: Number(event.key) || 3 });
    }
  });
})();

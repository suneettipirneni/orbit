import { createRoot } from "react-dom/client";
import { createRef } from "react";
import { AnkiCard, type AnkiCardHandle, type RenderedFace } from "@orbit/anki.js/react";

const root = createRoot(document.querySelector("main")!);
const handle = createRef<AnkiCardHandle>();
Object.assign(window, {
  show(
    face: RenderedFace,
    url: string,
    nativeAudio = true,
    review = false,
    scheduling?: { turn: string; program: string },
  ) {
    root.render(
      <AnkiCard
        scheduling={scheduling}
        onSchedulingResult={(states) => {
          document.body.dataset.schedulingResult = JSON.stringify(states);
        }}
        onSchedulingError={(error) => {
          document.body.dataset.schedulingError = error;
        }}
        ref={handle}
        frameUrl={url}
        face={face}
        presentation={review ? "review" : undefined}
        style={{ height: 420 }}
        onPlay={
          nativeAudio
            ? (tag, side, index) => {
                document.body.dataset.play = JSON.stringify({ tag, side });
                const plays = JSON.parse(document.body.dataset.plays || "[]");
                plays.push({ tag, side, index });
                document.body.dataset.plays = JSON.stringify(plays);
              }
            : undefined
        }
        onPlaybackState={(playing) => {
          document.body.dataset.playing = String(playing);
          document.body.dataset.playbackStates =
            (document.body.dataset.playbackStates || "") + (playing ? "1" : "0");
        }}
        onPlaybackError={(error) => {
          document.body.dataset.playbackError = error;
        }}
        onReveal={(value) => {
          document.body.dataset.typed = value;
        }}
        onRate={(value) => {
          document.body.dataset.rating = String(value);
        }}
      />,
    );
  },
  reveal() {
    handle.current?.reveal();
  },
  refreshMedia(names: string[]) {
    handle.current?.refreshMedia(names);
  },
});

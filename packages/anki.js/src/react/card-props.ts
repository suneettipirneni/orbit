import type { CSSProperties, Ref } from "react";
import type { AudioVideoTag, CardSide, RenderedFace } from "../types";

export interface AnkiCardHandle {
  /** Read the live type-answer field and call onReveal. */
  reveal(): void;
  /** Replays the current card's audio. */
  replay(): void;
  /** Refresh installed files without re-rendering or replaying the turn. */
  refreshMedia(names: string[]): void;
}
export interface AnkiCardProps {
  /** Address loaded into the isolated card frame. */
  frameUrl: string;
  /** Rendered side of the current card. */
  face: RenderedFace;
  /** Heading shown to the user. */
  title?: string;
  /** Rendering mode for the card surface. */
  presentation?: "review" | "inline";
  /** Opens information about the displayed card. */
  onShowInfo?: (position: "current" | "previous") => void;
  /** Requests the next automatic review action. */
  onAutoAdvance?: () => void;
  /** Opens the selected item for editing. */
  onEdit?: () => void;
  /** Custom scheduling input for this turn. */
  scheduling?: { turn: string; program: string };
  /** Returns the states produced by custom scheduling. */
  onSchedulingResult?: (states: unknown) => void;
  /** Reports a failure in the scheduling program. */
  onSchedulingError?: (message: string) => void;
  /** Signals that the rendered card is ready. */
  onFaceReady?: (face: RenderedFace) => void;
  /** Reports the measured height of the review content. */
  onStudyHeight?: (height: number) => void;
  /** Reports the measured height of the preview. */
  onPreviewHeight?: (height: number) => void;
  /** Additional CSS classes applied to the rendered element. */
  className?: string;
  /** Inline styles applied to the rendered element. */
  style?: CSSProperties;
  /** Imperative handle exposed to the owner. */
  ref?: Ref<AnkiCardHandle>;
  /** Requests the answer for the current card. */
  onReveal?: (typedAnswer: string) => void;
  /** Requests playback of the supplied media. */
  onPlay?: (tag: AudioVideoTag, side: CardSide, index: number) => void;
  /** Override HTML media/Web Speech playback, for example to enqueue a batch in Anki's native player. */
  onPlaySequence?: (entries: Array<{ tag: AudioVideoTag; side: CardSide; index: number }>) => void;
  /** Browser media/Web Speech sequence state; native playback overrides manage their own state. */
  onPlaybackState?: (playing: boolean) => void;
  /** Reports a failure to play the card's media. */
  onPlaybackError?: (message: string) => void;
  /** Optional preview-only keyboard action; ignored by study and template hosts. */
  onToggleBackOnly?: () => void;
  /** Requests navigation from the current card. */
  onNavigate?: (direction: -1 | 1) => void;
  /** Submits the selected grade for the current card. */
  onRate?: (rating: 1 | 2 | 3 | 4) => void;
}

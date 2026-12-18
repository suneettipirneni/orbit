import type { CSSProperties, Ref } from "react";
import type { AudioVideoTag, CardSide, RenderedFace } from "./types";

export interface AnkiCardHandle {
  /** Read the live type-answer field and call onReveal. */
  reveal(): void;
  replay(): void;
  /** Refresh installed files without re-rendering or replaying the turn. */
  refreshMedia(names: string[]): void;
}
export interface AnkiCardProps {
  frameUrl: string;
  face: RenderedFace;
  title?: string;
  presentation?: "review" | "inline";
  onShowInfo?: (position: "current" | "previous") => void;
  onAutoAdvance?: () => void;
  onEdit?: () => void;
  scheduling?: { turn: string; program: string };
  onSchedulingResult?: (states: unknown) => void;
  onSchedulingError?: (message: string) => void;
  onFaceReady?: (face: RenderedFace) => void;
  onStudyHeight?: (height: number) => void;
  onPreviewHeight?: (height: number) => void;
  className?: string;
  style?: CSSProperties;
  ref?: Ref<AnkiCardHandle>;
  onReveal?: (typedAnswer: string) => void;
  onPlay?: (tag: AudioVideoTag, side: CardSide, index: number) => void;
  /** Override HTML media/Web Speech playback, for example to enqueue a batch in Anki's native player. */
  onPlaySequence?: (entries: Array<{ tag: AudioVideoTag; side: CardSide; index: number }>) => void;
  /** Browser media/Web Speech sequence state; native playback overrides manage their own state. */
  onPlaybackState?: (playing: boolean) => void;
  onPlaybackError?: (message: string) => void;
  /** Optional preview-only keyboard action; ignored by study and template hosts. */
  onToggleBackOnly?: () => void;
  onNavigate?: (direction: -1 | 1) => void;
  onRate?: (rating: 1 | 2 | 3 | 4) => void;
}

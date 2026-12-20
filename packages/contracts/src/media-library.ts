export type MediaKind = "Image" | "SVG" | "Audio" | "Video" | "Other";
export interface MediaFile {
  /** File name within the selected source. */
  name: string;
  /** Discriminator used to interpret this media file. */
  kind: MediaKind;
  /** File size in bytes. */
  size: number;
  /** Last modification time. */
  modified: number;
  /** Version used to distinguish successive snapshots. */
  version: string;
}
export interface MediaUsage {
  /** Notes included in this media usage. */
  notes: (number | string)[];
  /** Number of cards in the current scope. */
  cards: number;
  /** Decks included in this media usage. */
  decks: { name: string; cards: number }[];
  /** Tags included in this media usage. */
  tags: string[];
  /** Note types included in the current scope. */
  noteTypes: string[];
}
interface MediaCollection {
  /** Profile that owns this collection or request. */
  profile: string;
  /** Identifies the collection instance that owns these records. */
  collectionId: string;
}
export interface MediaCommands {
  /** Copy retained attachment. */
  copyRetainedAttachment: {
    input: { cursor: number; digest: string; name: string };
    output: { name: string };
  };
  /** List media. */
  listMedia: { input: { profile: string }; output: MediaFile[] };
  /** Request media usage context. */
  mediaUsageContext: {
    input: MediaCollection;
    output: { databasePath: string; missingDeck: string; revision: number };
  };
  /** Request media usage. */
  mediaUsage: { input: { profile: string; name: string }; output: MediaUsage };
  /** Request media thumbnail. */
  mediaThumbnail: {
    input: { profile: string; name: string };
    output: {
      waveform?: number[];
      seconds?: number;
      excerpt?: string;
      url?: string;
      width?: number;
      height?: number;
    };
  };
  /** Add media. */
  addMedia: { input: { profile: string }; output: string | null };
  /** Replace media. */
  replaceMedia: {
    input: { profile: string; name: string; version: string };
    output: string | null;
  };
}

export type MediaKind = "Image" | "SVG" | "Audio" | "Video" | "Other";
export interface MediaFile {
  name: string;
  kind: MediaKind;
  size: number;
  modified: number;
  version: string;
}
export interface MediaUsage {
  notes: (number | string)[];
  cards: number;
  decks: { name: string; cards: number }[];
  tags: string[];
  noteTypes: string[];
}
interface MediaCollection {
  profile: string;
  collectionId: string;
}
export interface MediaCommands {
  copyRetainedAttachment: {
    input: { cursor: number; digest: string; name: string };
    output: { name: string };
  };
  listMedia: { input: { profile: string }; output: MediaFile[] };
  mediaUsageContext: {
    input: MediaCollection;
    output: { databasePath: string; missingDeck: string; revision: number };
  };
  mediaUsage: { input: { profile: string; name: string }; output: MediaUsage };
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
  addMedia: { input: { profile: string }; output: string | null };
  replaceMedia: {
    input: { profile: string; name: string; version: string };
    output: string | null;
  };
}

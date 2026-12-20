export interface ImportOptions {
  /** Identifier of the deck in the collection. */
  deckId: number | null;
  /** Identifier of the type. */
  typeId: number | null;
  /** Mapping from source positions to destination fields. */
  fields: number[];
  /** Column containing note tags. */
  tagsColumn: number;
  /** Interpret imported field values as HTML. */
  html: boolean;
  /** Policy for handling existing notes. */
  duplicates: number;
  /** Restricts which records the operation can affect. */
  scope: number;
  /** Tags attached to the notes. */
  tags: string;
  /** Tags to apply when updating existing notes. */
  updatedTags: string;
}
export interface TextPreview {
  /** Opaque value identifying the current operation. */
  token: string;
  /** Name identifying this text preview. */
  name: string;
  /** Size of the payload in bytes. */
  bytes: number;
  /** Last modification time. */
  modified: number;
  /** Character separating columns in the imported text. */
  delimiter: number;
  /** Whether the source file specifies its own separator. */
  fixedDelimiter: boolean;
  /** Whether the source file specifies how to interpret markup. */
  fixedHtml: boolean;
  /** Column containing destination deck names. */
  deckColumn: number;
  /** Name of the deck shown to the user. */
  deckName: string;
  /** Column containing note type names. */
  typeColumn: number;
  /** Column containing portable note identifiers. */
  guidColumn: number;
  /** Labels included in this text preview. */
  labels: string[];
  /** Rows in display order. */
  rows: string[][];
  /** Supported note types in the current scope. */
  types: { id: number; name: string; fields: string[] }[];
  /** Import targets include decks hidden from the study-queue overview. */
  decks?: { id: number; name: string }[];
  /** Initial settings for newly created entries. */
  defaults: ImportOptions;
}
export interface ImportReport {
  /** Non-blocking issue to show alongside the result. */
  warning?: string;
  /** Number of matching records located. */
  found: number;
  /** Groups included in this import report. */
  groups: { key: string; label: string; count: number; examples: string[][] }[];
}

export interface ImportCollection {
  /** Profile that owns this collection or request. */
  profile: string;
  /** Identifies the collection instance that owns these records. */
  collectionId: string;
}
export interface TextImportContext {
  /** Supported note types in the current scope. */
  types: TextPreview["types"];
  /** Decks included in this text import context. */
  decks: { id: number; name: string }[];
  /** Deck ID used unless the caller overrides it. */
  defaultDeckId: number;
  /** Type ID used unless the caller overrides it. */
  defaultTypeId: number;
  /** Policy for handling existing notes. */
  duplicates: number;
  /** Restricts which records the operation can affect. */
  scope: number;
}

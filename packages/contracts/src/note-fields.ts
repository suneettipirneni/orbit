export interface FieldSettings {
  /** Typeface used by the field editor. */
  font: string;
  /** Editor font size. */
  size: number;
  /** Use right-to-left text direction. */
  rtl: boolean;
  /** Keep the field value when adding the next note. */
  sticky: boolean;
  /** Edit field contents as plain text. */
  plainText: boolean;
  /** Whether the contents are folded away. */
  collapsed: boolean;
  /** Omit this field from ordinary text searches. */
  excludeFromSearch: boolean;
  /** Supporting text that explains the choice. */
  description: string;
}
export interface SchemaField extends FieldSettings {
  /** Name identifying this schema field. */
  name: string;
  /** Original schema field input before local changes. */
  source: number | null;
  /** Whether the field must have a value. */
  required: boolean;
}
export interface FieldChange {
  /** Identifier of the Anki note type. */
  modelId: number;
  /** Version checked before applying edits to this record. */
  revision: string;
  /** Name identifying this field change. */
  name: string;
  /** Index of the field that determines browser ordering. */
  sortIndex: number;
  /** Note fields in schema order. */
  fields: SchemaField[];
  /** Deletions the user confirmed before applying the schema change. */
  confirmedRemovalCount?: number;
}
export interface FieldDefinition extends FieldChange {
  /** Number of notes in the current scope. */
  notes: number;
  /** Initial settings for newly created entries. */
  defaults: FieldSettings;
}
export interface FieldCommands {
  /** Request field types. */
  fieldTypes: {
    input: Record<string, never>;
    output: { selected: number; models: { id: number; name: string }[] };
  };
  /** Request field definition. */
  fieldDefinition: { input: { modelId: number }; output: FieldDefinition };
  /** Save fields. */
  saveFields: { input: FieldChange; output: void };
}

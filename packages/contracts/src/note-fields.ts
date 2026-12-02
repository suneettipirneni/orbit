export interface FieldSettings {
  font: string;
  size: number;
  rtl: boolean;
  sticky: boolean;
  plainText: boolean;
  collapsed: boolean;
  excludeFromSearch: boolean;
  description: string;
}
export interface SchemaField extends FieldSettings {
  name: string;
  source: number | null;
  required: boolean;
}
export interface FieldChange {
  modelId: number;
  revision: string;
  name: string;
  sortIndex: number;
  fields: SchemaField[];
  confirmedRemovalCount?: number;
}
export interface FieldDefinition extends FieldChange {
  notes: number;
  defaults: FieldSettings;
}
export interface FieldCommands {
  fieldTypes: {
    input: Record<string, never>;
    output: { selected: number; models: { id: number; name: string }[] };
  };
  fieldDefinition: { input: { modelId: number }; output: FieldDefinition };
  saveFields: { input: FieldChange; output: void };
}

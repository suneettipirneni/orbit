import { lazy } from "react";

// Keep lazy component identities stable across profile and screen changes.
export const TimeMachine = lazy(() => import("../time-machine/time-machine"));
export const StudySetLibrary = lazy(() => import("../study-sets/study-set-library"));
export const Statistics = lazy(() =>
  import("../statistics/statistics").then((m) => ({ default: m.Statistics })),
);
export const TypeLibrary = lazy(() =>
  import("../type-library/type-library").then((m) => ({ default: m.TypeLibrary })),
);
export const MediaLibrary = lazy(() =>
  import("../media-library/media-library").then((m) => ({ default: m.MediaLibrary })),
);
export const SettingsScreen = lazy(() =>
  import("../settings/settings-screen").then((m) => ({ default: m.SettingsScreen })),
);
export const SyncScreen = lazy(() =>
  import("../sync/sync-screen").then((m) => ({ default: m.SyncScreen })),
);
export const CollectionTools = lazy(() =>
  import("../collection-tools/collection-tools").then((m) => ({ default: m.CollectionTools })),
);
export const BackupManager = lazy(() =>
  import("../backups/backup-manager").then((m) => ({ default: m.BackupManager })),
);
export const TextImport = lazy(() =>
  import("../text-import/text-import").then((m) => ({ default: m.TextImport })),
);
export const InlineNoteEditor = lazy(() =>
  import("../note-editor/inline-note-editor").then((m) => ({ default: m.InlineNoteEditor })),
);
export const NewDeck = lazy(() =>
  import("../deck-library/new-deck").then((m) => ({ default: m.NewDeck })),
);
export const NoteEditor = lazy(() =>
  import("../note-editor/note-editor").then((m) => ({ default: m.NoteEditor })),
);
export const ExportDialog = lazy(() =>
  import("../export/export-dialog").then((m) => ({ default: m.ExportDialog })),
);
export const FieldManager = lazy(() =>
  import("../field-manager/field-manager").then((m) => ({ default: m.FieldManager })),
);

import { useLayoutEffect } from "react";

import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import { InputGroup } from "@orbit/ui/components/ui/input-group";
import { SourceCompletions } from "./source-completions";
import { sourceDocument, sourceNodes, sourceText, type SourceKind } from "./document";
import { completionKey, editing } from "./editing";

interface Props {
  /** Discriminator used to interpret this source code. */
  kind: SourceKind;
  /** Whether the view is hosted inside another surface. */
  embedded?: boolean;
  /** Human-readable text identifying this control. */
  label: string;
  /** Current value presented by the control. */
  value: string;
  /** Reports the edited value to the owner. */
  change: (value: string) => void;
  /** Note fields in schema order. */
  fields?: string[];
  /** Prevents interaction while keeping the control visible. */
  disabled?: boolean;
  /** Identifier for this source code. */
  id?: string;
  /** Whether to hide this element. */
  hidden?: boolean;
  /** Whether the current input fails validation. */
  invalid?: boolean;
  /** Text direction for the input. */
  dir?: "rtl" | "ltr";
  /** Handles the focus event. */
  onFocus?: () => void;
  /** Supplies the editor instance or clears it on detach. */
  ready?: (editor: Editor | null) => void;
}
function useSyncSource(editor: Editor | null, value: string, kind: SourceKind, disabled: boolean) {
  useLayoutEffect(() => {
    if (!editor) return;
    if (editor.isEditable === disabled) editor.setEditable(!disabled, false);
    if (sourceText(editor.state.doc) !== value)
      editor.commands.setContent(sourceDocument(value, kind), { emitUpdate: false });
  }, [editor, value, kind, disabled]);
}
export function SourceCode({
  kind,
  embedded = false,
  label,
  value,
  change,
  fields = [],
  disabled = false,
  id,
  dir,
  hidden,
  invalid,
  onFocus,
  ready,
}: Props) {
  const editor = useEditor(
    {
      extensions: [...sourceNodes, editing(kind, fields)],
      content: sourceDocument(value, kind),
      editable: !disabled,
      editorProps: {
        attributes: {
          role: "textbox",
          "data-slot": "input-group-control",
          "aria-multiline": "true",
          "aria-invalid": invalid ? "true" : "false",
          "aria-label": label,
          spellcheck: "false",
          autocapitalize: "off",
          class: kind === "field" ? "note-source" : "template-source",
          ...(id ? { id } : {}),
          ...(dir ? { dir } : {}),
        },
      },
      onUpdate: ({ editor }) => change(sourceText(editor.state.doc)),
      onFocus: () => onFocus?.(),
      onCreate: ({ editor }) => ready?.(editor),
      onDestroy: () => ready?.(null),
    },
    [kind, fields.join("\u001f")],
  );
  useSyncSource(editor, value, kind, disabled);
  const menu = useEditorState({
    editor,
    selector: ({ editor }) => (editor ? completionKey.getState(editor.state) : null),
  });
  return (
    <InputGroup
      variant={embedded ? "embedded" : "default"}
      hidden={hidden}
      className="source-code block h-auto"
      data-kind={kind}
    >
      <EditorContent editor={editor} />
      {editor && menu && <SourceCompletions editor={editor} menu={menu} kind={kind} />}
    </InputGroup>
  );
}

export default SourceCode;

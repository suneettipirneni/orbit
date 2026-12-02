import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Slice } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { history, undo, redo } from "@tiptap/pm/history";
import { keymap } from "@tiptap/pm/keymap";
import { sourceDocument, tokenFor, rawToken, type SourceKind } from "./document";
import { highlighting } from "./highlighting";
import { completions } from "./completions";

type Match = NonNullable<ReturnType<typeof completions>>;
export const completionKey = new PluginKey<{ match: Match; index: number } | null>(
  "orbitSourceCompletion",
);

export function insertSource(
  view: EditorView,
  from: number,
  to: number,
  text: string,
  kind: SourceKind,
) {
  const { state } = view;
  const token = tokenFor(text, kind);
  const tr = token
    ? state.tr.replaceWith(from, to, state.schema.nodes.ankiToken.create(token))
    : state.tr.insertText(text, from, to);
  tr.setSelection(TextSelection.create(tr.doc, from + (token ? 1 : text.length)));
  view.dispatch(tr.setMeta(completionKey, "close").scrollIntoView());
}

export function acceptCompletion(editor: Editor, index: number, kind: SourceKind) {
  const menu = completionKey.getState(editor.state);
  const item = menu?.match.options[index];
  if (menu && item) insertSource(editor.view, menu.match.from, menu.match.to, item.insert, kind);
}

export function editing(kind: SourceKind, fields: string[]) {
  return Extension.create({
    name: "sourceEditing",
    priority: 1100,
    addProseMirrorPlugins() {
      const editor = this.editor;
      return [
        history(),
        keymap({ "Mod-z": undo, "Mod-Shift-z": redo, "Mod-y": redo }),
        highlighting(kind),
        new Plugin<{ match: Match; index: number } | null>({
          key: completionKey,
          state: {
            init: () => null,
            apply(tr, previous, _old, next) {
              const meta = tr.getMeta(completionKey);
              if (meta === "close") return null;
              if (typeof meta === "number" && previous) return { ...previous, index: meta };
              if (!tr.docChanged && meta !== "open") return tr.selectionSet ? null : previous;
              const match = completions(next, kind, fields, meta === "open");
              return match ? { match, index: 0 } : null;
            },
          },
          props: {
            clipboardTextSerializer: (slice) =>
              slice.content.textBetween(0, slice.content.size, "\n", rawToken),
            handlePaste(view, event) {
              if (!event.clipboardData) return false;
              const doc = view.state.schema.nodeFromJSON(
                sourceDocument(event.clipboardData.getData("text/plain"), kind),
              );
              view.dispatch(
                view.state.tr
                  .replaceSelection(Slice.maxOpen(doc.content))
                  .setMeta(completionKey, "close")
                  .scrollIntoView(),
              );
              return true;
            },
            handleDoubleClickOn(view, _pos, node, nodePos, _event, direct) {
              if (!direct || node.type.name !== "ankiToken") return false;
              const tr = view.state.tr.insertText(rawToken(node), nodePos, nodePos + 1);
              view.dispatch(
                tr
                  .setSelection(
                    TextSelection.create(tr.doc, nodePos + 2, nodePos + node.attrs.raw.length - 2),
                  )
                  .setMeta(completionKey, "close"),
              );
              return true;
            },
            handleTextInput(view, from, to, text) {
              if (kind === "css" || kind === "javascript" || text !== "}" || view.composing)
                return false;
              const pos = view.state.doc.resolve(from);
              const before = pos.parent.textBetween(0, pos.parentOffset, "", "\uFFFC");
              const raw = /\{\{[^{}]+\}\}$/u.exec(before + text)?.[0];
              if (!raw || !tokenFor(raw, kind)) return false;
              insertSource(view, from - raw.length + 1, to, raw, kind);
              return true;
            },
            handleDOMEvents: {
              blur(view) {
                if (completionKey.getState(view.state))
                  view.dispatch(view.state.tr.setMeta(completionKey, "close"));
                return false;
              },
            },
            handleKeyDown(view, e) {
              if (view.composing || e.isComposing) return false;
              if (e.ctrlKey && e.code === "Space") {
                view.dispatch(view.state.tr.setMeta(completionKey, "open"));
                return true;
              }
              const menu = completionKey.getState(view.state);
              if (menu && !e.ctrlKey && !e.metaKey) {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  view.dispatch(view.state.tr.setMeta(completionKey, "close"));
                  return true;
                }
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  const length = menu.match.options.length;
                  view.dispatch(
                    view.state.tr.setMeta(
                      completionKey,
                      (menu.index + (e.key === "ArrowDown" ? 1 : -1) + length) % length,
                    ),
                  );
                  return true;
                }
                if (e.key === "Enter" || e.key === "Tab") {
                  acceptCompletion(editor, menu.index, kind);
                  return true;
                }
              }
              const { from, to, $from } = view.state.selection;
              const atom = $from.nodeBefore;
              if (e.key === "Backspace" && from === to && atom?.type.name === "ankiToken") {
                insertSource(view, from - 1, to, rawToken(atom).slice(0, -1), kind);
                return true;
              }
              return false;
            },
          },
        }),
      ];
    },
  });
}

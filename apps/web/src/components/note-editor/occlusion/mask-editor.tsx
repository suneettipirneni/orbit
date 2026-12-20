import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../../lib/async-content";
import { MaskTextFields } from "./mask-text-fields";
import { MaskAssignment } from "./mask-assignment";
import { useReducer } from "react";
import { Code2 } from "lucide-react";
import { MaskToolbar } from "./mask-toolbar";
import { MaskImagePicker } from "./mask-image-picker";
import { SelectField } from "@orbit/ui/components/select-field";
import { Button } from "@orbit/ui/button";
import { Field, FieldError, FieldLabel } from "@orbit/ui/components/ui/field";
import { Textarea } from "@orbit/ui/components/ui/textarea";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { nextClozeNumber } from "../field-format";
import { useMaskImage } from "./mask-image";
import { MaskCanvas } from "./mask-canvas";
import { MaskRotation } from "./mask-rotation";
import {
  appendMask,
  assignMask,
  setCovered,
  readMasks,
  replaceMask,
  type Box,
  type Mask,
  type Shape,
} from "./masks";

interface State {
  /** Current editing tool. */
  tool: Shape | "select";
  /** Current selection in the mask editor. */
  selected?: number;
  /** Original mask editor input before local changes. */
  source: boolean;
  /** Hide the others in the mask editor. */
  hideOthers: boolean;
  /** Group containing the current item. */
  group: number;
  /** Operation available to undo. */
  undo: string[];
  /** Operation available to redo. */
  redo: string[];
}
interface Props {
  /** Marks the element being edited. */
  activate: () => void;
  /** Image displayed behind the annotations. */
  image: string;
  /** Shapes hiding portions of the image. */
  masks: string;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Applies the new image. */
  changeImage: (value: string) => void;
  /** Applies the new masks. */
  changeMasks: (value: string) => void;
  /** Reports whether image upload is in progress. */
  uploading: (busy: boolean) => void;
  /** Reports an error to the surrounding view. */
  report: (message: string) => void;
}
export function MaskEditor({
  activate,
  image: html,
  masks: source,
  disabled,
  changeImage,
  changeMasks,
  uploading,
  report,
}: Props) {
  const { source: read, image, error, name } = useMaskImage(html);
  const { masks, other, ordinals, covered, total } = readMasks(source, image ?? undefined);
  const [s, patch] = useReducer((s: State, p: Partial<State>) => ({ ...s, ...p }), {
    tool: "rect",
    source: false,
    hideOthers: true,
    group: 0,
    undo: [],
    redo: [],
  });
  const group = ordinals.includes(s.group) ? s.group : 0;
  const hide = total ? covered === total : s.hideOthers;
  const selected = masks.find((m) => m.start === s.selected);
  function commit(next: string, selected?: number) {
    if (next === source) return;
    patch({ selected, undo: [...s.undo.slice(-49), source], redo: [] });
    changeMasks(next);
  }
  function add(box: Box) {
    const next = s.tool === "text" ? 0 : group || nextClozeNumber([source]);
    if (next > 65535) {
      report("This note has reached the cloze number limit.");
      return;
    }
    commit(
      appendMask(
        source,
        s.tool === "select" ? "rect" : s.tool,
        next,
        s.tool === "text" ? { ...box, text: "Label", fs: 0.08, scale: 1 } : box,
        hide,
      ),
      source.length,
    );
  }
  function change(mask: Mask, box?: Box) {
    commit(replaceMask(source, mask, box), box ? mask.start : undefined);
  }
  function history(direction: "undo" | "redo") {
    const stack = s[direction];
    const value = stack.at(-1);
    if (value === undefined) return;
    const other = direction === "undo" ? "redo" : "undo";
    patch({ [direction]: stack.slice(0, -1), [other]: [...s[other], source], selected: undefined });
    changeMasks(value);
  }
  return (
    <section
      onFocusCapture={activate}
      onPointerDownCapture={activate}
      aria-label="Image occlusion masks"
      className="grid min-w-0 gap-2 border-b px-3.5 py-2"
    >
      <MaskImagePicker
        name={name}
        hasImage={!!html}
        disabled={disabled}
        changeImage={changeImage}
        uploading={uploading}
        report={report}
      />
      {error && <FieldError>{error}</FieldError>}
      {name && (
        <Read
          source={read}
          fallback={<Skeleton role="status" aria-label="Loading image" className="h-48 w-full" />}
          failure={() => null}
        >
          {(image) =>
            image && (
              <>
                <MaskToolbar
                  tool={s.tool}
                  choose={(tool) => patch({ tool })}
                  selected={selected}
                  disabled={disabled}
                  canUndo={!!s.undo.length}
                  canRedo={!!s.redo.length}
                  history={history}
                  remove={() => selected && change(selected)}
                  add={() => {
                    add({
                      x: 0.35,
                      y: 0.35,
                      w: 0.3,
                      h: 0.2,
                      ...(s.tool === "polygon"
                        ? {
                            points: [
                              { x: 0.5, y: 0 },
                              { x: 1, y: 1 },
                              { x: 0, y: 1 },
                            ],
                          }
                        : {}),
                    });
                    patch({ tool: "select" });
                  }}
                />
                <MaskCanvas
                  key={s.tool + image.url}
                  image={image}
                  masks={masks}
                  selected={s.selected}
                  disabled={disabled}
                  select={(selected) => patch({ selected })}
                  tool={s.tool}
                  add={add}
                  change={change}
                />
                {selected?.shape === "text" && (
                  <MaskTextFields
                    mask={selected}
                    disabled={disabled}
                    change={(box) => change(selected, box)}
                  />
                )}
                <p className="text-caption text-muted-foreground">
                  {s.tool === "select"
                    ? selected?.shape === "text"
                      ? "Drag the label or use arrow keys to position it. Edit its text and size below."
                      : selected?.shape === "polygon"
                        ? "Drag corners to reshape. Click an edge dot to add a corner. Focus a corner and press Delete to remove it; arrow keys adjust it."
                        : "Drag a mask to move it or drag its corner to resize. Arrow keys move it. Shift + arrow keys resize it."
                    : s.tool === "text"
                      ? "Click the image to place a text label."
                      : s.tool === "polygon"
                        ? "Click to place corners. Click the first point or press Enter to finish. Escape cancels."
                        : "Drag across the image to draw a mask."}
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  {selected && (
                    <MaskAssignment
                      mask={selected}
                      cards={ordinals}
                      next={nextClozeNumber([source])}
                      disabled={disabled}
                      change={(cards) =>
                        commit(assignMask(source, selected, cards), selected.start)
                      }
                    />
                  )}
                  {selected && (
                    <MaskRotation
                      mask={selected}
                      disabled={disabled}
                      change={(angle) => change(selected, { ...selected, angle })}
                    />
                  )}
                  <Field orientation="horizontal" className="w-fit">
                    <FieldLabel htmlFor="next-mask-card">Next mask</FieldLabel>
                    <SelectField
                      id="next-mask-card"
                      value={group}
                      items={[
                        { value: 0, label: "New card" },
                        ...ordinals.map((n) => ({ value: n, label: "Card " + n })),
                      ]}
                      onValueChange={(v) => patch({ group: Number(v) })}
                      disabled={disabled}
                    />
                  </Field>
                  <Field orientation="horizontal" className="w-fit">
                    <Checkbox
                      id="mask-hide-others"
                      disabled={disabled}
                      indeterminate={covered > 0 && covered < total}
                      checked={hide}
                      onCheckedChange={(checked) => {
                        patch({ hideOthers: !!checked });
                        commit(setCovered(source, !!checked));
                      }}
                    />
                    <FieldLabel htmlFor="mask-hide-others">Cover inactive masks</FieldLabel>
                  </Field>
                </div>
              </>
            )
          }
        </Read>
      )}
      {other > 0 && (
        <p className="text-control text-muted-foreground">
          {other} imported {other === 1 ? "shape is" : "shapes are"} available in mask source and
          card preview.
        </p>
      )}
      {(image || source || s.source) && (
        <div>
          <Button
            size="sm"
            type="button"
            variant="ghost"
            aria-expanded={s.source}
            onClick={() => patch({ source: !s.source })}
          >
            <Code2 />
            Mask source
          </Button>
          {s.source && (
            <Field>
              <FieldLabel htmlFor="mask-source" className="sr-only">
                Mask source
              </FieldLabel>
              <Textarea
                id="mask-source"
                className="font-mono"
                value={source}
                disabled={disabled}
                onChange={(e) => commit(e.target.value)}
              />
            </Field>
          )}
        </div>
      )}
    </section>
  );
}

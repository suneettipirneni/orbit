# Rotated polygon corner editing

Image Occlusion now exposes Rotation for polygons and supports editing their corners at any saved angle. The existing stock Rotation field and corner/edge controls are reused.

Anki stores rotation in 0.036-degree increments around the shape origin. Pointer and keyboard displacements are interpreted in image axes. The editor converts them to local polygon coordinates using the actual image aspect ratio, rebases the polygon bounds, and moves its rotation origin by the corresponding rotated offset. This preserves every untouched corner's displayed position. Inserted corners split the existing edge; removal retains the remaining vertices and rejects degenerate polygons.

Verification:

- `pnpm check`: formatting, lint and eight type checks passed.
- Twelve mask/polygon geometry tests passed, including concave polygons, square/landscape/portrait images, positive/negative/right-angle rotations, image-boundary clamping, insertion/removal and serialized round trips.
- Packaged `image-occlusion.ts` verifies rotated corner keyboard displacement in actual screen coordinates, pointer dragging, corner insertion/removal, undo/redo, shared assignments, save/reopen, copying and review.
- Native `GetImageOcclusionNote` readback verifies both shared polygon instances in both notes retain angle 500 (18 degrees).
- Actual editor screenshot inspected: `design/evidence/rotated-polygon/editor.png`.
- Rebuilt Mac artifact: `apps/desktop/dist/Orbit.app`, build 335.12.17. Installed Applications copy unchanged.

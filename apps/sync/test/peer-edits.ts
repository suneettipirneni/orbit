import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import type { CoreCollection } from "@orbit/anki-core";
import { organizeCommands } from "../../../packages/collection/src/native/decks/organize.ts";
import { answer } from "./backlog-fixture.ts";

// The expected label must differ on every step. Otherwise an old paint
// could satisfy a new wait even with the relay unplugged.
export function workload(mode: string, writer: CoreCollection, count: number) {
  if (mode === "rename") {
    const commands = organizeCommands(writer);
    const name = (i: number) => "Algebra " + (i + 1);
    return {
      prepare(i: number) {
        const { ticket } = commands.organizeDeckOptions({ deckId: 1 });
        return {
          expected: name(i),
          save() {
            commands.organizeDeck({ ticket, name: name(i), parentId: null, parentPath: "" });
          },
        };
      },
      verify(reader: string) {
        using check = new DatabaseSync(join(reader, "collection.anki2"), { readOnly: true });
        assert.equal(
          check.prepare("SELECT name FROM decks WHERE id=1").get()?.name,
          name(count - 1),
        );
      },
    };
  }
  assert.equal(mode, "grade");
  const cards = writer.query("SELECT id FROM cards ORDER BY id DESC LIMIT ?", [count]);
  assert.equal(cards.length, count);
  return {
    prepare(i: number) {
      return {
        expected: i + 1,
        save() {
          answer(writer, cards[i][0], Date.now());
        },
      };
    },
    verify(reader: string) {
      // A counter alone cannot prove that the correct cards advanced.
      // Compare each new history entry and its resulting schedule on disk.
      using check = new DatabaseSync(join(reader, "collection.anki2"), { readOnly: true });
      const sql = `SELECT r.id,r.cid,r.ease,r.time,c.queue,c.due,c.ivl,c.reps,c.lapses,c.data
        FROM revlog r JOIN cards c ON c.id=r.cid ORDER BY r.id DESC LIMIT ?`;
      const rows = writer.query(sql, [count]);
      assert.equal(rows.length, count);
      assert.deepEqual(
        check
          .prepare(sql)
          .all(count)
          .map((row) => Object.values(row)),
        rows,
      );
    },
  };
}

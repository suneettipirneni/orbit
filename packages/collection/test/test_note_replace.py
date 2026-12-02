import sys
import tempfile
import unittest
from pathlib import Path
from anki.collection import Collection
sys.path.insert(0, str(Path(__file__).resolve().parent / "oracle"))
import note_replace as replace


class NoteReplaceTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.col = Collection(str(Path(directory.name) / "test.anki2"))
        self.addCleanup(self.col.close)
        self.a = self.note("Orbit 24")
        self.b = self.note("Orbit 25")

    def note(self, front):
        n = self.col.new_note(self.col.models.by_name("Basic (and reversed card)"))
        n.fields = [front, "<b>ORBIT</b>"]
        n.tags = ["science::orbit", "planets"]
        self.col.add_note(n, 1)
        return n

    def draft(self, mode, ids, **kw):
        scope = replace.options(self.col, {"mode":mode,"ids":ids})
        return dict(ticket=scope["ticket"], target="field", field="Front", search="orbit", replacement="planet", regex=False, matchCase=False) | kw

    def test_selected_siblings_replace_once_and_undo(self):
        self.assertEqual(replace.options(self.col,{"mode":"cards","ids":self.a.card_ids()})["notes"],1)
        args=self.draft("cards",self.a.card_ids(),regex=True, search=r"orbit (\d+)", replacement="$1 planets")
        schedules = self.col.db.all("select id,did,due,ivl,reps from cards order by id")
        first=replace.apply(self.col,args).value
        self.assertEqual(first, {"count":1,"canUndo":True})
        self.assertEqual(replace.apply(self.col,args).value,first)
        self.assertEqual(self.col.get_note(self.a.id).fields,["24 planets","<b>ORBIT</b>"])
        self.assertEqual(self.col.get_note(self.b.id).fields,self.b.fields)
        self.assertEqual(self.col.db.all("select id,did,due,ivl,reps from cards order by id"),schedules)
        replace.tickets.undo(self.col,args["ticket"])
        self.assertEqual(self.col.get_note(self.a.id).fields,self.a.fields)

    def test_collection_scope_is_frozen_and_empty_replacement_removes_tags(self):
        args=self.draft("collection",[],target="tags",field="",search="^science::.*",replacement="",regex=True)
        outside=self.note("Added later")
        self.assertEqual(replace.apply(self.col,args).value["count"],2)
        self.assertEqual(self.col.get_note(self.a.id).tags,["planets"])
        self.assertCountEqual(self.col.get_note(outside.id).tags,outside.tags)
        replace.tickets.undo(self.col,args["ticket"])
        self.assertCountEqual(self.col.get_note(self.a.id).tags,self.a.tags)

    def test_invalid_regex_retry_and_noop(self):
        args=self.draft("notes",[self.a.id],search="(",regex=True)
        with self.assertRaises(Exception):
            replace.apply(self.col,args)
        result=replace.apply(self.col,args | {"regex":False,"matchCase":True,"search":"orbit"}).value
        self.assertEqual(result,{"count":0,"canUndo":False})
        with self.assertRaises(ValueError):
            replace.tickets.undo(self.col,args["ticket"])

    def test_exact_scope_all_fields_and_stale(self):
        with self.assertRaises(ValueError):
            replace.options(self.col,{"mode":"notes","ids":[]})
        args=self.draft("notes",[self.a.id,self.b.id],target="allFields",field="")
        self.col.remove_notes([self.b.id])
        with self.assertRaises(ValueError):
            replace.apply(self.col,args)
        args=self.draft("notes",[self.a.id],target="allFields",field="")
        replace.apply(self.col,args)
        self.assertEqual(self.col.get_note(self.a.id).fields,["planet 24","<b>planet</b>"])
        self.note("Later")
        with self.assertRaisesRegex(ValueError,"newer undo"):
            replace.tickets.undo(self.col,args["ticket"])

from copy import deepcopy
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

from anki.collection import Collection
sys.path.insert(0,str(Path(__file__).resolve().parent / "oracle"))
from editor_oracle import definition
from field_schema import save_fields
from note_creation import create_note
from creation_oracle import creation_options
from editor_oracle import editable_note


class FieldSchemaTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.col = Collection(self.temp.name+"/collection.anki2")
        self.model = self.col.models.by_name("Basic")
        self.id = self.model["id"]
        self.note = self.col.new_note(self.model)
        self.note.fields = ["Question", "Answer"]
        self.col.add_note(self.note, 1)

    def tearDown(self):
        self.col.close()
        self.temp.cleanup()

    def test_migration_sorting_templates_properties_and_one_step_undo(self):
        col=self.col
        base=definition(col,self.id)
        edit=deepcopy(base)
        front,back=edit["fields"]
        front["name"]="Prompt"
        back.update(name="Response",size=17,rtl=True,collapsed=True,plainText=True,description="Explain the answer.")
        new={**base["defaults"],"source":None,"name":"Attribution","required":False}
        edit.update(name="Observations",fields=[back,new,front],sortIndex=1)
        ids=list(self.note.card_ids())
        save_fields(col,edit)
        current=col.models.get(self.id)
        self.assertEqual(current["sortf"],1)
        self.assertEqual(current["tmpls"][0]["qfmt"],"{{Prompt}}")
        self.assertIn("{{Response}}",current["tmpls"][0]["afmt"])
        self.assertEqual(col.get_note(self.note.id).fields,["Answer","","Question"])
        self.assertEqual(editable_note(col,ids[0])["fields"][0]["size"],17)
        self.assertEqual(list(col.get_note(self.note.id).card_ids()),ids)
        with self.assertRaisesRegex(ValueError,"changed"):
            save_fields(col,edit)
        col.undo()
        self.assertEqual(col.get_note(self.note.id).items(),[("Front","Question"),("Back","Answer")])
        self.assertEqual(col.models.get(self.id)["name"],"Basic")
        self.assertEqual(col.models.get(self.id)["sortf"],0)

    def test_removed_values_and_confirmation_are_scoped_to_current_notes(self):
        col=self.col
        edit=definition(col,self.id)
        edit["fields"].pop()
        for count in (None,0):
            with self.assertRaisesRegex(ValueError,"current note count"):
                save_fields(col,{**edit,"confirmedRemovalCount":count})
        save_fields(col,{**edit,"confirmedRemovalCount":1})
        self.assertEqual(col.get_note(self.note.id).fields,["Question"])
        col.undo()
        self.assertEqual(col.get_note(self.note.id).fields,["Question","Answer"])
        cloze=definition(col,col.models.by_name("Cloze")["id"])
        cloze["fields"].pop(0)
        with self.assertRaisesRegex(ValueError,"required"):
            save_fields(col,{**cloze,"confirmedRemovalCount":0})

    def test_field_identity_validation_and_sticky_input(self):
        col=self.col
        base=definition(col,self.id)
        for change in ({"name":"front"},{"name":"bad:name"},{"source":0}):
            edit=deepcopy(base)
            edit["fields"][1].update(change)
            with self.assertRaises(ValueError):
                save_fields(col,edit)
        edit=deepcopy(base)
        edit["fields"][1].update(sticky=True,excludeFromSearch=True)
        edit["sortIndex"]=1
        save_fields(col,edit)
        self.assertEqual(col.db.scalar("select sfld from notes where id=?",self.note.id),"Answer")
        create_note(col,{"deckId":1,"modelId":self.id,"names":["Front","Back"],"fields":["Equinox","Carry this"],"tags":"","guid":"new0001"})
        model=next(m for m in creation_options(col)["models"] if m["id"]==self.id)
        self.assertEqual([f["html"] for f in model["fields"]],["","Carry this"])

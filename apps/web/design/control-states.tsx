import { Button } from "@orbit/ui/button";
import { Input } from "@orbit/ui/components/ui/input";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { SelectField } from "@orbit/ui/components/select-field";
import { Field, FieldLabel } from "@orbit/ui/components/ui/field";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@orbit/ui/components/ui/tabs";
import { useState } from "react";

export function ControlStates() {
  const [format, setFormat] = useState("apkg");
  return (
    <div className="state-board">
      <h3>Action emphasis</h3>
      <div className="state-examples">
        <Button>Study deck</Button>
        <Button variant="secondary">Preview</Button>
        <Button variant="outline">Cancel</Button>
        <Button variant="ghost">More</Button>
        <Button disabled>Saving…</Button>
      </div>
      <h3>Fields</h3>
      <div className="field-samples">
        <Field>
          <FieldLabel htmlFor="normal-name">Deck name</FieldLabel>
          <Input id="normal-name" defaultValue="Astronomy" />
        </Field>
        <Field>
          <FieldLabel htmlFor="example-type">File type</FieldLabel>
          <SelectField
            id="example-type"
            size="default"
            className="w-full"
            value={format}
            onValueChange={setFormat}
            items={[
              { label: "Deck package", value: "apkg" },
              { label: "Plain text", value: "txt" },
            ]}
          />
        </Field>
        <Field data-invalid>
          <FieldLabel htmlFor="invalid-name">Required name</FieldLabel>
          <Input id="invalid-name" aria-invalid placeholder="Enter a name" />
        </Field>
        <Field>
          <FieldLabel htmlFor="locked-profile">Current profile</FieldLabel>
          <Input disabled value="User 1" id="locked-profile" />
        </Field>
      </div>
      <h3>Segmented tabs</h3>
      <Tabs defaultValue="daily">
        <TabsList activateOnFocus variant="segmented" aria-label="Sample review breakdown">
          <TabsTrigger value="daily">Daily</TabsTrigger>
          <TabsTrigger value="responses">Responses</TabsTrigger>
          <TabsTrigger value="hourly">Hourly</TabsTrigger>
        </TabsList>
        <TabsContent value="daily">Reviews by study day</TabsContent>
        <TabsContent value="responses">Answers by rating</TabsContent>
        <TabsContent value="hourly">Accuracy by local hour</TabsContent>
      </Tabs>
      <h3>Selection</h3>
      <div className="state-examples">
        <label>
          <Checkbox defaultChecked /> Selected
        </label>
        <label>
          <Checkbox /> Unselected
        </label>
        <label>
          <Checkbox indeterminate /> Partial selection
        </label>
      </div>
    </div>
  );
}

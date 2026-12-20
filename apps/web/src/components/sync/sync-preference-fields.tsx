import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@orbit/ui/components/ui/input-group";
import { Switch } from "@orbit/ui/components/ui/switch";
import type { SyncSettings } from "@orbit/contracts";

interface SyncPreferenceFieldsProps {
  /** Starting value before any local edits. */
  initial: SyncSettings;
  /** Server address used for synchronization. */
  endpoint: string;
  /** Media resources associated with the collection. */
  media: boolean;
  /** Updates the endpoint for this view. */
  setEndpoint: (url: string) => void;
  /** Updates the media for this view. */
  setMedia: (enabled: boolean) => void;
}

export function SyncPreferenceFields({
  initial,
  endpoint,
  media,
  setEndpoint,
  setMedia,
}: SyncPreferenceFieldsProps) {
  return (
    <FieldGroup className="gap-3">
      <div className="divide-y divide-line">
        <Field orientation="horizontal" className="min-h-8">
          <FieldLabel htmlFor="sync-automatic">Sync on profile open and close</FieldLabel>
          <Switch
            id="sync-automatic"
            name="automatic"
            size="sm"
            defaultChecked={initial.automatic}
          />
        </Field>
        <Field orientation="horizontal" className="min-h-8">
          <FieldLabel htmlFor="sync-media">Sync media files</FieldLabel>
          <Switch id="sync-media" size="sm" checked={media} onCheckedChange={setMedia} />
        </Field>
      </div>
      <div className="grid min-w-0 grid-cols-2 gap-2.5">
        <Field className="min-w-0 gap-1">
          <FieldLabel htmlFor="sync-period">Media sync interval</FieldLabel>
          <InputGroup>
            <InputGroupInput
              id="sync-period"
              name="periodicMinutes"
              type="number"
              required
              min={0}
              step={1}
              defaultValue={initial.periodicMinutes}
              disabled={!media}
              aria-describedby="sync-period-hint"
            />
            <InputGroupAddon align="inline-end">
              <InputGroupText>min</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
          <FieldDescription id="sync-period-hint">0 disables the interval.</FieldDescription>
        </Field>
        <Field className="min-w-0 gap-1">
          <FieldLabel htmlFor="sync-timeout">Network timeout</FieldLabel>
          <InputGroup>
            <InputGroupInput
              id="sync-timeout"
              name="timeoutSeconds"
              type="number"
              required
              min={30}
              max={99999}
              step={1}
              defaultValue={initial.timeoutSeconds}
            />
            <InputGroupAddon align="inline-end">
              <InputGroupText>sec</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
        </Field>
      </div>
      <Field className="gap-1">
        <FieldLabel htmlFor="sync-endpoint">Custom server URL</FieldLabel>
        <Input
          id="sync-endpoint"
          name="endpoint"
          type="url"
          value={endpoint}
          onChange={(event) => setEndpoint(event.target.value)}
          placeholder="AnkiWeb (default)"
          autoCapitalize="none"
          spellCheck={false}
        />
      </Field>
      <Field orientation="horizontal" className="pt-3">
        <Checkbox id="sync-full" name="fullSync" aria-describedby="sync-full-hint" />
        <FieldContent>
          <FieldLabel htmlFor="sync-full">Require a full sync</FieldLabel>
          <FieldDescription id="sync-full-hint">
            On the next sync, choose which collection to keep.
          </FieldDescription>
        </FieldContent>
      </Field>
    </FieldGroup>
  );
}

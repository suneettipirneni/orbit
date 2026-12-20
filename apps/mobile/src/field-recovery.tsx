import { Suspense } from "react";
import { Text, View } from "react-native";
import { useFieldRecovery, useFieldVersions, type RecoveryField } from "@orbit/study-sync/react";
import { attachments as host } from "./sync";
import { Button, s } from "./ui";

export function FieldRecovery(props: RecoveryField) {
  const { available, open, toggle, files, error, change } = useFieldRecovery(props);
  if (!available) return null;
  return (
    <View style={{ gap: 8 }}>
      <Button
        secondary
        disabled={props.disabled}
        label={open ? "Hide saved versions" : "Saved versions"}
        press={toggle}
      />
      {open && (
        <>
          <Text style={s.sub}>
            Choose a copy for this field. Save the note to apply it. Other notes keep their files.
          </Text>
          {error !== undefined ? (
            <Text accessibilityRole="alert" style={s.sub}>
              Couldn’t read the field. Reopen saved versions to retry.
            </Text>
          ) : !files ? (
            <Text style={s.sub}>Reading field…</Text>
          ) : (
            !files.length && <Text style={s.sub}>No supported files in this field.</Text>
          )}
          {files?.map((name) => (
            <View key={name} style={{ gap: 8 }}>
              <Text style={s.label} selectable>
                {name}
              </Text>
              <Suspense fallback={<Text style={s.sub}>Reading saved versions…</Text>}>
                <Versions {...props} name={name} change={change} />
              </Suspense>
            </View>
          ))}
        </>
      )}
    </View>
  );
}

interface VersionsProps extends RecoveryField {
  /** File name within the selected source. */
  name: string;
}

export function Versions(props: VersionsProps) {
  const { entries, retry, older, newest, disabled, failed } = useFieldVersions(
    host,
    props,
    props.name,
  );
  if (!entries) return <Button secondary label="Retry saved versions" press={retry} />;
  if (!entries.length) return <Text style={s.sub}>No saved versions for this file.</Text>;
  return (
    <>
      {entries.map(({ cursor, choices }) => (
        <View key={cursor} style={{ gap: 8 }}>
          <Text style={s.sub}>Change {cursor}</Text>
          {choices.map(({ label, apply }) => (
            <Button key={label} secondary disabled={disabled} label={label} press={apply} />
          ))}
        </View>
      ))}
      {failed && (
        <Text accessibilityRole="alert" style={s.sub}>
          Couldn’t verify this copy. Your field is unchanged.
        </Text>
      )}
      {newest && <Button disabled={disabled} secondary label="Newest" press={newest} />}
      {older && <Button disabled={disabled} secondary label="Older" press={older} />}
    </>
  );
}

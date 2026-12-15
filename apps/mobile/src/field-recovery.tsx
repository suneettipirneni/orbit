import { Suspense } from "react";
import { Text, View } from "react-native";
import {
  useFieldRecovery,
  useFieldVersions,
  type RecoveryField,
  type RecoveryHost,
} from "@orbit/study-sync/react";
import { db } from "./collection";
import { Button, s } from "./ui";

const host: RecoveryHost = {
  read: async (before, _signal, name) =>
    JSON.parse(await db.orbitMediaConflictPage(before, name ?? null)),
  copy: ({ cursor, name, digest }) => db.recoverMediaConflict(cursor, name, digest),
};

export function FieldRecovery(props: RecoveryField) {
  const { available, open, setOpen, files, error } = useFieldRecovery(props.html);
  if (!available) return null;
  return (
    <View style={{ gap: 8 }}>
      <Button
        secondary
        disabled={props.disabled}
        label={open ? "Hide saved versions" : "Saved versions"}
        press={() => setOpen(!open)}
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
                <Versions
                  {...props}
                  name={name}
                  change={(html) => {
                    props.change(html);
                    setOpen(false);
                  }}
                />
              </Suspense>
            </View>
          ))}
        </>
      )}
    </View>
  );
}

function Versions(props: RecoveryField & { name: string }) {
  const { page, retry, older, newest, copy } = useFieldVersions(host, props, props.name);
  if (!page) return <Button secondary label="Retry saved versions" press={retry} />;
  if (!page.entries.length) return <Text style={s.sub}>No saved versions for this file.</Text>;
  const disabled = props.disabled || copy.pending;
  return (
    <>
      {page.entries.map(({ cursor, previous, incoming }) => (
        <View key={cursor} style={{ gap: 8 }}>
          <Text style={s.sub}>Change {cursor}</Text>
          {(
            [
              ["earlier", previous],
              ["later", incoming],
            ] as const
          ).map(
            ([label, digest]) =>
              digest && (
                <Button
                  key={label}
                  secondary
                  disabled={disabled}
                  label={"Use " + label + " version"}
                  press={() => void copy.run({ cursor, digest }).catch(() => undefined)}
                />
              ),
          )}
        </View>
      ))}
      {copy.error !== undefined && (
        <Text accessibilityRole="alert" style={s.sub}>
          Couldn’t verify this copy. Your field is unchanged.
        </Text>
      )}
      {newest && <Button disabled={disabled} secondary label="Newest" press={newest} />}
      {older && <Button disabled={disabled} secondary label="Older" press={older} />}
    </>
  );
}

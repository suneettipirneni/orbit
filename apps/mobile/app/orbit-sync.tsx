import { installSnapshot } from "../src/sync";
import { router, Stack } from "expo-router";
import { useState } from "react";
import { Linking, ScrollView, Text } from "react-native";
import { beginLogin, pollLogin, type Login, type Challenge } from "@orbit/study-sync/provision";
import type { Invitation } from "@orbit/study-sync/pairing";
import type { SyncAccount } from "@orbit/contracts";
import { useButtonAction, withCleanup } from "@orbit/react-hooks";
import { Button, s } from "../src/ui";
import { db, message } from "../src/collection";
import { accountFor, mobileCode, provision } from "../src/provision";
import { PairingCamera, PrivateCode } from "../src/pairing-camera";

export function OrbitSync() {
  const [challenge, setChallenge] = useState<Challenge>();
  const [session, setSession] = useState<{ login: Login; account: SyncAccount }>();
  const [scanning, scan] = useState(false);
  const [invite, setInvite] = useState<Invitation>();
  const [value, show] = useState("");
  const [done, complete] = useState(false);
  const [status, progress] = useState("");
  const [error, fail] = useState("");
  const { pending, run } = useButtonAction();
  const paired = db.hasOrbitProfile();
  function perform(work: () => Promise<void>) {
    run(async () => {
      fail("");
      await withCleanup(
        async () => {
          try {
            await work();
          } catch (e) {
            fail(message(e));
          }
        },
        () => {
          progress("");
        },
      );
    });
  }
  async function verify() {
    if (!challenge) return;
    if (Date.now() >= challenge.expires) setChallenge(undefined);
    const login = await pollLogin(challenge);
    if (!login) throw Error("Finish approval in Safari, then try again.");
    setChallenge(undefined);
    setSession({ login, account: await accountFor(login) });
  }
  return (
    <>
      <Stack.Screen options={{ gestureEnabled: !pending, headerTransparent: false }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon="xmark"
          accessibilityLabel="Close"
          disabled={pending}
          onPress={() => router.back()}
        />
      </Stack.Toolbar>
      <ScrollView contentContainerStyle={s.page}>
        {value ? (
          <>
            <Text style={s.title}>Pair another device</Text>
            <PrivateCode value={value} />
            <Text style={s.body}>
              Scan this private code in Orbit Sync on your other device. Anyone who scans it can
              claim your collection once before it expires.
            </Text>
          </>
        ) : done ? (
          <>
            <Text style={s.title}>Your copy is ready</Text>
            <Text style={s.body}>
              Close and reopen Orbit to switch to your synced collection. Any changes here stay in
              the original.
            </Text>
            {session && (
              <Button
                disabled={pending}
                label="Show QR code"
                press={() =>
                  perform(async () =>
                    show(await mobileCode(session.login, await accountFor(session.login))),
                  )
                }
              />
            )}
          </>
        ) : scanning ? (
          <>
            <Text style={s.heading}>Scan the code shown in Orbit on your other device.</Text>
            <PairingCamera
              found={(result) => {
                scan(false);
                if (result) setInvite(result);
                else fail("That wasn’t an Orbit pairing code.");
              }}
            />
            <Button label="Cancel" secondary press={() => scan(false)} />
          </>
        ) : invite ? (
          <>
            <Text style={s.title}>Pair this iPhone?</Text>
            <Text style={s.body}>
              Download a separate copy from {new URL(invite.url).host}. Only pair with a device you
              trust.
            </Text>
            <Button
              label="Pair this device"
              disabled={pending}
              press={() =>
                perform(async () => {
                  progress("Downloading your collection…");
                  await installSnapshot("pair", JSON.stringify(invite));
                  setInvite(undefined);
                  complete(true);
                })
              }
            />
            <Button
              label="Cancel"
              secondary
              disabled={pending}
              press={() => setInvite(undefined)}
            />
          </>
        ) : session ? (
          <>
            <Text style={s.heading}>{session.account.email}</Text>
            {paired ? (
              <Button
                label="Show QR code"
                disabled={pending}
                press={() =>
                  perform(async () => show(await mobileCode(session.login, session.account)))
                }
              />
            ) : (
              <>
                <Text style={s.body}>
                  Create an encrypted copy of this library. Keep Orbit open during setup. Your
                  original stays on this device.
                </Text>
                <Button
                  label="Start syncing"
                  disabled={!session.account.canProvision || pending}
                  press={() =>
                    perform(async () => {
                      await provision(session.login, progress);
                      complete(true);
                    })
                  }
                />
              </>
            )}
          </>
        ) : challenge ? (
          <>
            <Text style={s.heading}>Your device code</Text>
            <Text selectable style={[s.title, { letterSpacing: 4 }]}>
              {challenge.code}
            </Text>
            <Text style={s.body}>
              Sign in with your invited email in Safari. After email verification, enter the device
              code above. Return here once approved.
            </Text>
            <Button
              label="Open Safari"
              press={() =>
                void Linking.openURL(challenge.origin + "/#desktop").catch((e) => fail(message(e)))
              }
            />
            <Button
              label="I approved this device"
              secondary
              disabled={pending}
              press={() => perform(verify)}
            />
            <Button
              label="Start over"
              secondary
              disabled={pending}
              press={() => {
                setChallenge(undefined);
                fail("");
              }}
            />
          </>
        ) : (
          <>
            <Text style={s.title}>{paired ? "Pair another device" : "Sync your collection"}</Text>
            <Text style={s.body}>
              {paired
                ? "Sign in to approve a private QR code for your other device."
                : "Sign in to start syncing from this device, or scan a QR code from your existing collection. You can always study offline."}
            </Text>
            <Button
              label="Sign in"
              disabled={pending}
              press={() =>
                perform(async () =>
                  setChallenge(
                    await beginLogin("https://orbit-sync.suneettipirneni.workers.dev", "orbit-ios"),
                  ),
                )
              }
            />
            {!paired && (
              <Button
                label="Scan QR code"
                icon="qrcode.viewfinder"
                secondary
                disabled={pending}
                press={() => {
                  fail("");
                  scan(true);
                }}
              />
            )}
          </>
        )}
        {!!status && <Text style={s.sub}>{status}</Text>}
        {!!error && (
          <Text accessibilityRole="alert" style={s.body}>
            {error}
          </Text>
        )}
      </ScrollView>
    </>
  );
}

export default OrbitSync;

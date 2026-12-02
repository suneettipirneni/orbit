import assert from "node:assert/strict";
import test from "node:test";
import type { Session, OnBeforeRequestListenerDetails } from "electron";
import { installCardNetworkPolicy } from "../src/card-network.ts";

test("network approvals are exact, checked per request, and fail closed", async () => {
  let listener: (
    details: OnBeforeRequestListenerDetails,
    callback: (result: { cancel?: boolean }) => void,
  ) => void;
  let domains = ["api.example.com"];
  let unavailable = false;
  const session = {
    webRequest: {
      onBeforeRequest(_filter: unknown, next: typeof listener) {
        listener = next;
      },
    },
  } as unknown as Session;
  installCardNetworkPolicy(session, async () => {
    if (unavailable) throw Error("Profile changed");
    return domains;
  });
  const denied = (url: string) =>
    new Promise<boolean | undefined>((resolve) =>
      listener({ url } as OnBeforeRequestListenerDetails, (result) => resolve(result.cancel)),
    );
  assert.equal(await denied("https://api.example.com/rules"), false);
  for (const url of [
    "https://other.example.com/rules",
    "https://child.api.example.com",
    "https://api.example.com.evil.test",
    "https://user@api.example.com",
    "https://api.example.com:8443",
    "wss://api.example.com",
  ])
    assert.equal(await denied(url), true, url);
  domains = [];
  assert.equal(
    await denied("https://api.example.com/rules"),
    true,
    "Revocation must affect the next request from the same frame",
  );
  domains = ["api.example.com"];
  unavailable = true;
  assert.equal(await denied("https://api.example.com/rules"), true);
});

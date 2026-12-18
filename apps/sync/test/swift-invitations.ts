import { swiftClients } from "./swift-client.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { TestContext } from "node:test";
import { iosSnapshot } from "./ios-snapshot.ts";
import { iosRotation } from "./ios-rotation.ts";
import type { publishSeed } from "../pairing/publish.ts";

type Invitation = Awaited<ReturnType<typeof publishSeed>>;

// This loopback endpoint plays the role of the person handing a device
// a pairing code. Keep owner credentials in Node and deliver each of the
// initial and recovery invitations only once. All data goes via the relay.
export async function swiftInvitations(
  t: TestContext,
  invitation: Invitation,
  recovery: Invitation,
  revoke: () => Promise<unknown>,
) {
  let recovered = false;
  const rotation = await iosRotation(t);
  const confirmed = await iosSnapshot(t);
  const route = "/" + randomUUID();
  let served = false;
  const exchange = swiftClients();
  const seed = createServer((req, res) => {
    if (req.url === route + "/client" && req.method === "POST") {
      void exchange(req, res).catch((error) => {
        console.error(error);
        res.writeHead(500).end();
      });
      return;
    }
    if (req.url === route + "/rebuild") {
      res.setHeader("Cache-Control", "no-store");
      void confirmed.rebuild().then(
        (invite) => res.end(JSON.stringify(invite)),
        (error) => {
          console.error(error);
          res.writeHead(500).end();
        },
      );
      return;
    }
    if (req.url === route + "/confirmed" || req.url === route + "/fork") {
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify(req.url === route + "/fork" ? confirmed.fork : confirmed.invite));
      return;
    }
    if (req.url === route + "/original") {
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify(rotation.first));
      return;
    }
    if (req.url === route + "/rotate" && req.method === "POST") {
      res.setHeader("Cache-Control", "no-store");
      void rotation.switchKeys().then(
        (value) => res.end(JSON.stringify(value)),
        (error) => {
          console.error(error);
          res.writeHead(500).end();
        },
      );
      return;
    }
    if (served && req.url === route + "/revoke" && req.method === "POST") {
      // Simulate an owner revoking the phone. The phone never gets
      // the operator secret, even inside this disposable test host.
      void revoke().then(
        () => res.writeHead(204).end(),
        () => res.writeHead(500).end(),
      );
      return;
    }
    if (served && !recovered && req.url === route + "/recover") {
      recovered = true;
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify(recovery));
      return;
    }
    if (served || req.url !== route) {
      res.writeHead(404).end();
      return;
    }
    served = true;
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(invitation));
  });
  seed.listen(0, "127.0.0.1");
  await once(seed, "listening");
  t.after(() => {
    seed.close();
    seed.closeAllConnections();
  });
  const address = seed.address();
  assert(address && typeof address === "object");
  const endpoint = "http://127.0.0.1:" + address.port + route;
  return {
    endpoint,
    async verify() {
      rotation.verify();
      await confirmed.verify();
      assert.ok(served, "Swift did not fetch the disposable collection");
      assert(recovered);
    },
  };
}

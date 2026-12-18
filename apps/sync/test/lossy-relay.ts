// Only relay traffic crosses the container. The browser still talks to
// the local collection at full speed, even while TCP is retransmitting.
//
//    owner -> TCP forwarder -> Linux loopback -> TCP forwarder -> Rust
//                               1 s each way
//                               5% random loss
//
// Keep both ends of the impaired connection on Linux so the host needs
// no routing changes. Never mount the collection or credentials here.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

function docker(...args: string[]) {
  return execFileSync("docker", args, { encoding: "utf8", timeout: 30000 }).trim();
}

export function lossyRelay(url: string) {
  const upstream = new URL(url);
  assert.equal(upstream.hostname, "127.0.0.1");
  const id = docker(
    "run",
    "--rm",
    "--detach",
    "--cap-add",
    "NET_ADMIN",
    "--publish",
    "127.0.0.1::8080",
    "orbit-sync-netem:local",
    "sh",
    "-ec",
    `
      tc qdisc add dev lo root netem delay 1s loss random 5%
      socat TCP4-LISTEN:8081,bind=127.0.0.1,reuseaddr,fork TCP4:host.docker.internal:$1 &
      exec socat TCP4-LISTEN:8080,reuseaddr,fork TCP4:127.0.0.1:8081
    `,
    "relay",
    upstream.port,
  );
  async function close() {
    docker("rm", "--force", id);
  }
  try {
    const address = docker("port", id, "8080/tcp");
    assert.match(address, /^127\.0\.0\.1:\d+$/);
    upstream.host = address;
    return {
      url: upstream.href,
      close,
      check() {
        // Reject a run where the configured probability happened to
        // drop nothing. Report measured counts, not just configuration.
        const stats = docker("exec", id, "tc", "-s", "qdisc", "show", "dev", "lo");
        console.log(stats);
        assert.match(stats, /dropped [1-9]\d*[, ]/);
      },
    };
  } catch (error) {
    docker("rm", "--force", id);
    throw error;
  }
}

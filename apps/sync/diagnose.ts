// An offline support command. It uses no credential, decryption key,
// profile configuration or network connection. A caller can supply the
// numeric service status saved by the operator to measure cursor lag.
//
//    collection.anki2     outbox + saved file jobs ----+
//    orbit-media/         sealed media chunks ---------+-> numeric report
//    service report       optional positions ----------+
//
import { readFileSync } from "node:fs";
import { readReplicaSample } from "@orbit/collection/native/replica-diagnostics";
import { syncDiagnostics, type RelaySample } from "../../packages/sync-client/src/index.ts";

export function diagnose(profile: string, report?: RelaySample) {
  return syncDiagnostics(readReplicaSample(profile), report);
}

if (import.meta.main) {
  const [, , profile, report, ...extra] = process.argv;
  if (!profile || extra.length) {
    console.error("Usage: node apps/sync/diagnose.ts PROFILE_DIRECTORY [SERVICE_REPORT.json]");
    process.exitCode = 1;
  } else {
    try {
      const sample = report ? JSON.parse(readFileSync(report, "utf8")) : undefined;
      if (report && (!sample?.collection || !sample.media)) throw Error();
      console.log(JSON.stringify(diagnose(profile, sample), null, 2));
    } catch {
      // Paths and parser error snippets may contain private information.
      console.error("Cannot read sync counters. Check the paired profile and service report.");
      process.exitCode = 1;
    }
  }
}

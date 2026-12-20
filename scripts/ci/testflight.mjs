import { sign } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import app from "../../apps/mobile/app.json" with { type: "json" };

const appId = "6849827165";
const external = "5a2ffb5d-672c-499c-a141-c86a47c337d3";

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

async function request(path, method = "GET", data) {
  // Processing can outlast a token. Sign each request with a short lifetime.
  const { ASC_KEY_ID: kid, ASC_ISSUER_ID: iss, ASC_PRIVATE_KEY: key } = process.env;
  const iat = Math.floor(Date.now() / 1000);
  const jwt =
    encode({ alg: "ES256", kid, typ: "JWT" }) +
    "." +
    encode({ iss, iat, exp: iat + 300, aud: "appstoreconnect-v1" });
  const signature = sign("sha256", Buffer.from(jwt), { key, dsaEncoding: "ieee-p1363" });
  const response = await fetch("https://api.appstoreconnect.apple.com/v1/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + jwt + "." + signature.toString("base64url"),
      "Content-Type": "application/json",
    },
    body: data && JSON.stringify({ data }),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok)
    throw new Error(`${method} ${path} (${response.status}): ${await response.text()}`);
  if (response.status !== 204) return (await response.json()).data;
}

export async function distribute(api, version, number, notes, pause = sleep) {
  if (!number || !version || !notes?.trim())
    throw new Error("Missing version, build number or What to Test");
  const query = new URLSearchParams({
    "filter[app]": appId,
    "filter[preReleaseVersion.platform]": "IOS",
    "filter[preReleaseVersion.version]": version,
    "filter[version]": number,
  });
  console.log(`Waiting for Orbit ${version} (${number})`);
  for (let attempt = 0; attempt < 60; attempt++) {
    const builds = await api("builds?" + query);
    if (builds.length > 1) throw new Error("Ambiguous TestFlight build");
    const build = builds[0];
    if (build && build.attributes.processingState !== "PROCESSING") {
      const { processingState, buildAudienceType, expired } = build.attributes;
      if (processingState !== "VALID" || expired || buildAudienceType !== "APP_STORE_ELIGIBLE") {
        throw new Error(
          `Ineligible build ${build.id}: ${processingState}, ${buildAudienceType}, expired=${expired}`,
        );
      }
      const detail = await api(`builds/${build.id}/buildBetaDetail`);
      if (detail.attributes.externalBuildState !== "PROCESSING") {
        return assign(api, build.id, detail, notes.trim());
      }
    }
    await pause(30000);
  }
  throw new Error(`Timed out processing Orbit ${version} (${number})`);
}

async function assign(api, id, detail, whatsNew) {
  const relationships = { build: { data: { type: "builds", id } } };
  const state = detail.attributes.externalBuildState;
  console.log(`Build ${id} external status: ${state}`);
  if (
    ![
      "READY_FOR_BETA_SUBMISSION",
      "READY_FOR_BETA_TESTING",
      "BETA_APPROVED",
      "WAITING_FOR_BETA_REVIEW",
      "IN_BETA_REVIEW",
      "IN_BETA_TESTING",
    ].includes(state)
  ) {
    throw new Error(`Check TestFlight before distribution: ${state}`);
  }
  const localizations = await api(`builds/${id}/betaBuildLocalizations`);
  const english = localizations.find((item) => item.attributes.locale === "en-US");
  if (!english) {
    await api("betaBuildLocalizations", "POST", {
      type: "betaBuildLocalizations",
      attributes: { locale: "en-US", whatsNew },
      relationships,
    });
  } else if (!english.attributes.whatsNew) {
    await api("betaBuildLocalizations/" + english.id, "PATCH", {
      type: "betaBuildLocalizations",
      id: english.id,
      attributes: { whatsNew },
    });
  }
  if (!detail.attributes.autoNotifyEnabled) {
    await api("buildBetaDetails/" + detail.id, "PATCH", {
      type: "buildBetaDetails",
      id: detail.id,
      attributes: { autoNotifyEnabled: true },
    });
  }
  const membership = `builds?filter[id]=${id}&filter[betaGroups]=${external}`;
  if (!(await api(membership)).length) {
    await api(`builds/${id}/relationships/betaGroups`, "POST", [
      { type: "betaGroups", id: external },
    ]);
  }
  // Group assignment can start testing immediately for a previously approved build.
  const { attributes } = await api(`builds/${id}/buildBetaDetail`);
  if (attributes.externalBuildState === "READY_FOR_BETA_SUBMISSION") {
    await api("betaAppReviewSubmissions", "POST", {
      type: "betaAppReviewSubmissions",
      relationships,
    });
    console.log("Submitted Orbit External build for TestFlight review");
  } else if (["BETA_APPROVED", "READY_FOR_BETA_TESTING"].includes(attributes.externalBuildState)) {
    await api("buildBetaNotifications", "POST", { type: "buildBetaNotifications", relationships });
  } else if (
    !["IN_BETA_TESTING", "WAITING_FOR_BETA_REVIEW", "IN_BETA_REVIEW"].includes(
      attributes.externalBuildState,
    )
  ) {
    throw new Error(`Unexpected external state: ${attributes.externalBuildState}`);
  } else {
    console.log("Orbit External:", attributes.externalBuildState);
  }
}

if (import.meta.main) {
  await distribute(request, app.expo.version, process.env.ORBIT_BUILD, process.env.WHAT_TO_TEST);
}

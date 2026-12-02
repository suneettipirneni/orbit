import type { Session } from "electron";

/** Check every HTTPS request against current approvals, including already-open card frames. */
export function installCardNetworkPolicy(session: Session, approved: () => Promise<string[]>) {
  session.webRequest.onBeforeRequest({ urls: ["https://*/*", "wss://*/*"] }, (details, respond) => {
    const url = new URL(details.url);
    if (url.protocol !== "https:" || url.username || url.password || url.port) {
      respond({ cancel: true });
      return;
    }
    void approved().then(
      (domains) => respond({ cancel: !domains.includes(url.hostname) }),
      () => respond({ cancel: true }),
    );
  });
}

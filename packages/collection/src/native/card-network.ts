import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";
import type { Commands } from "@orbit/contracts";

function domains(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 32) throw Error("Approve at most 32 domains.");
  return [
    ...new Set(
      value.map((entry) => {
        if (typeof entry !== "string" || entry.length > 253 || !entry.trim())
          throw Error("Enter a domain name.");
        const name = entry.trim().toLowerCase();
        const url = new URL("https://" + name);
        if (
          url.username ||
          url.password ||
          url.port ||
          url.pathname !== "/" ||
          url.search ||
          url.hash ||
          name.includes("/") ||
          name.includes(":") ||
          name.includes("*") ||
          isIP(url.hostname) ||
          !url.hostname.includes(".") ||
          url.hostname.endsWith(".localhost") ||
          url.hostname.endsWith(".local") ||
          !url.hostname
            .split(".")
            .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
        )
          throw Error(
            "Use exact domain names, without paths, ports, wildcards or local addresses.",
          );
        return url.hostname;
      }),
    ),
  ].sort();
}

/** Keep approvals outside the collection so importing a deck cannot grant network access. */
export function cardNetworkCommands(
  profile: string,
  profileDirectory: string,
  changed: () => void = () => {},
) {
  const path = join(profileDirectory, "orbit-card-network.json");
  function read() {
    try {
      return domains(JSON.parse(readFileSync(path, "utf8")).domains);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw Error("Could not read this profile's approved card domains.");
    }
  }
  return {
    cardNetworkSettings() {
      return { profile, domains: read() };
    },
    saveCardNetworkSettings(input: Commands["saveCardNetworkSettings"]["input"]) {
      if (input.profile !== profile)
        throw Error("The active profile changed. Reopen network settings.");
      const previous = domains(input.previous);
      const next = domains(input.domains);
      const current = JSON.stringify(read());
      if (current !== JSON.stringify(previous) && current !== JSON.stringify(next))
        throw Error("Approved domains changed. Reopen network settings.");
      if (current === JSON.stringify(next)) return null;
      const temporary = path + "." + randomUUID();
      try {
        writeFileSync(temporary, JSON.stringify({ domains: next }) + "\n", {
          mode: 0o600,
          flag: "wx",
        });
        renameSync(temporary, path);
      } finally {
        rmSync(temporary, { force: true });
      }
      changed();
      return null;
    },
  };
}

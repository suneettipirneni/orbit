// The bootstrap contains public certificates and token hashes only.
// Never trust a new owner merely because a bucket file was overwritten.
// Once initialized, the registry and its pinned owner live in SQLite.
import { delegate, verifyGrant, type Grant, type Role } from "./membership";
import { digest, hash, requireThat } from "./common";

const idle = 30 * 86400;
export type Enrollment = { userId?: string; name?: string; generation: string; grants: Grant[] };
export type Command = Grant & { action: string; id: string; revision: number; paused: boolean };

export class Access {
  constructor(
    private sql: SqlStorage,
    private generation: string,
  ) {}

  static install(sql: SqlStorage, enrollment: Enrollment, host: string) {
    requireThat(digest.test(enrollment.generation), 503);
    requireThat(enrollment.grants.filter((g) => g.role === "owner").length === 1, 503);
    sql.exec(`CREATE TABLE service(host TEXT PRIMARY KEY, generation TEXT, paused INTEGER DEFAULT 0, revision INTEGER DEFAULT 0);
      CREATE TABLE grants(verifier TEXT PRIMARY KEY, role TEXT, client TEXT, created INTEGER DEFAULT (unixepoch()),
        seen INTEGER DEFAULT (unixepoch()), claimed TEXT, revoked INTEGER DEFAULT 0, delegate TEXT, signature TEXT, issuer TEXT);
      CREATE UNIQUE INDEX grant_id ON grants(substr(verifier,1,16));`);
    sql.exec("INSERT INTO service(host,generation) VALUES(?,?)", host, enrollment.generation);
    const registry = new Access(sql, enrollment.generation);
    for (const grant of enrollment.grants) registry.issue(grant);
  }

  private issue(g: Grant) {
    requireThat(!g.issuer, 401);
    verifyGrant(this.generation, g);
    this.insert(g);
  }

  private insert(g: Grant) {
    requireThat(
      this.sql.exec(
        "INSERT OR IGNORE INTO grants(verifier,role,client,delegate,signature,issuer) VALUES(?,?,?,?,?,?)",
        g.verifier,
        g.role,
        g.client,
        g.delegate,
        g.signature,
        g.issuer ?? "",
      ).rowsWritten > 0,
      409,
    );
  }

  private verify(g: Grant) {
    if (!g.issuer) return verifyGrant(this.generation, g);
    const invitation = this.sql
      .exec<Grant>(
        "SELECT * FROM grants WHERE verifier=? AND claimed=? AND role='invite' AND issuer=''",
        g.issuer,
        g.verifier,
      )
      .toArray()[0];
    requireThat(invitation && g.role === "device", 401);
    verifyGrant(this.generation, invitation);
    verifyGrant(this.generation, g, invitation.delegate);
  }

  authorize(request: Request, role: Role, touch = true) {
    const token = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("authorization") ?? "")?.[1];
    requireThat(token, 401);
    const verifier = hash(token);
    const row = this.sql
      .exec<Grant & { age: number }>(
        "SELECT *,unixepoch()-seen AS age FROM grants WHERE verifier=? AND role=? AND revoked=0",
        verifier,
        role,
      )
      .toArray()[0];
    requireThat(
      row && (role === "owner" || Number(row.age) < (role === "invite" ? 86400 : idle)),
      401,
    );
    this.verify(row);
    if (role !== "owner")
      requireThat(!this.sql.exec("SELECT paused FROM service").one().paused, 503);
    if (touch && role === "device" && Number(row.age) >= 60)
      this.sql.exec("UPDATE grants SET seen=unixepoch() WHERE verifier=?", verifier);
    return verifier;
  }

  claim(request: Request, invite: string, { client, verifier }: Command) {
    requireThat(digest.test(verifier) && ["ios", "desktop"].includes(client));
    const { claimed, delegate: publicKey } = this.sql
      .exec("SELECT claimed,delegate FROM grants WHERE verifier=?", invite)
      .one();
    if (claimed) {
      requireThat(
        claimed === verifier &&
          this.sql
            .exec(
              "SELECT 1 FROM grants WHERE verifier=? AND revoked=0 AND seen>unixepoch()-?",
              verifier,
              idle,
            )
            .toArray().length,
        409,
      );
      return;
    }
    const grant = delegate(
      this.generation,
      request.headers.get("authorization")!.slice(7),
      invite,
      client,
      verifier,
    );
    verifyGrant(this.generation, grant, String(publicKey));
    this.insert(grant);
    this.sql.exec("UPDATE grants SET claimed=? WHERE verifier=?", verifier, invite);
  }

  sessions(command: Command) {
    const { action, id } = command;
    switch (action) {
      case "invite":
        this.issue({ ...command, role: "invite", client: "invitation" });
        break;
      case "revoke":
        requireThat(
          this.sql.exec(
            `UPDATE grants SET revoked=1 WHERE role!='owner' AND revoked=0 AND
          (substr(verifier,1,16)=? OR verifier IN (SELECT claimed FROM grants WHERE substr(verifier,1,16)=?))`,
            id,
            id,
          ).rowsWritten,
          409,
        );
        break;
      case "resume":
        requireThat(
          this.sql.exec(
            "UPDATE grants SET seen=unixepoch() WHERE role='device' AND revoked=0 AND seen<=unixepoch()-? AND substr(verifier,1,16)=?",
            idle,
            id,
          ).rowsWritten,
          409,
        );
        break;
      case "revokeOthers": {
        const keep = this.sql
          .exec(
            "SELECT verifier FROM grants WHERE role='device' AND revoked=0 AND seen>unixepoch()-? AND substr(verifier,1,16)=?",
            idle,
            id,
          )
          .toArray()[0];
        requireThat(keep, 409);
        this.sql.exec(
          "UPDATE grants SET revoked=1 WHERE role!='owner' AND verifier!=? AND claimed IS NOT ?",
          keep.verifier,
          keep.verifier,
        );
        break;
      }
      case "list":
        break;
      default:
        throw 400;
    }
    return this.sql
      .exec(
        `SELECT substr(g.verifier,1,16) id,g.client,g.created,g.seen lastSeen,
      CASE WHEN g.revoked THEN 'revoked' WHEN g.role='invite' AND g.seen<=unixepoch()-86400 THEN 'expired'
        WHEN g.role='invite' THEN 'waiting' WHEN g.seen<=unixepoch()-? THEN 'expired' ELSE 'active' END status,
      substr(i.verifier,1,16) invitation FROM grants g LEFT JOIN grants i ON i.claimed=g.verifier
      WHERE g.role!='owner' AND g.claimed IS NULL ORDER BY g.rowid`,
        idle,
      )
      .toArray();
  }
}

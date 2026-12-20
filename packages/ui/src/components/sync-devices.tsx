import { Button } from "@orbit/ui/button";
import { Badge } from "@orbit/ui/components/ui/badge";
import { Card } from "@orbit/ui/components/ui/card";
import {
  Laptop,
  LibraryBig,
  MonitorSmartphone,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Ticket,
  Clock3,
  CircleCheck,
  CirclePause,
} from "lucide-react";
import type {
  SyncAccount as Account,
  SyncCollection as Collection,
  SyncDevice as Device,
  DeviceChange,
} from "@orbit/contracts";
import { AccountId, EditName } from "./account-controls";

type Management = {
  change: (change: DeviceChange, message?: string) => Promise<boolean>;
  localId?: string;
};

const kinds = {
  desktop: { label: "Desktop", icon: Laptop },
  ios: { label: "iPhone or iPad", icon: Smartphone },
  owner: { label: "Device management", icon: ShieldCheck },
  invitation: { label: "Pairing invitation", icon: Ticket },
};
function date(timestamp: number) {
  return new Date(timestamp * 1000).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
function contact(device: Device) {
  if (device.client === "owner") return "Allows owner commands on the original device.";
  if (device.client === "invitation")
    return device.status === "expired"
      ? "Create a new invitation on the original device."
      : "One use · Expires " +
          new Date((device.seen + 86400) * 1000).toLocaleString(undefined, {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          });
  if (device.status === "paused") return "Resume with the owner file first.";
  if (device.seen <= device.created) return "Added " + date(device.created);
  const minutes = Math.floor((Date.now() / 1000 - device.seen) / 60);
  return (
    "Last seen " +
    (minutes < 1
      ? "just now"
      : minutes < 60
        ? minutes + "m ago"
        : minutes < 1440
          ? Math.floor(minutes / 60) + "h ago"
          : date(device.seen))
  );
}

interface PermissionProps {
  /** Device associated with the current sync session. */
  device: Device;
}

export function Permission({ device }: PermissionProps) {
  const approved = device.approved && device.status === "available";
  const paused = device.paused || device.status === "paused";
  const Icon = approved ? CircleCheck : paused ? CirclePause : Clock3;
  const status =
    device.status === "expired" ? "Expired" : approved ? "Approved" : paused ? "Paused" : "Pending";
  return (
    <div className="grid justify-items-start gap-1">
      <Badge
        variant="ghost"
        className={
          approved
            ? "bg-(--orbit-green-600)/10 text-(--orbit-green-600)"
            : paused
              ? "bg-muted text-subtle"
              : "bg-(--orbit-amber-600)/10 text-(--orbit-amber-600)"
        }
      >
        <Icon />
        {status}
      </Badge>
      {approved && device.expiresAt && (
        <span className="text-caption text-subtle">
          {device.here ? "Until " : "Other session until "}
          {new Date(device.expiresAt).toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
          })}
        </span>
      )}
    </div>
  );
}

interface DeviceRowProps extends Management {
  /** Device associated with the current sync session. */
  device: Device;
  /** Collection associated with this operation. */
  collection: string;
}

export function DeviceRow({ device, collection, change, localId }: DeviceRowProps) {
  const { label, icon: Icon } = kinds[device.client as keyof typeof kinds] ?? {
    label: "Device",
    icon: MonitorSmartphone,
  };
  const personal = device.client === "desktop" || device.client === "ios";
  const name = device.name || label;
  const target = { collection, device: device.id };
  const action = device.approved ? "Pause" : device.paused ? "Resume" : "Approve";
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-3 px-4 py-4 @min-[560px]/devices:grid-cols-[auto_minmax(0,1fr)_9rem_6rem] @min-[560px]/devices:gap-x-5 @min-[560px]/devices:px-6 @min-[560px]/devices:py-5">
      <span
        className={
          personal
            ? "grid size-11 place-items-center rounded-xl bg-selected text-primary"
            : "grid size-11 place-items-center rounded-xl bg-muted/60 text-subtle"
        }
      >
        <Icon className="size-6" strokeWidth={1.7} />
      </span>
      <div className="col-span-2 min-w-0 @min-[560px]/devices:col-span-1">
        <div className="flex flex-wrap items-center gap-1">
          <h3 className="text-object wrap-anywhere">{name}</h3>
          {localId === device.id && <Badge variant="secondary">This Mac</Badge>}
          {personal && (
            <EditName
              kind="device"
              name={name}
              description={label + " · " + device.id}
              save={(name) => change({ ...target, name })}
            />
          )}
        </div>
        <p className="text-subtle">{contact(device)}</p>
        <p className="mt-1 text-caption text-subtle">
          <code className="select-all">{device.id}</code>
          {device.invitation && (
            <>
              {" "}
              · From <code>{device.invitation}</code>
            </>
          )}
        </p>
      </div>
      <div className="col-span-2 @min-[560px]/devices:col-span-1">
        <Permission device={device} />
      </div>
      {(device.status === "available" || device.approved) && (
        <Button
          className="min-w-22 justify-self-end"
          variant={device.approved || !personal ? "outline" : "default"}
          aria-label={action + " " + name + " " + device.id}
          onClick={() =>
            void change(
              { ...target, enable: !device.approved },
              device.approved
                ? "Access paused. Local copies stay on the device."
                : personal
                  ? "Approved. Choose Retry sync on the device if sync was paused."
                  : "Access approved.",
            )
          }
        >
          {action}
        </Button>
      )}
    </li>
  );
}

interface CollectionCardProps extends Management {
  /** Collection associated with this operation. */
  collection: Collection;
}

export function CollectionCard({ collection, ...management }: CollectionCardProps) {
  const devices = collection.devices.filter((d) => !["owner", "invitation"].includes(d.client));
  const invites = collection.devices.filter((d) => d.client === "invitation");
  const owners = collection.devices.filter((d) => d.client === "owner");
  const rows = (list: Device[]) => (
    <ul className="divide-y divide-line">
      {list.map((device) => (
        <DeviceRow key={device.id} device={device} collection={collection.id} {...management} />
      ))}
    </ul>
  );
  return (
    <Card className="@container/devices gap-0 py-0 wrap-anywhere shadow-surface">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-4 py-4 @min-[560px]/devices:px-6">
        <LibraryBig className="size-4 text-subtle" />
        <h2 className="flex-1 text-page">{collection.name}</h2>
        {!collection.unavailable && (
          <span className="text-subtle">
            {devices.length} {devices.length === 1 ? "device" : "devices"}
          </span>
        )}
      </div>
      {collection.unavailable ? (
        <p className="p-5">Check that the relay has started, then refresh.</p>
      ) : (
        <>
          {devices.length ? rows(devices) : <p className="p-5">No paired devices yet.</p>}
          {!!invites.length && (
            <>
              <h3 className="border-y border-line bg-chrome px-4 py-2 text-section text-subtle @min-[560px]/devices:px-6">
                Invitations
              </h3>
              {rows(invites)}
            </>
          )}
          {!!owners.length && (
            <>
              <h3 className="border-y border-line bg-chrome px-4 py-2 text-section text-subtle @min-[560px]/devices:px-6">
                Administrator access
              </h3>
              {rows(owners)}
            </>
          )}
        </>
      )}
    </Card>
  );
}

interface DevicesProps extends Management {
  /** Account associated with the current session. */
  account: Account;
  /** Reloads the current view after a change. */
  refresh: () => void;
}

export function Devices({ account, refresh, ...management }: DevicesProps) {
  return (
    <div className="grid gap-5">
      <div>
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-display">Devices</h1>
          <Button variant="outline" onClick={refresh}>
            <RefreshCw />
            Refresh
          </Button>
        </div>
        {account.collections.length > 0 && (
          <p className="mt-1 text-reading text-subtle">
            Match each ID with your device or invitation before approving access.
          </p>
        )}
      </div>
      {account.collections.length ? (
        account.collections.map((c) => <CollectionCard key={c.id} collection={c} {...management} />)
      ) : (
        <Card className="items-center px-5 py-10 text-center">
          <MonitorSmartphone className="size-9 text-primary" />
          <div className="max-w-sm">
            <h2 className="text-title">No collections yet</h2>
            <p className="mt-1 text-subtle">
              {account.canProvision
                ? "Open Settings → Account on your Mac and choose Start syncing to create your encrypted collection."
                : "Share your account ID with your sync host. Refresh once they link your collection."}
            </p>
          </div>
          <AccountId id={account.id} />
        </Card>
      )}
      {!!account.collections.length && (
        <p className="text-subtle">
          Signing out pauses access approved here. Your local cards and edits stay on each device.
        </p>
      )}
    </div>
  );
}

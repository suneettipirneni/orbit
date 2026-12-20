import type { SyncActivity } from "@orbit/contracts";
import { ScrollArea } from "@orbit/ui/components/ui/scroll-area";

type Messages = SyncActivity["mediaLog"];

interface MessageListProps {
  /** Messages collected during the operation. */
  messages: Messages;
  /** Human-readable text identifying this control. */
  label: string;
}

export function MessageList({ messages, label }: MessageListProps) {
  return (
    <ol aria-label={label} className="divide-y divide-line">
      {messages.map(({ id, at, message }) => (
        <li
          key={id}
          className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-3 px-2.5 py-1.5 text-control"
        >
          <time
            dateTime={new Date(at).toISOString()}
            title={new Date(at).toLocaleString()}
            className="whitespace-nowrap text-muted-foreground tabular-nums"
          >
            {new Date(at).toLocaleTimeString()}
          </time>
          <span className="wrap-anywhere">{message}</span>
        </li>
      ))}
    </ol>
  );
}

interface MediaLogMessagesProps {
  /** Messages collected during the operation. */
  messages: Messages;
  /** Identifier of the most recent media transfer. */
  latestRun: string | null;
}

export function MediaLogMessages({ messages, latestRun }: MediaLogMessagesProps) {
  const split = messages.findIndex((message) => message.run !== latestRun);
  const latest = split < 0 ? messages : messages.slice(0, split);
  return (
    <ScrollArea className="min-w-0 [&_[data-slot=scroll-area-viewport]]:max-h-[40dvh]">
      {latest.length > 0 && (
        <MessageList label="Latest media sync, newest first" messages={latest} />
      )}
      {split >= 0 && (
        <>
          <h3 className="border-y border-line bg-chrome px-2.5 py-1 text-caption font-medium text-muted-foreground">
            Earlier syncs
          </h3>
          <MessageList label="Earlier media syncs, newest first" messages={messages.slice(split)} />
        </>
      )}
    </ScrollArea>
  );
}

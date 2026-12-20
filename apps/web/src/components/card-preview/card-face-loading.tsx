import { Skeleton } from "@orbit/ui/components/ui/skeleton";

export function CardFaceLoading() {
  return (
    <div
      role="status"
      aria-label="Loading card"
      className="flex h-full min-h-32 flex-col items-center justify-center gap-3 px-8"
    >
      <Skeleton className="h-5 w-2/3 max-w-96" />
      <Skeleton className="h-5 w-1/3 max-w-48" />
    </div>
  );
}

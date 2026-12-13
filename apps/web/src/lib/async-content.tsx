import { Suspense, use, useId, ViewTransition, type ReactNode } from "react";

export function Resolve<T>({
  source,
  children,
}: {
  source: Promise<T>;
  children: (value: T) => ReactNode;
}) {
  return children(use(source));
}

// Pair the fallback with its own content. A screen that mounts already
// resolved has no matching snapshot and must not animate on navigation.
export function Reveal({ fallback, children }: { fallback: ReactNode; children: ReactNode }) {
  const name = useId();
  return (
    <Suspense
      fallback={
        <ViewTransition name={name} default="none" share="orbit-placeholder">
          {fallback}
        </ViewTransition>
      }
    >
      <ViewTransition name={name} default="none" share="orbit-reveal">
        {children}
      </ViewTransition>
    </Suspense>
  );
}

export function AsyncContent<T>({
  source,
  fallback,
  children,
}: {
  source: Promise<T>;
  fallback: ReactNode;
  children: (value: T) => ReactNode;
}) {
  return (
    <Reveal fallback={fallback}>
      <Resolve source={source}>{children}</Resolve>
    </Reveal>
  );
}

export function Read<T>({
  source,
  fallback,
  children,
  failure,
}: {
  source: Promise<import("@orbit/react-hooks").ReadResult<T>>;
  fallback: ReactNode;
  children: (data: T) => ReactNode;
  failure?: (message: string) => ReactNode;
}) {
  return (
    <AsyncContent fallback={fallback} source={source}>
      {(result) =>
        result.error !== undefined ? (
          failure ? (
            failure(result.error)
          ) : (
            <span role="alert">{result.error}</span>
          )
        ) : (
          children(result.data)
        )
      }
    </AsyncContent>
  );
}

export function Report({
  source,
  fallback,
  children,
}: {
  source?: Promise<unknown>;
  fallback: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Suspense fallback={fallback}>
      {source ? <Resolve source={source}>{() => children}</Resolve> : children}
    </Suspense>
  );
}

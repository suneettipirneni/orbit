import { Suspense, use, ViewTransition, type ReactNode } from "react";

export function Resolve<T>({
  source,
  children,
}: {
  source: Promise<T>;
  children: (value: T) => ReactNode;
}) {
  return children(use(source));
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
    <Suspense fallback={fallback}>
      <ViewTransition default="none" enter="orbit-reveal">
        <Resolve source={source}>{children}</Resolve>
      </ViewTransition>
    </Suspense>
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

import { Suspense, use, useId, ViewTransition, type ReactNode } from "react";

interface ResolveProps<T> {
  /** Read started by the owner for this view. */
  source: Promise<T>;
  /** Renders the child content using the supplied arguments. */
  children: (value: T) => ReactNode;
}

export function Resolve<T>({ source, children }: ResolveProps<T>) {
  return children(use(source));
}

// Pair the fallback with its own content. A screen that mounts already
// resolved has no matching snapshot and must not animate on navigation.
interface RevealProps {
  /** Content to display when the primary content is unavailable. */
  fallback: ReactNode;
  /** Content rendered inside this component. */
  children: ReactNode;
}

export function Reveal({ fallback, children }: RevealProps) {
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

interface AsyncContentProps<T> {
  /** Read started by the owner for this view. */
  source: Promise<T>;
  /** Content to display when the primary content is unavailable. */
  fallback: ReactNode;
  /** Renders the child content using the supplied arguments. */
  children: (value: T) => ReactNode;
}

export function AsyncContent<T>({ source, fallback, children }: AsyncContentProps<T>) {
  return (
    <Reveal fallback={fallback}>
      <Resolve source={source}>{children}</Resolve>
    </Reveal>
  );
}

interface ReadProps<T> {
  /** Read started by the owner for this view. */
  source: Promise<import("@orbit/react-hooks").ReadResult<T>>;
  /** Content to display when the primary content is unavailable. */
  fallback: ReactNode;
  /** Renders the child content using the supplied arguments. */
  children: (data: T) => ReactNode;
  /** Renders a message when the read fails. */
  failure?: (message: string) => ReactNode;
}

export function Read<T>({ source, fallback, children, failure }: ReadProps<T>) {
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

interface ReportProps {
  /** Read started by the owner for this view. */
  source?: Promise<unknown>;
  /** Content to display when the primary content is unavailable. */
  fallback: ReactNode;
  /** Content rendered inside this component. */
  children?: ReactNode;
}

export function Report({ source, fallback, children }: ReportProps) {
  return (
    <Suspense fallback={fallback}>
      {source ? <Resolve source={source}>{() => children}</Resolve> : children}
    </Suspense>
  );
}

import * as React from "react"

const mobileQuery = "(max-width: 767px)"

function subscribe(notify: () => void) {
  const query = window.matchMedia(mobileQuery)
  query.addEventListener("change", notify)
  return () => query.removeEventListener("change", notify)
}

export function useIsMobile() {
  return React.useSyncExternalStore(
    subscribe,
    () => window.matchMedia(mobileQuery).matches,
    () => false
  )
}

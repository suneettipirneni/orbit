import { uuid } from "expo";
import { Directory, File, Paths } from "expo-file-system";
import { useEffect, useMemo, useState } from "react";
import WebView from "react-native-webview";
import { useMediaRevision } from "@orbit/study-sync/react";
import { cardDocument, revealOnTap } from "./card-document";
import type { Face } from "./collection";

// Force-quitting skips unmount cleanup. Clear only our own staging
// directory on first use in a new app session.
let cleared = false;
function discard(folder: Directory) {
  try {
    if (folder.exists) folder.delete();
  } catch {
    // iOS can purge cache files while the viewer is open.
  }
}

type Page = {
  document: ReturnType<typeof cardDocument>;
  revision: number;
  media: string;
  uri?: string;
  directory?: string;
};

export function CardWebView({
  face,
  revealed,
  dark,
  onReveal,
}: {
  face: Face;
  revealed: boolean;
  dark: boolean;
  onReveal?: () => void;
}) {
  const { css, media } = face;
  const side = revealed ? face.back : face.front;
  const document = useMemo(() => cardDocument(side, css, dark), [side, css, dark]);
  const revision = useMediaRevision(document.keys);
  const [page, setPage] = useState<Page>();

  // WKWebView only applies allowingReadAccessToURL to a file navigation.
  // Give each face its own temporary directory, never the collection or profile.
  useEffect(() => {
    if (!document.names.length) return;
    let active = true;
    const cache = new Directory(Paths.cache, "orbit-review");
    if (!cleared) {
      discard(cache);
      cleared = true;
    }
    const folder = new Directory(cache, uuid.v4());
    async function prepare() {
      folder.create({ intermediates: true });
      const file = new File(folder, uuid.v4() + ".html");
      await file.write(document.html);
      for (const name of document.names) {
        if (!active) return;
        try {
          await new File(media, name).copy(folder);
        } catch {
          // Missing media can arrive later via sync. Keep the rest readable.
        }
      }
      if (active) setPage({ document, revision, media, uri: file.uri, directory: folder.uri });
    }
    void prepare().catch(() => {
      if (active) setPage({ document, revision, media });
    });
    return () => {
      active = false;
      discard(folder);
    };
  }, [document, media, revision]);

  // Never flash an earlier answer while a new face is being prepared.
  const current =
    page?.document === document && page.revision === revision && page.media === media
      ? page
      : undefined;
  if (document.names.length && !current) return null;
  return (
    <WebView<object>
      source={current?.uri ? { uri: current.uri } : { html: document.html }}
      allowingReadAccessToURL={current?.directory}
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={(req) => req.url === "about:blank" || req.url === current?.uri}
      javaScriptEnabled={false}
      injectedJavaScriptBeforeContentLoaded={onReveal ? revealOnTap : undefined}
      onMessage={
        onReveal
          ? ({ nativeEvent }) => {
              if (nativeEvent.data === "reveal") onReveal();
            }
          : undefined
      }
      allowsLinkPreview={false}
      bounces={false}
      incognito
      style={{ backgroundColor: "transparent" }}
    />
  );
}

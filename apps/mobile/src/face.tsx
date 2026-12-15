import { useRef, type ComponentRef } from "react";
import { ScrollView, Text, View, useColorScheme } from "react-native";
import WebView from "react-native-webview";
import { useMediaRevision } from "@orbit/study-sync/react";
import type { Face } from "./collection";
import { color, s } from "./ui";

function plain(html: string) {
  const raw = html.replace(/<br\s*\/?>/gi, "\n");
  if (/<[^>]+>|\[sound:|&(?!(amp|lt|gt|nbsp|quot|#39);)/i.test(raw)) return;
  return raw
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&")
    .trim();
}

export function ReadingCard({
  face,
  revealed,
  compact = false,
  spacious = false,
}: {
  face: Face;
  revealed: boolean;
  compact?: boolean;
  spacious?: boolean;
}) {
  const dark = useColorScheme() === "dark";
  const revision = useMediaRevision(revealed ? face.back : face.front);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const parts = face.back.split(/<hr\s+id=["']?answer["']?\s*\/?>/i);
  const front = plain(face.front),
    back = parts.length === 2 ? plain(parts[1]) : undefined;
  const basic =
    front !== undefined &&
    back !== undefined &&
    parts[0].trim() === face.front.trim() &&
    face.css.includes("font-family: arial;");
  if (basic && compact)
    return (
      <View style={{ gap: 16, minHeight: 100, justifyContent: "center", paddingVertical: 12 }}>
        <Text selectable style={[revealed ? s.body : s.heading, { textAlign: "center" }]}>
          {front}
        </Text>
        {revealed && (
          <>
            <View style={s.line} />
            <Text selectable style={[s.heading, { textAlign: "center" }]}>
              {back}
            </Text>
          </>
        )}
      </View>
    );
  if (basic)
    return (
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        contentContainerStyle={{
          padding: spacious ? 40 : 26,
          flexGrow: 1,
          justifyContent: "center",
          gap: 14,
        }}
      >
        <Text maxFontSizeMultiplier={1.5} style={[s.sub, { textAlign: "center" }]}>
          Question
        </Text>
        <Text
          maxFontSizeMultiplier={2}
          selectable
          style={[
            s.title,
            {
              fontSize: spacious ? (revealed ? 24 : 34) : revealed ? 19 : 26,
              fontWeight: "500",
              textAlign: "center",
            },
          ]}
        >
          {front}
        </Text>
        {revealed && (
          <>
            <View style={[s.line, { marginVertical: 9 }]} />
            <Text
              maxFontSizeMultiplier={1.5}
              onLayout={({ nativeEvent: { layout } }) =>
                scroll.current?.scrollTo({ y: Math.max(0, layout.y - 24), animated: false })
              }
              style={[s.sub, { textAlign: "center", color: color.blue }]}
            >
              Answer
            </Text>
            <Text
              maxFontSizeMultiplier={2}
              selectable
              style={[
                s.title,
                { textAlign: "center", fontWeight: "600" },
                spacious && { fontSize: 34 },
              ]}
            >
              {back}
            </Text>
          </>
        )}
      </ScrollView>
    );
  // Use Anki's rendered HTML for custom templates and media, with scripts and networking off.
  const content = (revealed ? face.back : face.front).replace(
    /\[sound:([^\]"/<>]+)\]/g,
    (_, file: string) => '<audio controls src="' + encodeURIComponent(file) + '"></audio>',
  );
  const html =
    '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src file: data:; media-src file: data:; font-src file: data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">" +
    (dark
      ? '<meta name="color-scheme" content="dark">'
      : '<meta name="color-scheme" content="light">') +
    "<style>" +
    face.css +
    " body.card{padding:20px;overflow-wrap:anywhere;margin:0}img,video,audio{max-width:100%}" +
    (dark ? "body.card{color:#eff0f3;background:transparent}" : "") +
    '</style><body class="card ' +
    (dark ? "nightMode" : "") +
    '">' +
    content +
    "</body>";
  const baseUrl = face.media.replace(/\/?$/, "/");
  return (
    <View style={compact ? { height: 260, borderRadius: 12, overflow: "hidden" } : { flex: 1 }}>
      <WebView
        key={revision}
        source={{ html, baseUrl }}
        allowingReadAccessToURL={baseUrl}
        originWhitelist={["*"]}
        onShouldStartLoadWithRequest={(req) => req.url === "about:blank" || req.url === baseUrl}
        javaScriptEnabled={false}
        allowsLinkPreview={false}
        incognito
        style={{ backgroundColor: "transparent" }}
      />
    </View>
  );
}

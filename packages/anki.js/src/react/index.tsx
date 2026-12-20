import { ReviewFrame } from "./review-frame";
export { prepareReviewFrame, prepareInlineFrame } from "./review-frame";
import type { AnkiCardProps } from "./card-props";
import { useCardFrame } from "./use-card-frame";

export type * from "../types.ts";
export type { AnkiCardHandle, AnkiCardProps } from "./card-props";

/** Render one card per sandbox. The question and answer share template JS state. */
export function AnkiCard(props: AnkiCardProps) {
  const Frame =
    props.presentation === "review" || props.presentation === "inline" ? ReviewFrame : CardFrame;
  return <Frame key={props.frameUrl + ":" + props.face.cardId} {...props} />;
}

export function CardFrame(props: AnkiCardProps) {
  const { frameUrl, title = "Flashcard", className, style } = props;
  const { iframe, connect } = useCardFrame(props);
  return (
    <iframe
      title={title}
      name={title}
      ref={iframe}
      className={className}
      src={frameUrl}
      allow="autoplay"
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      onLoad={connect}
      style={{ display: "block", width: "100%", height: "100%", border: 0, ...style }}
    />
  );
}

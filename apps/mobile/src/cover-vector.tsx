import { parse, SvgAst, type SvgProps } from "react-native-svg";

// SvgXml memoizes within one mount. Scrolling recycles rows, so keep a small
// shared set of parsed, bundled vectors. Size and tint belong to each use.
// Never cache note content, custom template markup or user-provided text.
const vectors = new Map<string, ReturnType<typeof parse>>();
const capacity = 48;

interface CoverVectorProps extends SvgProps {
  /** SVG source for the deck artwork. */
  xml: string;
}

export function CoverVector({ xml, ...props }: CoverVectorProps) {
  let ast = vectors.get(xml);
  if (ast === undefined) {
    ast = parse(xml);
    if (vectors.size >= capacity) vectors.delete(vectors.keys().next().value!);
    vectors.set(xml, ast);
  }
  return <SvgAst ast={ast} override={props} />;
}

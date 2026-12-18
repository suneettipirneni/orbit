import { coverColors } from "./cover-art";
export { Cover } from "./custom-cover";
import { useId } from "react";
import { View } from "react-native";
import {
  Svg,
  G,
  Path,
  Circle,
  Ellipse,
  Defs,
  Stop,
  LinearGradient,
  RadialGradient,
  Rect,
} from "react-native-svg";

// Native rendering of packages/ui's OrbitPlanet and DeckCover artwork.
/** Decorative companion for the two quiet ends of a study session. */
export function OrbitPlanet({ celebrate = false }: { celebrate?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const ring = "url(#" + id + "-ring)";
  const star = "M0-9Q1-1 8 0 1 1 0 9-1 1-8 0-1-1 0-9Z";
  return (
    <Svg width={155} height={100} aria-hidden={true} viewBox="0 0 180 112">
      <Defs>
        <RadialGradient id={id + "-sky"} cx="34%" cy="20%" r="84%">
          <Stop offset="0" stopColor="#81f5ff" />
          <Stop offset="0.33" stopColor="#3bb4ff" />
          <Stop offset="0.67" stopColor="#1376ff" />
          <Stop offset="0.91" stopColor="#3834d2" />
          <Stop offset="1" stopColor="#9164fb" />
        </RadialGradient>
        <LinearGradient id={id + "-ring"} x2="45%" y2="100%">
          <Stop offset="0" stopColor="#8679ff" />
          <Stop offset="0.55" stopColor="#d9daff" />
          <Stop offset="0.78" stopColor="#fff" />
          <Stop offset="1" stopColor="#9acaFF" />
        </LinearGradient>
      </Defs>
      <G>
        <G transform="rotate(-15 90 60)" fill="none" stroke={ring}>
          <Ellipse cx="90" cy="60" rx="63" ry="13" strokeWidth="6" />
          <Ellipse cx="90" cy="60" rx="70" ry="16" strokeWidth="1" />
        </G>
        <Circle cx="90" cy="55" r="42" fill={"url(#" + id + "-sky)"} />
        <Path
          d="M64 32Q70 23 81 22"
          fill="none"
          stroke="white"
          strokeWidth="4"
          strokeLinecap="round"
          opacity=".55"
        />
        <G transform="rotate(-7 90 55)">
          <G fill="#ff9bb6">
            <Ellipse cx="65" cy="56" rx="5.5" ry="3" />
            <Ellipse cx="115" cy="56" rx="5.5" ry="3" />
          </G>
          <G fill="#091953">
            {celebrate ? (
              <Path
                d="M67 48q5-9 10 0m26 0q5-9 10 0"
                stroke="#091953"
                strokeWidth="4"
                fill="none"
                strokeLinecap="round"
              />
            ) : (
              <>
                <Ellipse cx="72" cy="46" rx="3.7" ry="5.4" />
                <Ellipse cx="108" cy="46" rx="3.7" ry="5.4" />
                <Circle cx="73" cy="44" r="1.4" fill="white" />
                <Circle cx="109" cy="44" r="1.4" fill="white" />
              </>
            )}
          </G>
          <Path d="M82 52Q90 54 98 52C98 64 82 64 82 52Z" fill="#091953" />
          <Path d="M85 59Q90 55 95 59Q90 63 85 59Z" fill="#ff8f99" />
        </G>
        <G transform="rotate(-15 90 60)" fill="none">
          <Path d="M47 70Q90 80 133 70" stroke="#181687" strokeWidth="6" opacity=".33" />
          <Path d="M27 60a63 13 0 0 0 126 0" stroke={ring} strokeWidth="6" />
          <Path d="M20 60a70 16 0 0 0 140 0" stroke={ring} />
        </G>
      </G>
      <G>
        <Path transform="translate(33 37)" d={star} fill="#ffc334" />
        <Path transform="translate(140 15) scale(1.15)" d={star} fill="#ffc334" />
        <Path transform="translate(146 81) scale(.8)" d={star} fill="#39dcb0" />
        <Circle cx="45" cy="18" r="2.8" fill="#f880af" />
        <Circle cx="45" cy="96" r="2.3" fill="#9f81fa" />
        <Circle cx="160" cy="65" r="2.4" fill="#ff846c" />
        {celebrate && (
          <G strokeWidth="3.5" strokeLinecap="round">
            <Path stroke="#a47aff" d="m14 56 6 1m138-30 5-4" />
            <Path stroke="#ff6992" d="m121 96 4 6m-63-91-3-6" />
            <Path stroke="#40d9ff" d="m28 100-4 4m90-92 3-4" />
          </G>
        )}
      </G>
    </Svg>
  );
}
// Keep color at the edges of the card so the reading area stays quiet.
export function StudyBackdrop({ name }: { name: string }) {
  const [base, accent] = coverColors(name);
  return (
    <View
      pointerEvents="none"
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
    >
      <Svg width="100%" height="100%" viewBox="0 0 400 800" preserveAspectRatio="none" aria-hidden>
        <Defs>
          <RadialGradient id="upper" cx="0%" cy="29%" rx="83%" ry="29%">
            <Stop offset="0" stopColor={base} stopOpacity={0.56} />
            <Stop offset="1" stopColor={base} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="lower" cx="100%" cy="68%" rx="80%" ry="29%">
            <Stop offset="0" stopColor={accent} stopOpacity={0.39} />
            <Stop offset="0.56" stopColor={base} stopOpacity={0.16} />
            <Stop offset="1" stopColor={base} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="400" height="800" fill="url(#upper)" />
        <Rect width="400" height="800" fill="url(#lower)" />
      </Svg>
    </View>
  );
}

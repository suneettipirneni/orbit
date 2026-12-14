import type { DeckArt } from "@orbit/contracts";
import { coverColors, defaultTone } from "./cover-art";
import { CoverScene, CoverPrint } from "./custom-cover";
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
function NightSky() {
  return (
    <G fill="white">
      <Path d="M21 12q.4 5 4 5-3.6.2-4 5-.4-4.8-4-5 3.6 0 4-5M73 30q.3 4 3 4-2.7.2-3 4-.3-3.8-3-4 2.7 0 3-4" />
      <Circle cx="44" cy="9" r=".8" />
      <Circle cx="77" cy="18" r="1.2" />
      <Circle cx="9" cy="38" r=".9" />
      <Circle cx="33" cy="32" r=".7" />
      <Path stroke="white" opacity=".5" strokeWidth=".7" d="m14 31 14-11m32 3L78 8" />
    </G>
  );
}

function mix(hex: string, amount: number) {
  return (
    "rgb(" +
    [3, 11, 33]
      .map((channel, i) =>
        Math.round(channel * (1 - amount) + parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) * amount),
      )
      .join(",") +
    ")"
  );
}

export function Cover({ name, width = 36, art }: { name: string; width?: number; art?: DeckArt }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const tone = defaultTone(name);
  const [cover, horizon] = coverColors(name, art);
  const deep = mix(cover, 0.22),
    ridge = mix(cover, 0.61);
  const peak = ["iris", "lagoon", "indigo"].includes(tone);
  const planet = tone === "teal" || tone === "berry";
  const large = width >= 52;
  const height = (width * 11) / 9;
  const shape = { width, height, borderRadius: width * 0.14, borderCurve: "continuous" as const };
  return (
    <View
      accessible={false}
      style={{
        width: width * 1.22,
        height: height * 1.12,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <View
        style={[
          shape,
          {
            position: "absolute",
            backgroundColor: ridge,
            transform: [{ rotate: "-11deg" }, { translateX: -width * 0.08 }],
          },
        ]}
      />
      <View
        style={[
          shape,
          {
            position: "absolute",
            backgroundColor: horizon,
            transform: [{ rotate: "-4deg" }],
            opacity: 0.8,
          },
        ]}
      />
      <View style={[shape, { overflow: "hidden", transform: [{ rotate: "5deg" }] }]}>
        <Svg width={width} height={height} viewBox="0 0 90 110" fill="none">
          <Defs>
            <LinearGradient id={id} x1="48%" y1="0%" x2="52%" y2="100%">
              <Stop offset="0" stopColor={ridge} />
              <Stop offset="0.26" stopColor={cover} />
              <Stop offset="0.6" stopColor={horizon} />
              <Stop offset="1" stopColor={cover} />
            </LinearGradient>
          </Defs>
          <Rect width="90" height="110" fill={"url(#" + id + ")"} />
          {art ? (
            <CoverScene scene={art.scene} ink={deep} />
          ) : (
            <>
              {large && <NightSky />}
              {planet ? (
                <G transform="rotate(-28 45 47)">
                  <Circle cx="45" cy="47" r="22" fill="#fff9ed" />
                  <Path d="M23 47a22 22 0 0 0 44 0q-20 6-44 0" fill={cover} opacity=".38" />
                  <Path
                    d="M23 39C-12 43-10 56 45 56S102 43 67 39"
                    stroke="white"
                    strokeWidth={large ? 2 : 4}
                  />
                  {large && (
                    <Path d="M19 38C-18 42-14 59 45 59S108 42 71 38" stroke="white" opacity=".55" />
                  )}
                </G>
              ) : (
                <Circle cx={peak ? 61 : 33} cy="43" r={large ? 14 : 17} fill="#fff8df" />
              )}
              {peak ? (
                <>
                  <Path fill={cover} d="M0 65 14 49 25 59 38 39 53 61 64 54 90 70V110H0Z" />
                  <Path fill="#fff" opacity=".8" d="m20 66 18-27 15 22-13-12 2 10-7-7-4 7-1-3Z" />
                  <Path fill={deep} opacity=".55" d="m0 62 26 12 16-9 13 2 35-21v64H0Z" />
                </>
              ) : (
                <Path fill={cover} d="M0 62Q18 56 36 69T90 60V110H0Z" />
              )}
              <Path fill={ridge} d="M0 72Q18 68 45 81Q72 70 90 68V110H0Z" />
              {large && (
                <Path
                  fill={horizon}
                  opacity=".85"
                  d="M0 79Q60 78 48 83T51 90Q70 97 10 110H0Q63 99 41 91Q29 87 43 83T0 79"
                />
              )}
              <Path fill={deep} d="M0 74Q14 76 29 89L0 107ZM90 78Q84 78 64 93T21 110H90Z" />
            </>
          )}
          <Rect x=".5" y=".5" width="89" height="109" rx="12" stroke="white" strokeOpacity=".25" />
        </Svg>
        {art && <CoverPrint name={name} art={art} width={width} />}
      </View>
    </View>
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

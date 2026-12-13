import { Suspense } from "react";
import { Outlook } from "../../../src/outlook";
import { Stack } from "expo-router";
import { Text, View, useWindowDimensions } from "react-native";
import { grades, sum, useLibrary } from "../../../src/collection";
import { Page, LoadError, Skeleton, Week, gradeColors, s } from "../../../src/ui";

export default function StatisticsScreen() {
  return (
    <Suspense fallback={<StatisticsLoading />}>
      <Statistics />
    </Suspense>
  );
}

function Statistics() {
  const stacked = useWindowDimensions().fontScale > 1.25;
  const { data, error, refresh } = useLibrary();
  const days = data?.days ?? [];
  const counts = days.map((d) => sum(d.ratings));

  const total = sum(counts);
  const seconds = sum(days.map((d) => d.seconds));
  return (
    <>
      <Stack.Screen
        options={{
          title: "Statistics",
          headerLargeTitleEnabled: true,
          headerTransparent: true,
          headerLargeTitleShadowVisible: false,
        }}
      />
      {error || !data ? (
        <LoadError error={error} retry={refresh} />
      ) : (
        <Page>
          <View style={s.between}>
            <Text maxFontSizeMultiplier={2} accessibilityRole="header" style={s.heading}>
              Last 7 days
            </Text>
            <Week days={days} />
          </View>
          <View style={stacked ? { gap: 12 } : s.between}>
            {["Answers", "Active days", "Study time"].map((label, i) => (
              <View key={label} accessible style={stacked ? s.between : { gap: 5 }}>
                <Text maxFontSizeMultiplier={2} style={s.sub}>
                  {label}
                </Text>
                <Text maxFontSizeMultiplier={2} style={s.value}>
                  {
                    [
                      total,
                      counts.filter((n) => n > 0).length,
                      seconds < 60 ? seconds + " sec" : Math.round(seconds / 60) + " min",
                    ][i]
                  }
                </Text>
              </View>
            ))}
          </View>
          <Outlook data={data} activity />
          <View style={{ gap: 12 }}>
            <Text maxFontSizeMultiplier={2} style={s.heading}>
              Answer ratings
            </Text>
            <View style={[s.panel, s.pad]}>
              {grades.map((grade, i) => {
                const count = sum(days.map((d) => d.ratings[i]));
                return (
                  <View key={grade} style={s.row}>
                    <View
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: 5,
                        backgroundColor: gradeColors[i],
                      }}
                    />
                    <Text
                      maxFontSizeMultiplier={2}
                      style={[s.body, { flex: 1, textTransform: "capitalize" }]}
                    >
                      {grade}
                    </Text>
                    <Text maxFontSizeMultiplier={2} style={s.label}>
                      {count}
                    </Text>
                    <Text
                      maxFontSizeMultiplier={2}
                      style={[s.sub, { minWidth: 48, textAlign: "right" }]}
                    >
                      {total ? Math.round((count / total) * 100) + "%" : "—"}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        </Page>
      )}
    </>
  );
}

function StatisticsLoading() {
  return (
    <View
      accessible
      accessibilityLabel="Loading statistics"
      accessibilityState={{ busy: true }}
      style={[s.screen, { gap: 20, paddingHorizontal: 20, paddingTop: 60 }]}
    >
      <Skeleton width="36%" height={20} />
      <Skeleton width="100%" height={84} />
      <Skeleton width="42%" height={20} />
      <Skeleton width="100%" height={168} />
      <Skeleton width="100%" height={138} />
    </View>
  );
}

import { RefreshNotice } from "../../../src/refresh-notice";
import { useLocalSearchParams } from "expo-router";
import { Suspense } from "react";
import { StatisticsBody } from "../../../src/statistics";
import { View } from "react-native";
import { useLibrary } from "../../../src/use-library";
import { LoadError, Skeleton, s } from "../../../src/ui";

export function StatisticsScreen() {
  return (
    <Suspense fallback={<StatisticsLoading />}>
      <Statistics />
    </Suspense>
  );
}

export function Statistics() {
  const { view } = useLocalSearchParams<{ view?: string }>();
  const { data, error, refresh } = useLibrary();
  return !data ? (
    <LoadError error={error} retry={refresh} />
  ) : (
    <StatisticsBody
      key={view}
      data={data}
      forecast={view === "forecast"}
      warning={error ? <RefreshNotice retry={refresh} /> : null}
    />
  );
}

export function StatisticsLoading() {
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

export default StatisticsScreen;

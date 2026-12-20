// Native views stay inspectable React host nodes. The real screen components,
// queries, mutations and collection backend run above this boundary.
import { createElement as h, useEffect, useState } from "react";
export { Buffer } from "node:buffer";
export const device = {
  width: 390,
  height: 844,
  fontScale: 1,
  scale: 3,
  params: {},
  routes: [],
  alerts: [],
  storage: {},
  activity: [],
};
export const Platform = { OS: "ios", isPad: false };
export const Settings = {
  get: (key) => device.storage[key],
  set: (items) => Object.assign(device.storage, items),
};
export const Alert = {
  alert: (...args) => {
    device.alerts.push(args);
    if (device.respond) device.respond(args[2]);
  },
};
export const Keyboard = { dismiss() {} };
export const Linking = { openURL: async (url) => device.routes.push(url) };
export const AccessibilityInfo = { announceForAccessibility() {} };
export const StyleSheet = { create: (styles) => styles, hairlineWidth: 1, absoluteFill: {} };
export const DynamicColorIOS = (colors) => colors.light;
export const useColorScheme = () => "light";
export const useWindowDimensions = () => device;
export const useSafeAreaInsets = () => ({ top: 0, bottom: 0, left: 0, right: 0 });
export const AppState = { currentState: "active", addEventListener: () => ({ remove() {} }) };
export const View = "View",
  Text = "Text",
  TextInput = "TextInput",
  Pressable = "Pressable",
  ScrollView = "ScrollView",
  SafeAreaView = "SafeAreaView",
  KeyboardAvoidingView = "KeyboardAvoidingView";
export function Modal({ visible = true, children }) {
  return visible ? children : null;
}
export function VirtualizedList({ data, getItem, getItemCount, ...props }) {
  return h(FlatList, {
    ...props,
    data: Array.from({ length: getItemCount(data) }, (_, index) => getItem(data, index)),
  });
}
export function FlatList({
  data,
  renderItem,
  keyExtractor,
  ListHeaderComponent,
  ListFooterComponent,
  ListEmptyComponent,
  children,
}) {
  return h(
    "List",
    null,
    ListHeaderComponent,
    data.length
      ? data.map((item, index) =>
          h(
            "Row",
            { key: keyExtractor?.(item, index) ?? index },
            (renderItem ?? children)({ item, index }),
          ),
        )
      : ListEmptyComponent,
    ListFooterComponent,
  );
}
const container = (name, slots) =>
  Object.assign(({ children, ...props }) => h(name, props, children), slots);
export const Stack = container("Stack", {
  Screen: "Screen",
  SearchBar: "SearchBar",
  Toolbar: container("Toolbar", {
    Button: "ToolbarButton",
    Menu: "ToolbarMenu",
    MenuAction: "Action",
    Spacer: "Spacer",
  }),
});
export const Link = container("Link", { Trigger: "Trigger", Menu: "Menu", MenuAction: "Action" });
export const router = {
  navigate: (route) => device.routes.push(route),
  push: (route) => device.routes.push(route),
  back: () => device.routes.push("back"),
  replace: (route) => device.routes.push(route),
  dismiss: () => device.routes.push("dismiss"),
  canGoBack: () => true,
};
export const useLocalSearchParams = () => device.params,
  useSegments = () => ["(tabs)", "(decks)"],
  useIsFocused = () => true;
export function useFocusEffect(callback) {
  useEffect(callback, [callback]);
}
export const List = container("List", { ForEach: FlatList });
export const NavigationSplitView = container("NavigationSplitView", {
  Sidebar: "Sidebar",
  Detail: "Detail",
});
export const Host = "Host",
  RNHostView = "RNHostView",
  Image = "Image",
  Button = "Button",
  Label = "Label",
  Section = "Section",
  HStack = "HStack",
  VStack = "VStack",
  Menu = "Menu",
  Chart = "Chart",
  Toolbar = container("Toolbar", { Content: "ToolbarContent" }),
  ToolbarItem = "ToolbarItem",
  Picker = "Picker",
  DatePicker = "DatePicker",
  Gauge = "Gauge",
  ProgressView = "ProgressView",
  GlassEffectContainer = "GlassEffectContainer",
  GlassView = "GlassView",
  SymbolView = "SymbolView";
export const Circle = "Circle",
  Defs = "Defs",
  Ellipse = "Ellipse",
  G = "G",
  LinearGradient = "LinearGradient",
  Path = "Path",
  Pattern = "Pattern",
  RadialGradient = "RadialGradient",
  Rect = "Rect",
  Stop = "Stop",
  SvgXml = "SvgXml";
export const isGlassEffectAPIAvailable = () => false,
  isLiquidGlassAvailable = () => false;
export function useNativeState(value) {
  return useState(() => ({ value }))[0];
}
export const requireNativeModule = () => device.module,
  requireNativeView = () => "NativeSearch",
  uuid = { v4: () => crypto.randomUUID() };
export const useCameraPermissions = () => [{ granted: device.granted ?? false }, async () => {}],
  CameraView = "CameraView";
export const ImpactFeedbackStyle = {},
  impactAsync = async () => {};
export const GestureDetector = "GestureDetector",
  GestureHandlerRootView = "GestureHandlerRootView",
  usePanGesture = (options) => options,
  scheduleOnRN = (callback, ...args) => callback(...args);
export const useReducedMotion = () => true,
  useAnimatedStyle = (callback) => callback(),
  withTiming = (v) => v,
  withSpring = (v) => v;
export function useSharedValue(value) {
  return useState(() => sharedValue(value))[0];
}
function sharedValue(value) {
  return {
    value,
    get() {
      return this.value;
    },
    set(next) {
      this.value = next;
    },
  };
}
export const Easing = { in: (v) => v, out: (v) => v, back: (v) => v },
  ReduceMotion = {};
const chain = () => FadeInDown;
export const FadeInDown = {
    duration: chain,
    delay: chain,
    withInitialValues: chain,
    easing: chain,
    reduceMotion: chain,
    springify: chain,
    damping: chain,
    stiffness: chain,
  },
  LinearTransition = FadeInDown,
  StretchInX = FadeInDown,
  ZoomIn = FadeInDown;
export const getDocumentAsync = async () => device.document ?? { canceled: true },
  shareAsync = async (uri) => (device.shared = uri),
  Paths = { cache: "cache" };
export class File {
  constructor(...parts) {
    this.uri = parts.join("/");
    this.exists = true;
  }
  delete() {
    this.exists = false;
    device.deleted = this.uri;
  }
  write(data) {
    device.written = data;
  }
  get size() {
    return new TextEncoder().encode(device.fileText).length;
  }
  async bytes() {
    return new TextEncoder().encode(device.fileText);
  }
  async text() {
    return device.fileText;
  }
}
export const Svg = "Svg";
export const NativeTabs = container("NativeTabs", {
  Trigger: container("Tab", { Label: "TabLabel", Icon: "TabIcon" }),
});
export const DarkTheme = {},
  DefaultTheme = {},
  ThemeProvider = "ThemeProvider",
  StatusBar = "StatusBar";
export const SvgAst = "SvgAst",
  parse = (xml) => xml,
  useHeaderHeight = () => 44;
export const useAnimatedScrollHandler = (callback) => callback;
export const Appearance = { setColorScheme() {} };
export class Directory {
  exists = false;
}
export const useDerivedValue = (read) => ({ get: read });
export const useExclusiveGestures = (tap, pan) => (pan.enabled ? pan : tap);
export const useTapGesture = (options) => options;
export const cancelAnimation = () => {};
export const withRepeat = (animation) => animation;

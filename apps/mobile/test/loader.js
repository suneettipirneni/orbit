import { registerHooks } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { compileComponent } from "../../../scripts/coverage/typescript.mjs";

const root = new URL("../", import.meta.url).href;
const platform = new URL("./platform.js", import.meta.url).href;
const defaults = {
  "react-native-svg": '"Svg"',
  "react-native-webview": '"WebView"',
  "react-native-reanimated":
    '{View:"AnimatedView",ScrollView:"AnimatedScrollView",Text:"AnimatedText"}',
};
registerHooks({
  resolve(name, context, next) {
    if (name === "@expo/ui/swift-ui/modifiers")
      return { url: "host:modifiers", shortCircuit: true };
    if (Object.hasOwn(defaults, name)) return { url: "host:" + name, shortCircuit: true };
    if (/^(react-native($|-)|expo($|-)|@expo\/ui)/.test(name))
      return { url: platform, shortCircuit: true };
    if (name.startsWith(".") && context.parentURL?.startsWith("file:")) {
      for (const ext of [".ts", ".tsx"]) {
        const url = new URL(name + ext, context.parentURL);
        if (existsSync(url)) return { url: url.href, shortCircuit: true };
      }
    }
    return next(name, context);
  },
  load(url, context, next) {
    if (url === "host:modifiers") {
      const modifiers =
        "accessibilityAddTraits accessibilityElement accessibilityLabel contentTransition background clipShape padding glassEffect defaultScrollAnchorForRole gaugeStyle lineLimit monospacedDigit animation badge buttonBorderShape buttonStyle controlSize disabled dynamicTypeSize font foregroundStyle frame labelStyle listStyle navigationBarTitleDisplayMode navigationTitle pickerStyle progressViewStyle scaleEffect searchable shadow tag tint".split(
          " ",
        );
      return {
        format: "module",
        shortCircuit: true,
        source:
          "export const Animation={easeOut:value=>value};" +
          modifiers
            .map((name) => "export const " + name + "=(...args)=>({name:'" + name + "',args});")
            .join(""),
      };
    }
    if (url.startsWith("host:"))
      return {
        format: "module",
        shortCircuit: true,
        source: 'export * from "' + platform + '";export default ' + defaults[url.slice(5)],
      };
    if (url.startsWith(root) && url.endsWith(".tsx")) {
      const file = fileURLToPath(url);
      return {
        format: "module",
        shortCircuit: true,
        source: compileComponent(readFileSync(file, "utf8"), file).outputText.replace(
          /require\(("[^"]+\.png")\)/g,
          "$1",
        ),
      };
    }
    return next(url, context);
  },
});

import { token } from "./scales";

const shapes = [
  ["Control", "--radius-control"],
  ["Small button", "--radius-button-sm"],
  ["Button", "--radius-button"],
  ["Panel", "--radius-panel"],
  ["Reading card", "--radius-sheet"],
  ["Large button", "--radius-button-lg"],
];
export function Dimensions() {
  return (
    <>
      <h3>Spacing</h3>
      <div className="ruler-set">
        {[1, 2, 3, 4, 6, 8].map((step) => (
          <div key={step}>
            <i style={{ width: "calc(var(--spacing) * " + step + ")" }} />
            <code>{step * 4} px</code>
          </div>
        ))}
      </div>
      <h3>Corners</h3>
      <div className="radius-set">
        {shapes.map(([name, variable]) => (
          <div key={name}>
            <span style={{ borderRadius: "var(" + variable + ")" }} />
            {name}
            <code>{token(variable)}</code>
          </div>
        ))}
      </div>
    </>
  );
}

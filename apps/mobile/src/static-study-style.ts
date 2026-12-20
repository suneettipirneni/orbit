// The study host has replaced script-only controls and built the mask layers.
// Keep the original diagram geometry, but let Orbit own the reading surface.
export const staticStudyStyle = `
body.card {
  --ink: #141416;
  --hint: #005dbf;
  --fill: #dfedff;
  --rule: #dcdee6;
  background: transparent;
  color: var(--ink);
  box-sizing: border-box;
  min-height: 100dvh;
  display: grid;
  grid-template-columns: minmax(0,1fr);
  align-content: safe center;
  padding: 26px 18px;
  font: 500 19px/1.42 -apple-system, system-ui, sans-serif;
  letter-spacing: -.015em;
  text-align: center;
}
body.card.nightMode {
  --ink: #fafafa;
  --hint: #85c3ff;
  --fill: #152f50;
  --rule: #383a41;
}
body.card [data-orbit-study] { width: 100%; max-width: 680px; margin: auto }
body.card [data-orbit-study="question"] {
  font-size: clamp(22px, 6.3vw, 32px);
  font-weight: 600;
  line-height: 1.36;
  text-wrap: balance;
}
body.card [data-orbit-study] :is(b,strong,i,em,u,font) {
  color: inherit !important;
  filter: none !important;
  text-shadow: none !important;
}
body.card [data-orbit-study] u { text-decoration-color: var(--rule); text-underline-offset: .12em }
body.card [data-orbit-study] .cloze {
  color: var(--hint) !important;
  font-weight: 650;
  filter: none !important;
  text-shadow: none !important;
}
body.card [data-orbit-study="question"] .cloze {
  background: var(--fill);
  border-radius: .32em;
  padding: .05em .23em;
  display: inline-block;
  box-sizing: border-box;
  max-width: 100%;
  font-size: .92em;
}
body.card [data-orbit-study] hr {
  border: 0 !important;
  background: var(--rule) !important;
  width: 24%;
  height: 1px;
  margin: 20px auto;
}
body.card [data-orbit-study] :is(#tags-container,.slidecontainer + br,.slidecontainer > br:first-child) { display: none }
body.card [data-orbit-study] .slidecontainer { margin: 0 !important }
body.card [data-orbit-study] #io-extra-wrapper { width: 100% }
body.card [data-orbit-study] #image-occlusion-container { margin-top: 16px }
body.card [data-orbit-study] img { height: auto }
body.card [data-orbit-study] img:not(#io-wrapper img, #image-occlusion-container img) { border-radius: 8px }
body.card [data-orbit-study] a { color: var(--hint) }
body.card [data-orbit-study] summary { color: var(--hint); font-size: 16px }
`;

// The root scroll timeline is inactive on short cards. Fade out over the
// last few lines without running deck scripts or intercepting native gestures.
export const scrollEdgeStyle = `
@supports (animation-timeline: scroll(root block)) {
  @keyframes orbit-bottom-edge {
    from { opacity: 1 }
    to { opacity: 0 }
  }
  html::after {
    content: "";
    position: fixed;
    pointer-events: none;
    inset: auto 0 0;
    height: 44px;
    z-index: 1;
    opacity: 0;
    -webkit-backdrop-filter: blur(7px);
    backdrop-filter: blur(7px);
    background: linear-gradient(transparent, var(--orbit-edge, transparent));
    mask-image: linear-gradient(transparent, #0005 40%, black);
    animation: orbit-bottom-edge auto linear both;
    animation-timeline: scroll(root block);
    animation-range: calc(100% - 44px) 100%;
  }
  html:has([data-orbit-study]) { --orbit-edge: light-dark(#fff, #1c1c1e) }
}
`;

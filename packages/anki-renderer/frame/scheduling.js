// Runs collection code only inside the opaque-origin card sandbox. Inline script
// insertion respects the frame CSP without enabling unsafe-eval.
window.orbitScheduling = (() => {
  let turn;
  let result;
  function execute(program) {
    const key = "orbitScheduling_" + crypto.randomUUID().replaceAll("-", "");
    const script = document.createElement("script");
    script.textContent = `window[${JSON.stringify(key)}] = ${program};`;
    document.body.appendChild(script);
    script.remove();
    const pending = window[key];
    delete window[key];
    if (!pending || typeof pending.then !== "function")
      return Promise.reject(Error("Custom scheduling could not start."));
    return pending.then((json) => JSON.parse(json));
  }
  return {
    run(request) {
      if (request.turn !== turn) {
        turn = request.turn;
        result = execute(request.program);
      }
      return result;
    },
  };
})();

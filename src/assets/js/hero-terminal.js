const terminalTemplate = document.querySelector("#hero-terminal");
const terminalHero = terminalTemplate.closest(".hero");
const terminalFrame = terminalTemplate.content.querySelector("iframe").cloneNode();

window.addEventListener("message", (event) => {
  if (event.origin !== window.location.origin || event.source !== terminalFrame.contentWindow)
    return;
  switch (event.data?.type) {
    case "terminal-ready":
      terminalHero.dataset.terminal = "ready";
      break;
    case "terminal-preview":
      terminalHero.dataset.terminal = "preview";
      break;
    case "terminal-leave":
      document.querySelector(".site-nav a").focus();
      break;
  }
});

// Give the original hero image the first paint and the initial network priority.
terminalHero
  .querySelector(".hero-image")
  .decode()
  .catch(() => {})
  .then(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => terminalHero.append(terminalFrame)));
  });

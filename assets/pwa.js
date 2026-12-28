(() => {
  const script = document.currentScript;
  if ("serviceWorker" in navigator && window.isSecureContext && script) {
    const serviceWorkerUrl = new URL("../service-worker.js", script.src);
    const serviceWorkerScope = new URL("../", script.src).pathname;
    navigator.serviceWorker.register(serviceWorkerUrl.href, { scope: serviceWorkerScope })
      .catch((error) => console.error("Family app service worker registration failed:", error));
  }

  const installPrompt = document.getElementById("pwa-install-prompt");
  if (!installPrompt) return;

  const installButton = document.getElementById("pwa-install-button");
  const dismissButton = document.getElementById("pwa-install-dismiss");
  const description = document.getElementById("pwa-install-description");
  const dismissedKey = "family-app-install-dismissed-until";
  let deferredInstallPrompt = null;

  function isInstalled() {
    return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  }

  function manualInstructions() {
    const userAgent = navigator.userAgent;
    const isIOS = /iphone|ipad|ipod/i.test(userAgent)
      || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (isIOS) return "On iPhone or iPad, open the browser’s Share menu and choose Add to Home Screen.";
    if (/android/i.test(userAgent)) return "In Chrome or Edge, open the ⋮ menu and choose Install app or Add to Home screen.";
    if (/Macintosh/i.test(userAgent) && /Safari/i.test(userAgent) && !/Chrome|Chromium|CriOS/i.test(userAgent)) {
      return "In Safari, choose File > Add to Dock. In Chrome or Edge, choose Install app from the address bar or browser menu.";
    }
    return "In Chrome or Edge, select the install icon in the address bar or choose Install app from the browser menu.";
  }

  function showInstallPrompt() {
    if (isInstalled() || Number(localStorage.getItem(dismissedKey)) > Date.now()) return;
    installPrompt.hidden = false;
    installButton.hidden = !deferredInstallPrompt;
    installButton.textContent = "Install app";
    description.textContent = deferredInstallPrompt
      ? "Install for quick access. Your existing login and family features stay the same."
      : manualInstructions();
  }

  function dismissInstallPrompt() {
    installPrompt.hidden = true;
    localStorage.setItem(dismissedKey, String(Date.now() + 7 * 24 * 60 * 60 * 1000));
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (!installPrompt.hidden) {
      installButton.hidden = false;
      description.textContent = "Install for quick access. Your existing login and family features stay the same.";
    }
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    installPrompt.hidden = true;
  });

  installButton.addEventListener("click", async () => {
    if (!deferredInstallPrompt) {
      installButton.hidden = true;
      description.textContent = manualInstructions();
      return;
    }
    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    installButton.disabled = true;
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === "accepted") dismissInstallPrompt();
      else {
        installButton.hidden = true;
        description.textContent = manualInstructions();
      }
    } catch (error) {
      console.error("Family app installation prompt failed:", error);
      installButton.hidden = true;
      description.textContent = manualInstructions();
    } finally {
      installButton.disabled = false;
    }
  });

  dismissButton.addEventListener("click", dismissInstallPrompt);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", showInstallPrompt, { once: true });
  } else {
    showInstallPrompt();
  }
})();

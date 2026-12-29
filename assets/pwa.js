(() => {
  const script = document.currentScript;
  let registrationError = null;
  let registrationPromise = null;
  const hadServiceWorkerController = "serviceWorker" in navigator && Boolean(navigator.serviceWorker.controller);
  const isSuperAdminPage = window.location.pathname.endsWith("/auth/super-admin.html");
  const isLocalDevelopment = ["localhost", "127.0.0.1"].includes(window.location.hostname);

  if ("serviceWorker" in navigator && window.isSecureContext && script && !isLocalDevelopment) {
    const serviceWorkerUrl = new URL("../service-worker.js", script.src);
    const serviceWorkerScope = new URL("../", script.src).pathname;
    registrationPromise = navigator.serviceWorker.register(serviceWorkerUrl.href, { scope: serviceWorkerScope })
      .then((registration) => {
        if (isSuperAdminPage && hadServiceWorkerController) {
          const activateWaitingWorker = () => {
            if (registration.waiting) {
              registration.waiting.postMessage({ type: "SKIP_WAITING" });
            }
          };

          const activateWhenInstalled = (worker) => {
            if (!worker) return;
            if (worker.state === "installed") {
              activateWaitingWorker();
              return;
            }
            worker.addEventListener("statechange", () => {
              if (worker.state === "installed") activateWaitingWorker();
            });
          };

          registration.addEventListener("updatefound", () => {
            activateWhenInstalled(registration.installing);
          });

          activateWaitingWorker();
          activateWhenInstalled(registration.installing);
          registration.update().catch((error) => {
            console.error("Super Admin could not check for app updates:", error);
          });
        }
        return registration;
      })
      .catch((error) => {
        registrationError = error;
        console.error("Family app service worker registration failed:", error);
        return null;
      });
  }

  if (hadServiceWorkerController) {
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      window.setTimeout(() => window.location.reload(), 300);
    });
  }

  const updateButton = document.getElementById("app-update-button");
  if (updateButton) {
    const progressPanel = document.getElementById("app-update-progress");
    const progressStatus = document.getElementById("app-update-status");
    const progressPercent = document.getElementById("app-update-percent");
    const progressTrack = document.getElementById("app-update-progress-track");
    const progressBar = document.getElementById("app-update-progress-bar");
    let progressTimer = null;

    function setUpdateProgress(value, message) {
      progressPanel.hidden = false;
      progressStatus.textContent = message;
      progressPercent.textContent = `${value}%`;
      progressTrack.setAttribute("aria-valuenow", String(value));
      progressBar.style.width = `${value}%`;
    }

    function waitForInstallation(worker) {
      return new Promise((resolve, reject) => {
        const checkState = () => {
          if (worker.state === "installed") {
            worker.removeEventListener("statechange", checkState);
            resolve();
          } else if (worker.state === "redundant") {
            worker.removeEventListener("statechange", checkState);
            reject(new Error("The new service worker could not be installed."));
          }
        };
        worker.addEventListener("statechange", checkState);
        checkState();
      });
    }

    function waitForControllerChange() {
      return new Promise((resolve, reject) => {
        const finish = (error) => {
          window.clearTimeout(timeout);
          navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
          if (error) reject(error);
          else resolve();
        };
        const onControllerChange = () => finish();
        const timeout = window.setTimeout(() => {
          finish(new Error("Timed out waiting for the app update to activate."));
        }, 30000);
        navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
      });
    }

    updateButton.addEventListener("click", async () => {
      updateButton.disabled = true;
      setUpdateProgress(1, "Checking for the latest version…");
      let currentProgress = 1;
      progressTimer = window.setInterval(() => {
        if (currentProgress < 88) {
          currentProgress = Math.min(88, currentProgress + Math.max(1, Math.ceil((88 - currentProgress) * 0.08)));
          setUpdateProgress(currentProgress, "Downloading and preparing the update…");
        }
      }, 400);

      try {
        if (!registrationPromise) {
          throw new Error("Service worker updates require a supported browser and a secure connection.");
        }
        const registration = await registrationPromise;
        if (!registration) {
          throw registrationError || new Error("The app could not check for updates.");
        }

        let worker = registration.waiting;
        if (!worker) {
          await registration.update();
          worker = registration.waiting;
        }
        if (!worker && registration.installing) {
          await waitForInstallation(registration.installing);
          worker = registration.waiting || registration.installing;
        }

        if (!worker || worker.state !== "installed") {
          window.clearInterval(progressTimer);
          progressTimer = null;
          setUpdateProgress(100, "You’re already using the latest version.");
          return;
        }

        window.clearInterval(progressTimer);
        progressTimer = null;
        setUpdateProgress(92, "Installing the update…");
        const controllerChange = waitForControllerChange();
        worker.postMessage({ type: "SKIP_WAITING" });
        await controllerChange;
        setUpdateProgress(100, "Update complete. Reloading the app…");
        if (!hadServiceWorkerController) {
          window.setTimeout(() => window.location.reload(), 300);
        }
      } catch (error) {
        console.error("Family app update failed:", error);
        setUpdateProgress(currentProgress, "Update failed. Check your connection and try again.");
      } finally {
        if (progressTimer !== null) {
          window.clearInterval(progressTimer);
          progressTimer = null;
        }
        updateButton.disabled = false;
      }
    });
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

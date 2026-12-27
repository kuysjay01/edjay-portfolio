(() => {
  try {
    if (localStorage.getItem("portfolio-theme") === "dark") {
      document.documentElement.classList.add("dark");
    }
  } catch {}

  const applyIcon = (toggle) => {
    const icon = toggle.querySelector("[data-theme-icon]");
    if (icon) {
      icon.textContent = document.documentElement.classList.contains("dark") ? "☼" : "☾";
    }
  };

  document.querySelectorAll("[data-theme-toggle]").forEach((toggle) => {
    applyIcon(toggle);
    toggle.addEventListener("click", () => {
      document.documentElement.classList.toggle("dark");
      try {
        localStorage.setItem(
          "portfolio-theme",
          document.documentElement.classList.contains("dark") ? "dark" : "light"
        );
      } catch {}
      document.querySelectorAll("[data-theme-toggle]").forEach(applyIcon);
    });
  });
})();

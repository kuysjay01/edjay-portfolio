const themeToggle = document.getElementById("theme-toggle");
const themeIcon = document.getElementById("theme-icon");

const sidebarToggle = document.getElementById("sidebar-toggle");
const sidebar = document.getElementById("site-sidebar");

if (sidebarToggle && sidebar) {
  const setSidebarOpen = (isOpen) => {
    sidebar.classList.toggle("hidden", !isOpen);
    sidebarToggle.setAttribute("aria-expanded", String(isOpen));
  };

  sidebarToggle.addEventListener("click", () => {
    setSidebarOpen(sidebar.classList.contains("hidden"));
  });

  sidebar.addEventListener("click", (event) => {
    if (event.target instanceof HTMLAnchorElement) {
      setSidebarOpen(false);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !sidebar.classList.contains("hidden")) {
      setSidebarOpen(false);
      sidebarToggle.focus();
    }
  });
}

if (themeToggle && themeIcon) {
  const setThemeControl = () => {
    const light = !document.documentElement.classList.contains("dark");
    themeToggle.setAttribute("aria-label", light ? "Switch to dark theme" : "Switch to light theme");
    themeIcon.textContent = light ? "☾" : "☼";
  };

  setThemeControl();
  themeToggle.addEventListener("click", () => {
    const isLight = document.documentElement.classList.toggle("dark") === false;
    try {
      localStorage.setItem("portfolio-theme", isLight ? "light" : "dark");
    } catch {
      // Theme switching still works when browser storage is unavailable.
    }
    setThemeControl();
  });
}

const year = document.getElementById("year");
if (year) {
  year.textContent = new Date().getFullYear();
}

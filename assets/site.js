const themeToggle = document.getElementById("theme-toggle");
const themeIcon = document.getElementById("theme-icon");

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

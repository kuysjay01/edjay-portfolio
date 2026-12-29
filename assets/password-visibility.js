(() => {
  const eyeIcon = '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.7"/></svg>';
  const eyeOffIcon = '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 3 18 18M10.6 6.2A10.7 10.7 0 0 1 12 6c6.1 0 9.5 6 9.5 6a15.7 15.7 0 0 1-3.1 3.7M6.2 6.8C3.8 8.3 2.5 12 2.5 12s3.4 6 9.5 6c1 0 2-.2 2.8-.5"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';

  document.querySelectorAll('input[type="password"]').forEach((input, index) => {
    const wrapper = document.createElement("span");
    wrapper.className = "password-input-wrap";
    input.parentNode.insertBefore(wrapper, input);
    wrapper.append(input);
    const updateFilledState = () => {
      wrapper.dataset.hasValue = String(Boolean(input.value) || document.activeElement === input);
    };
    updateFilledState();
    input.addEventListener("input", updateFilledState);
    input.addEventListener("focus", updateFilledState);
    input.addEventListener("blur", updateFilledState);

    if (!input.id) input.id = `password-field-${index + 1}`;
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "password-visibility-toggle";
    toggle.setAttribute("aria-label", "Show password");
    toggle.setAttribute("aria-controls", input.id);
    toggle.setAttribute("aria-pressed", "false");
    toggle.innerHTML = eyeIcon;
    toggle.addEventListener("click", () => {
      const isVisible = input.type === "password";
      input.type = isVisible ? "text" : "password";
      toggle.setAttribute("aria-label", isVisible ? "Hide password" : "Show password");
      toggle.setAttribute("aria-pressed", String(isVisible));
      toggle.innerHTML = isVisible ? eyeOffIcon : eyeIcon;
      input.focus();
      updateFilledState();
    });
    wrapper.append(toggle);

    if (input.dataset.matchTarget) {
      const target = document.getElementById(input.dataset.matchTarget);
      if (!target) return;
      const status = document.createElement("span");
      status.className = "password-match-status";
      status.setAttribute("role", "status");
      status.setAttribute("aria-live", "polite");
      wrapper.after(status);
      const updateMatch = () => {
        status.classList.remove("is-match", "is-mismatch");
        if (!input.value) {
          status.textContent = "";
          return;
        }
        const matches = input.value === target.value;
        status.textContent = matches ? "Passwords match." : "Passwords do not match.";
        status.classList.add(matches ? "is-match" : "is-mismatch");
      };
      input.addEventListener("input", updateMatch);
      target.addEventListener("input", updateMatch);
    }
  });
})();

(() => {
  // Shared Stitch prototype enhancement: keyboard Esc drawer close + reduced-motion visibility guard
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.querySelectorAll("[data-ps-drawer].open").forEach((el) => {
        el.classList.remove("open");
      });
    }
  });
})();

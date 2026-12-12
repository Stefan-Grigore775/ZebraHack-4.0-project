(() => {
  const toggle = document.querySelector(".menu-toggle");
  const nav = document.querySelector("#site-nav");

  if (toggle && nav) {
    const mobile = window.matchMedia("(max-width: 767px)");
    const firstLink = nav.querySelector("a");

    function setOpen(open, restoreFocus) {
      nav.classList.toggle("is-open", open);
      nav.setAttribute("aria-hidden", String(mobile.matches && !open));
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Închide meniul" : "Deschide meniul");
      document.body.classList.toggle("menu-open", open);
      if (open && firstLink) firstLink.focus();
      if (!open && restoreFocus) toggle.focus();
    }

    toggle.addEventListener("click", () => {
      setOpen(toggle.getAttribute("aria-expanded") !== "true", false);
    });

    nav.addEventListener("click", (event) => {
      if (event.target.closest("a") && mobile.matches) setOpen(false, false);
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && toggle.getAttribute("aria-expanded") === "true") {
        setOpen(false, true);
      }
    });

    mobile.addEventListener("change", (event) => {
      if (!event.matches) setOpen(false, false);
      else nav.setAttribute("aria-hidden", "true");
    });

    nav.setAttribute("aria-hidden", String(mobile.matches));
  }

  const glossaryItems = document.querySelectorAll(".glossary-item");
  const hoverAvailable = window.matchMedia("(hover: hover)").matches;
  glossaryItems.forEach((item) => {
    const summary = item.querySelector("summary");
    if (hoverAvailable) {
      item.addEventListener("pointerenter", (event) => {
        if (event.pointerType !== "touch") item.open = true;
      });
      item.addEventListener("pointerleave", () => {
        if (!item.matches(":focus-within")) item.open = false;
      });
      item.addEventListener("focusin", () => { item.open = true; });
      item.addEventListener("focusout", () => {
        if (!item.matches(":focus-within") && !item.matches(":hover")) item.open = false;
      });
      if (summary) {
        summary.addEventListener("click", (event) => {
          if (item.matches(":hover") || item.matches(":focus-within")) {
            event.preventDefault();
            item.open = true;
          }
        });
      }
    }
  });

  const homeIdentity = document.querySelector("[data-home-identity]");
  const projectIntro = document.querySelector(".project-intro");
  if (!homeIdentity) return;
  const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
  let scrollFrame = 0;

  function updateEyeScale() {
    if (scrollFrame) return;
    scrollFrame = window.requestAnimationFrame(() => {
      const progress = motionPreference.matches ? Number(window.scrollY > 220) : Math.min(window.scrollY / 360, 1);
      if (projectIntro) {
        const enterPoint = window.innerHeight * 0.95;
        const travel = Math.max(window.innerHeight * 0.9, 1);
        const sectionTop = projectIntro.getBoundingClientRect().top;
        const introProgress = motionPreference.matches ? 1 : Math.max(0, Math.min((enterPoint - sectionTop) / travel, 1));
        projectIntro.style.setProperty("--intro-reveal", introProgress.toFixed(3));
        projectIntro.style.setProperty("--intro-offset", ((1 - introProgress) * 28).toFixed(1) + "px");
      }
      const header = document.querySelector(".site-header");
      const startTop = window.innerHeight * 0.5;
      const headerBounds = header ? header.getBoundingClientRect() : null;
      const endTop = headerBounds ? headerBounds.top + header.offsetHeight * 0.5 : 40;
      const eyeScale = 1 - 0.82 * progress;
      homeIdentity.style.top = (startTop + (endTop - startTop) * progress).toFixed(1) + "px";
      homeIdentity.style.transform = "translateX(-50%)";
      homeIdentity.style.setProperty("--eye-scale", eyeScale.toFixed(3));
      homeIdentity.dataset.navCompact = String(progress >= 0.62);
      homeIdentity.style.setProperty("--identity-copy-opacity", (1 - progress).toFixed(3));
      if (header) header.style.setProperty("--home-bar-opacity", progress.toFixed(3));
      scrollFrame = 0;
    });
  }

  window.addEventListener("scroll", updateEyeScale, { passive: true });
  window.addEventListener("resize", updateEyeScale, { passive: true });
  updateEyeScale();
})();


(() => {
  const eye = document.querySelector("[data-green-eye]");
  if (!eye) return;

  const sprite = eye.querySelector("[data-eye-sprite]");
  const frameWidth = 517.6;
  const frameHeight = 430;
  const frames = {
    "33": [10, 155],
    "66": [547.6, 155],
    "0": [1085.2, 155],
    "45": [1622.8, 155],
    "90": [2160.4, 155],
    "135": [10, 911],
    "180": [547.6, 911],
    "225": [1085.2, 911],
    "270": [1622.8, 911],
    "315": [2160.4, 911]
  };
  const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
  let activeAngle = "0";

  function showFrame(frameName) {
    const frame = frames[frameName] || frames["0"];
    sprite.setAttribute("viewBox", frame[0] + " " + frame[1] + " " + frameWidth + " " + frameHeight);
  }

  function openEye() {
    eye.dataset.state = "open";
    showFrame(activeAngle);
  }

  if (motionPreference.matches) {
    openEye();
    return;
  }

  const blinkIntervals = [4000, 10000, 7000, 9000, 14000];
  let blinkIndex = 0;
  let blinkTimer = 0;
  let openingTimer = 0;
  const blinkStageTimers = [];

  function scheduleBlink() {
    const delay = blinkIntervals[blinkIndex];
    blinkIndex = (blinkIndex + 1) % blinkIntervals.length;
    blinkTimer = window.setTimeout(() => {
      blinkStageTimers.length = 0;
      scheduleBlink();
      eye.dataset.state = "blink-33";
      showFrame("33");
      blinkStageTimers.push(window.setTimeout(() => {
        eye.dataset.state = "blink-66";
        showFrame("66");
      }, 70));
      blinkStageTimers.push(window.setTimeout(() => {
        eye.dataset.state = "closed";
        showFrame("66");
      }, 145));
      blinkStageTimers.push(window.setTimeout(openEye, 250));
    }, delay);
  }

  function start() {
    openEye();
    scheduleBlink();
  }

  if (eye.hasAttribute("data-home-eye")) openingTimer = window.setTimeout(start, 650);
  else start();

  function followPointer(event) {
    const bounds = eye.getBoundingClientRect();
    const dx = event.clientX - (bounds.left + bounds.width / 2);
    const dy = event.clientY - (bounds.top + bounds.height / 2);
    const radians = Math.atan2(-dy, dx);
    const degrees = (radians * 180 / Math.PI + 360) % 360;
    const angle = String((Math.round(degrees / 45) * 45) % 360);
    if (angle === activeAngle) return;
    activeAngle = angle;
    eye.dataset.gaze = angle;
    if (eye.dataset.state === "open") showFrame(angle);
  }
  window.addEventListener("pointermove", followPointer, { passive: true });
  window.addEventListener("pointerdown", followPointer, { passive: true });

  window.addEventListener("pointerleave", () => {
    activeAngle = "0";
    eye.dataset.gaze = "0";
    if (eye.dataset.state === "open") showFrame("0");
  });

  window.addEventListener("pagehide", () => {
    window.clearTimeout(openingTimer);
    window.clearTimeout(blinkTimer);
    blinkStageTimers.forEach((timer) => window.clearTimeout(timer));
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) start();
  });
})();

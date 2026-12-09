(function () {
  "use strict";

  var STORAGE_KEY = "mapmaker_tour_completed_v1";
  var STEPS = [
    {
      selector: 'section[aria-labelledby="address-heading"]',
      title: "1. Locate Your Facility",
      html: "You will enter your facility's street address here to zoom straight to your location."
    },
    {
      selector: 'section[aria-labelledby="markers-heading"]',
      title: "2. Add & Label Map Icons",
      html: "Clicking <strong>+</strong> will place an icon on the map. Once placed, you can drag it into position or click it to add notes and adjust its size."
    },
    {
      selector: 'section[aria-labelledby="zones-heading"]',
      title: "3. Draw Zones & Streets",
      html: "You will click points on the map to create a perimeter around areas like hazmat storage or staging zones, and place labels for nearby streets."
    },
    {
      selector: ".checklist-section",
      title: "4. Track Minimum Requirements",
      html: "Watch this counter as you build—reaching <strong>10 / 10</strong> shows your map covers the Health and Safety Code requirements. If your facility doesn't have conditional items, you will select <strong>Not Present</strong> here."
    },
    {
      selector: ".project-actions",
      title: "5. Export PDF or Save Backup",
      html: "When you finish your map, choose <strong>Export PDF</strong> for your CERS upload. To save an editable file for later changes, choose <strong>Save Progress</strong>."
    }
  ];

  var activeStep = -1;
  var shieldElement = null;
  var spotlightElement = null;
  var cardElement = null;
  var settleTimer = null;

  function hasSeenTour() {
    try {
      return window.localStorage.getItem(STORAGE_KEY) === "true";
    } catch (error) {
      return false;
    }
  }

  function markTourSeen() {
    try {
      window.localStorage.setItem(STORAGE_KEY, "true");
    } catch (error) {
      // Ignore storage restrictions in private browsing modes.
    }
  }

  function isMapEmpty() {
    var legendEntries = document.getElementById("legend-entries");
    if (legendEntries && !legendEntries.hidden) {
      return false;
    }
    var counters = document.querySelectorAll("[data-marker-count]");
    for (var index = 0; index < counters.length; index += 1) {
      if (Number(counters[index].textContent) > 0) {
        return false;
      }
    }
    return true;
  }

  function injectReplayButton() {
    var leftHeading = document.querySelector(".left-panel .panel-heading");
    if (!leftHeading || document.getElementById("start-mapmaker-tour")) {
      return;
    }
    var button = document.createElement("button");
    button.type = "button";
    button.id = "start-mapmaker-tour";
    button.className = "mapmaker-tour-trigger";
    button.textContent = "Take a Tour";
    button.addEventListener("click", function () {
      startTour();
    });
    leftHeading.appendChild(button);
  }

  function positionTourElements() {
    if (activeStep < 0 || !spotlightElement || !cardElement) {
      return;
    }
    var step = STEPS[activeStep];
    var target = document.querySelector(step.selector);
    if (!target) {
      return;
    }

    var padding = 6;
    var rect = target.getBoundingClientRect();
    var spotLeft = Math.max(4, rect.left - padding);
    var spotTop = Math.max(4, rect.top - padding);
    var spotWidth = Math.min(window.innerWidth - spotLeft - 4, rect.width + padding * 2);
    var spotHeight = Math.min(window.innerHeight - spotTop - 4, rect.height + padding * 2);

    spotlightElement.style.left = spotLeft + "px";
    spotlightElement.style.top = spotTop + "px";
    spotlightElement.style.width = Math.max(24, spotWidth) + "px";
    spotlightElement.style.height = Math.max(24, spotHeight) + "px";

    var cardRect = cardElement.getBoundingClientRect();
    var cardWidth = cardRect.width || 300;
    var cardHeight = cardRect.height || 175;
    var gap = 14;
    var margin = 12;
    var left;
    var top;

    var spaceRight = window.innerWidth - (spotLeft + spotWidth) - margin;
    var spaceLeft = spotLeft - margin;

    if (spaceRight >= cardWidth + gap) {
      left = spotLeft + spotWidth + gap;
      top = spotTop;
    } else if (spaceLeft >= cardWidth + gap) {
      left = spotLeft - cardWidth - gap;
      top = spotTop;
    } else {
      left = spotLeft + (spotWidth - cardWidth) / 2;
      if (spotTop + spotHeight + gap + cardHeight <= window.innerHeight - margin) {
        top = spotTop + spotHeight + gap;
      } else {
        top = spotTop - cardHeight - gap;
      }
    }

    left = Math.max(margin, Math.min(window.innerWidth - cardWidth - margin, left));
    top = Math.max(margin, Math.min(window.innerHeight - cardHeight - margin, top));

    cardElement.style.left = left + "px";
    cardElement.style.top = top + "px";
  }

  function renderStep(index) {
    activeStep = index;
    var step = STEPS[index];
    var target = document.querySelector(step.selector);
    if (!target) {
      endTour(true);
      return;
    }

    if (typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
    }

    var isLast = index === STEPS.length - 1;
    cardElement.innerHTML =
      '<div class="mapmaker-tour-header">' +
        '<span class="mapmaker-tour-step-pill">Map Maker Tour · ' + (index + 1) + " of " + STEPS.length + "</span>" +
      "</div>" +
      '<h3 class="mapmaker-tour-title">' + step.title + "</h3>" +
      '<p class="mapmaker-tour-body">' + step.html + "</p>" +
      '<div class="mapmaker-tour-footer">' +
        '<button type="button" class="mapmaker-tour-btn mapmaker-tour-skip" data-tour-action="skip">Skip</button>' +
        '<div class="mapmaker-tour-nav">' +
          (index > 0
            ? '<button type="button" class="mapmaker-tour-btn mapmaker-tour-back" data-tour-action="back">Back</button>'
            : "") +
          '<button type="button" class="mapmaker-tour-btn mapmaker-tour-next" data-tour-action="next">' +
            (isLast ? "Done" : "Next") +
          "</button>" +
        "</div>" +
      "</div>";

    positionTourElements();
    if (settleTimer) {
      window.clearTimeout(settleTimer);
    }
    settleTimer = window.setTimeout(positionTourElements, 260);

    var nextButton = cardElement.querySelector('[data-tour-action="next"]');
    if (nextButton) {
      nextButton.focus({ preventScroll: true });
    }
  }

  function handleCardClick(event) {
    var actionTarget = event.target.closest("[data-tour-action]");
    if (!actionTarget) {
      return;
    }
    var action = actionTarget.getAttribute("data-tour-action");
    if (action === "skip") {
      endTour(true);
    } else if (action === "back" && activeStep > 0) {
      renderStep(activeStep - 1);
    } else if (action === "next") {
      if (activeStep < STEPS.length - 1) {
        renderStep(activeStep + 1);
      } else {
        endTour(true);
      }
    }
  }

  function handleKeyDown(event) {
    if (activeStep < 0) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      endTour(true);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      if (activeStep < STEPS.length - 1) {
        renderStep(activeStep + 1);
      } else {
        endTour(true);
      }
    } else if (event.key === "ArrowLeft" && activeStep > 0) {
      event.preventDefault();
      renderStep(activeStep - 1);
    }
  }

  function startTour() {
    if (activeStep >= 0) {
      renderStep(0);
      return;
    }

    shieldElement = document.createElement("div");
    shieldElement.className = "mapmaker-tour-shield";

    spotlightElement = document.createElement("div");
    spotlightElement.className = "mapmaker-tour-spotlight";
    spotlightElement.setAttribute("aria-hidden", "true");

    cardElement = document.createElement("div");
    cardElement.className = "mapmaker-tour-card";
    cardElement.setAttribute("role", "dialog");
    cardElement.setAttribute("aria-modal", "true");
    cardElement.setAttribute("aria-label", "Site Map Maker Tour");
    cardElement.addEventListener("click", handleCardClick);

    document.body.appendChild(shieldElement);
    document.body.appendChild(spotlightElement);
    document.body.appendChild(cardElement);

    window.addEventListener("resize", positionTourElements);
    window.addEventListener("scroll", positionTourElements, true);
    document.addEventListener("keydown", handleKeyDown, true);

    renderStep(0);
  }

  function endTour(remember) {
    if (remember) {
      markTourSeen();
    }
    if (settleTimer) {
      window.clearTimeout(settleTimer);
      settleTimer = null;
    }
    activeStep = -1;
    window.removeEventListener("resize", positionTourElements);
    window.removeEventListener("scroll", positionTourElements, true);
    document.removeEventListener("keydown", handleKeyDown, true);

    if (shieldElement) {
      shieldElement.remove();
      shieldElement = null;
    }
    if (spotlightElement) {
      spotlightElement.remove();
      spotlightElement = null;
    }
    if (cardElement) {
      cardElement.remove();
      cardElement = null;
    }
  }

  function initTour() {
    injectReplayButton();
    if (!hasSeenTour() && isMapEmpty()) {
      window.setTimeout(function () {
        if (isMapEmpty()) {
          startTour();
        }
      }, 450);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initTour);
  } else {
    initTour();
  }
}());
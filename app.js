(function () {
  "use strict";

  var DEFAULT_CENTER = [36.7783, -119.4179];
  var DEFAULT_ZOOM = 6;
  var PROJECT_FORMAT = "cers-hmbp-site-map";
  var PROJECT_VERSION = 1;
  var AUTOSAVE_KEY = "cers-hmbp_autosave_v1";

  var mapElement = document.getElementById("map");
  var mapSnapshotCanvas = document.getElementById("pdf-map-snapshot");
  var workspaceElement = document.querySelector(".workspace");
  var addressForm = document.getElementById("address-form");
  var addressSearch = document.getElementById("address-search");
  var addressStatus = document.getElementById("address-status");
  var rotationSlider = document.getElementById("rotation-slider");
  var northArrowNeedle = document.getElementById("north-arrow-needle");
  var markerSizeInput = document.getElementById("marker-size");
  var markerSizeValue = document.getElementById("marker-size-value");
  var satelliteToggle = document.getElementById("satellite-toggle");
  var labelsToggle = document.getElementById("labels-toggle");
  var lockToggle = document.getElementById("lock-toggle");
  var lockBadge = document.getElementById("lock-badge");
  var checklistCount = document.getElementById("checklist-count");
  var actionStatus = document.getElementById("action-status");
  var projectFileInput = document.getElementById("project-file");
  var completionBanner = document.getElementById("completion-banner");
  var completionFireworks = document.getElementById("completion-fireworks");
  var checklistSection = document.querySelector(".checklist-section");
  var checklistCompletionBadge = document.getElementById("checklist-completion-badge");
  var complianceDialog = document.getElementById("compliance-dialog");
  var complianceMissingItems = document.getElementById("compliance-missing-items");
  var complianceRequiredWarning = document.getElementById("compliance-required-warning");
  var confirmMissingExportButton = document.getElementById("confirm-missing-export");
  var facilityValidationBanner = document.getElementById("facility-validation-banner");
  var workspaceStage = document.getElementById("workspace-stage");
  var workspaceScale = 1;
  var titleInputs = {
    facilityName: document.getElementById("facility-name"),
    cersId: document.getElementById("cers-id"),
    facilityAddress: document.getElementById("facility-address"),
    mapDate: document.getElementById("map-date"),
    preparer: document.getElementById("preparer")
  };
  var checklistInputs = Array.prototype.slice.call(
    document.querySelectorAll(".checklist input[data-item]")
  );
  var previousChecklistComplete = 0;
  var facilityValidationAttempted = false;
  var celebrationTimeout = null;
  var collisionResolutionFrame = 0;
  var editingLabelElement = null;
  var activePopupElement = null;
  var popupDragMoveHandler = null;
  var popupDragUpHandler = null;
  var editingFeature = null;
  var guidanceHighlightTimers = new Map();
  var drawingStatusTimer = null;
  var pendingComplianceMissing = null;
  var autoOpenedMarkerTypes = new Set();
  var CUSTOM_COLORS = ["#1e293b", "#dc2626", "#2563eb", "#16a34a", "#9333ea"];
  var autoSaveTimer = null;
  var isApplyingProject = false;

  if (!window.L || typeof L.map !== "function") {
    addressStatus.textContent = "The map library could not be loaded. Check your internet connection and reload.";
    return;
  }

  function normalizeTextSize(value) {
    var size = Number(value);
    if (!Number.isFinite(size)) {
      return 13;
    }
    return Math.max(10, Math.min(22, Math.round(size)));
  }

  var map = L.map(mapElement, {
    center: DEFAULT_CENTER,
    zoom: DEFAULT_ZOOM,
    preferCanvas: true,
    zoomSnap: 0.25,
    zoomDelta: 0.25,
    wheelPxPerZoomLevel: 120,
    maxZoom: 21,
    zoomControl: true,
    rotate: true,
    rotateControl: false,
    bearing: 0,
    touchRotate: false,
    attributionControl: true
  });

  map.on("dblclick", function (event) {
    if (!drawMode) {
      return;
    }
    if (event.originalEvent) {
      L.DomEvent.stop(event.originalEvent);
    }
    finishDrawing();
  });
  var movementMethods = {
    panBy: map.panBy,
    panTo: map.panTo,
    setView: map.setView,
    flyTo: map.flyTo
  };
  var polygonLeaderOverlay = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  polygonLeaderOverlay.classList.add("polygon-leader-overlay");
  polygonLeaderOverlay.setAttribute("aria-hidden", "true");
  mapElement.appendChild(polygonLeaderOverlay);
  var vertexHandlesPane = map.createPane("vertexHandlesPane");
  vertexHandlesPane.style.zIndex = "675";

  var hazmatPatternCanvas = null;
  var hazmatPatternContext = null;
  var hazmatCanvasPattern = null;
  function getHazmatCanvasPattern(context) {
    if (!hazmatPatternCanvas) {
      hazmatPatternCanvas = document.createElement("canvas");
      hazmatPatternCanvas.width = 8;
      hazmatPatternCanvas.height = 8;
      var patternContext = hazmatPatternCanvas.getContext("2d");
      patternContext.fillStyle = "#f0a637";
      patternContext.fillRect(0, 0, 8, 8);
      patternContext.strokeStyle = "#c54432";
      patternContext.lineWidth = 2;
      patternContext.beginPath();
      patternContext.moveTo(-4, 8);
      patternContext.lineTo(8, -4);
      patternContext.moveTo(4, 12);
      patternContext.lineTo(12, 0);
      patternContext.stroke();
    }
    if (hazmatPatternContext !== context) {
      hazmatPatternContext = context;
      hazmatCanvasPattern = context.createPattern(hazmatPatternCanvas, "repeat");
    }
    return hazmatCanvasPattern;
  }

  var HmbpCanvasRenderer = L.Canvas.extend({
    _fillStroke: function (context, layer) {
      if (!layer.options.hazmatHatch) {
        L.Canvas.prototype._fillStroke.call(this, context, layer);
        return;
      }
      var options = layer.options;
      if (options.fill) {
        context.globalAlpha = options.fillOpacity;
        context.fillStyle = getHazmatCanvasPattern(context);
        context.fill(options.fillRule || "evenodd");
      }
      if (options.stroke && options.weight !== 0) {
        if (options.dashArray) {
          var dashArray = Array.isArray(options.dashArray)
            ? options.dashArray
            : String(options.dashArray).split(/[ ,]+/).map(Number);
          context.setLineDash(dashArray);
        } else {
          context.setLineDash([]);
        }
        context.globalAlpha = options.opacity;
        context.lineWidth = options.weight;
        context.strokeStyle = options.color;
        context.lineCap = options.lineCap;
        context.lineJoin = options.lineJoin;
        context.stroke();
      }
    }
  });
  var featureCanvasRenderer = new HmbpCanvasRenderer({ padding: 0.5 });
  map.options.renderer = featureCanvasRenderer;
  featureCanvasRenderer.addTo(map);

  var features = [];
  var drawMode = null;
  var streetPlacementMode = false;
  var streetPlacementBadge = document.createElement("div");
  streetPlacementBadge.className = "street-placement-badge";
  streetPlacementBadge.textContent = "Click on street to place label";
  streetPlacementBadge.hidden = true;
  mapElement.appendChild(streetPlacementBadge);
  var drawingFinishHint = document.createElement("div");
  drawingFinishHint.className = "drawing-finish-hint";
  drawingFinishHint.textContent = "Click to finish drawing";
  drawingFinishHint.hidden = true;
  mapElement.appendChild(drawingFinishHint);
  var previewLayer = null;
  var drawingVertexLayers = [];
  var editingVertexLayers = [];
  var markerScale = Number(markerSizeInput.value) / 100;
  var notPresent = {
    loading: false,
    roads: false,
    drains: false,
    shutoffs: false
  };

  var imageryLayer = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    {
      attribution: "Tiles &copy; Esri",
      crossOrigin: "anonymous",
      maxNativeZoom: 19,
      maxZoom: 21
    }
  ).addTo(map);

  var labelLayer = L.tileLayer(
    "https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}",
    {
      attribution: "Reference &copy; Esri",
      crossOrigin: "anonymous",
      maxNativeZoom: 18,
      maxZoom: 21
    }
  );

  L.control.scale({
    position: "bottomleft",
    imperial: true,
    metric: true,
    maxWidth: 120
  }).addTo(map);

  map.whenReady(function () {
    map.invalidateSize();
  });

  function updateWorkspaceScale() {
    var stageNaturalWidth = workspaceStage.offsetWidth;
    var scale = Math.min(1, (window.innerWidth - 24) / stageNaturalWidth);
    if (!Number.isFinite(scale) || scale <= 0) {
      scale = 0.1;
    }
    var workspaceStyle = getComputedStyle(workspaceElement);
    var paddingLeft = parseFloat(workspaceStyle.paddingLeft) || 0;
    var paddingRight = parseFloat(workspaceStyle.paddingRight) || 0;
    var contentWidth = Math.max(
      1,
      (document.documentElement.clientWidth || window.innerWidth) - paddingLeft - paddingRight
    );
    var naturalStageHeight = workspaceStage.offsetHeight;
    workspaceScale = scale;
    workspaceStage.style.transform = "scale(" + scale + ")";
    workspaceStage.style.marginLeft =
      ((contentWidth - workspaceStage.offsetWidth) / 2) + "px";
    workspaceStage.style.marginRight = "0";
    workspaceStage.style.marginBottom =
      (naturalStageHeight * (scale - 1)) + "px";
  }

  window.addEventListener("load", updateWorkspaceScale);
  window.addEventListener("resize", updateWorkspaceScale);
  window.addEventListener("orientationchange", updateWorkspaceScale);
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", updateWorkspaceScale);
  }

  function normalizeBearing(value) {
    var bearing = Number(value);
    if (!Number.isFinite(bearing)) {
      return 0;
    }
    return ((bearing % 360) + 360) % 360;
  }

  function updateBearing(degrees) {
    var bearing = normalizeBearing(degrees);
    map.setBearing(bearing);
    var displayBearing = Number(degrees) === 360 ? 360 : Math.round(bearing);
    rotationSlider.value = String(displayBearing);
    northArrowNeedle.style.transform = "rotate(" + bearing + "deg)";
  }

  map.on("rotate", function () {
    var bearing = normalizeBearing(map.getBearing());
    rotationSlider.value = String(Math.round(bearing));
    northArrowNeedle.style.transform = "rotate(" + bearing + "deg)";
    updateFeatureOrientations();
    updatePolygonLeaderLines();
    scheduleResolveLabelCollisions();
    scheduleAutosave();
  });

  rotationSlider.addEventListener("input", function () {
    updateBearing(rotationSlider.value);
  });

  Array.prototype.forEach.call(document.querySelectorAll("[data-rotation]"), function (button) {
    button.addEventListener("click", function () {
      updateBearing(map.getBearing() + Number(button.getAttribute("data-rotation")));
    });
  });

  document.getElementById("reset-north").addEventListener("click", function () {
    updateBearing(0);
  });

  function setMarkerSize(value) {
    var size = Math.max(40, Math.min(140, Number(value)));
    markerScale = size / 100;
    markerSizeInput.value = String(size);
    markerSizeValue.value = markerSizeInput.value + "%";
    markerSizeValue.textContent = markerSizeValue.value;
    Array.prototype.forEach.call(document.querySelectorAll(".feature-popover-icon-size"), function (input) {
      input.value = markerSizeInput.value;
      input.nextElementSibling.textContent = markerSizeValue.value;
    });
    resizeFeatureIcons();
    scheduleResolveLabelCollisions();
  }

  markerSizeInput.addEventListener("input", function () {
    setMarkerSize(markerSizeInput.value);
  });

  labelsToggle.addEventListener("change", function () {
    if (labelsToggle.checked && satelliteToggle.checked) {
      labelLayer.addTo(map);
    } else {
      map.removeLayer(labelLayer);
    }
    syncChecklistFromFeatures();
  });

  satelliteToggle.addEventListener("change", function () {
    if (satelliteToggle.checked) {
      imageryLayer.addTo(map);
      if (labelsToggle.checked) {
        labelLayer.addTo(map);
      }
      mapElement.style.backgroundColor = "";
    } else {
      map.removeLayer(labelLayer);
      map.removeLayer(imageryLayer);
      mapElement.style.backgroundColor = "#ffffff";
    }
    syncChecklistFromFeatures();
  });

  function setMapLocked(locked) {
    var handlers = [
      map.dragging,
      map.touchZoom,
      map.scrollWheelZoom,
      map.boxZoom,
      map.keyboard
    ];

    handlers.forEach(function (handler) {
      if (!handler) {
        return;
      }
      if (locked) {
        handler.disable();
      } else {
        handler.enable();
      }
    });
    if (locked || drawMode) {
      map.doubleClickZoom.disable();
    } else {
      map.doubleClickZoom.enable();
    }
    ["panBy", "panTo", "setView", "flyTo"].forEach(function (methodName) {
      if (locked) {
        map[methodName] = function () {
          if (lockToggle.checked) {
            return map;
          }
          return movementMethods[methodName].apply(map, arguments);
        };
      } else {
        map[methodName] = movementMethods[methodName];
      }
    });

    rotationSlider.disabled = locked;
    Array.prototype.forEach.call(document.querySelectorAll("[data-rotation], #reset-north"), function (button) {
      button.disabled = locked;
    });
    mapElement.classList.toggle("map-locked", locked);
    Array.prototype.forEach.call(mapElement.querySelectorAll(".leaflet-control-zoom a"), function (button) {
      if (locked) {
        button.setAttribute("aria-disabled", "true");
        button.setAttribute("tabindex", "-1");
      } else {
        button.removeAttribute("aria-disabled");
        button.setAttribute("tabindex", "0");
      }
    });
    lockBadge.hidden = !locked;
  }

  mapElement.addEventListener("click", function (event) {
    if (!lockToggle.checked || !event.target.closest) {
      return;
    }
    if (event.target.closest(".leaflet-control-zoom")) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);

  mapElement.addEventListener("wheel", function (event) {
    if (!lockToggle.checked) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true, passive: false });

  mapElement.addEventListener("scroll", function () {
    if (mapElement.scrollTop !== 0) {
      mapElement.scrollTop = 0;
    }
    if (mapElement.scrollLeft !== 0) {
      mapElement.scrollLeft = 0;
    }
  }, { passive: true });

  lockToggle.addEventListener("change", function () {
    setMapLocked(lockToggle.checked);
  });

  checklistInputs.forEach(function (input) {
    input.disabled = true;
  });

  var addressResults = document.getElementById("address-results");

  function clearAddressResults() {
    addressResults.replaceChildren();
    addressResults.hidden = true;
    addressSearch.setAttribute("aria-expanded", "false");
  }

  function isCaliforniaResult(candidate) {
    var attributes = candidate && candidate.attributes;
    var matchAddress = attributes && attributes.Match_addr;
    return Boolean(attributes &&
      (attributes.Region === "California" ||
        (typeof matchAddress === "string" && /,\s*CA(?:\s|,|$)/i.test(matchAddress))));
  }

  function formatCaliforniaAddress(candidate) {
    var attributes = candidate.attributes || {};
    var street = String(attributes.StAddr || "").trim();
    var city = String(attributes.City || "").trim();
    var postal = String(attributes.Postal || "").trim();
    var parts = [];

    if (street) {
      parts.push(street);
    }
    if (city) {
      parts.push(city);
    }
    if (parts.length) {
      parts.push(postal ? "CA " + postal : "CA");
      return parts.join(", ");
    }
    return String(attributes.Match_addr || "").replace(/, California(?=,|$)/i, ", CA");
  }

  function selectAddress(candidate, query) {
    if (!isCaliforniaResult(candidate)) {
      clearAddressResults();
      addressStatus.textContent = "Only California addresses can be selected.";
      return;
    }

    var latitude = Number(candidate.location && candidate.location.y);
    var longitude = Number(candidate.location && candidate.location.x);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      clearAddressResults();
      addressStatus.textContent = "The address search returned invalid coordinates.";
      return;
    }

    map.flyTo([latitude, longitude], 19);
    titleInputs.facilityAddress.value = formatCaliforniaAddress(candidate) || query;
    if (facilityValidationAttempted) {
      updateFacilityValidationState();
    }
    clearAddressResults();
    addressStatus.textContent = "Map centered on the address. You can edit Facility Address in the title block.";
  }

  function showAddressResults(results, query) {
    clearAddressResults();
    results.forEach(function (result) {
      var option = document.createElement("button");
      option.type = "button";
      option.className = "address-result";
      option.setAttribute("role", "option");
      option.textContent = formatCaliforniaAddress(result) ||
        String(result.attributes.Match_addr || "California address match");
      option.addEventListener("click", function () {
        selectAddress(result, query);
      });
      addressResults.appendChild(option);
    });
    addressResults.hidden = results.length === 0;
    addressSearch.setAttribute("aria-expanded", results.length > 0 ? "true" : "false");
  }

  function requestAddressCandidates(singleLine) {
    var searchParameters = new URLSearchParams({
      SingleLine: singleLine,
      countryCode: "USA",
      searchExtent: "-124.48,32.53,-114.13,42.01",
      outFields: "Match_addr,StAddr,City,Region,Postal",
      maxLocations: "6",
      f: "json"
    });
    var searchUrl = "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?" +
      searchParameters.toString();

    return fetch(searchUrl, {
      headers: { Accept: "application/json" }
    }).then(function (response) {
      if (!response.ok) {
        throw new Error("Address search returned HTTP " + response.status + ".");
      }
      return response.json();
    }).then(function (results) {
      if (!results || !Array.isArray(results.candidates)) {
        throw new Error("The address search returned an invalid response.");
      }
      return results;
    });
  }

  addressForm.addEventListener("submit", function (event) {
    event.preventDefault();
    clearAddressResults();
    if (lockToggle.checked) {
      addressStatus.textContent = "Unlock Map View before searching to reposition the map.";
      return;
    }
    var query = addressSearch.value.trim();
    if (!query) {
      addressStatus.textContent = "Enter a facility address to search.";
      addressSearch.focus();
      return;
    }

    var submitButton = addressForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    addressStatus.textContent = "Searching California addresses…";
    requestAddressCandidates(query)
      .then(function (results) {
        var californiaResults = results.candidates.filter(isCaliforniaResult);
        if (californiaResults.length === 0 &&
            !/(?:\bCalifornia\b|,\s*CA\b)/i.test(query)) {
          return requestAddressCandidates(query + ", California");
        }
        return results;
      })
      .then(function (results) {
        var californiaResults = results.candidates.filter(isCaliforniaResult);
        if (californiaResults.length === 0) {
          addressStatus.textContent = "No matching California address was found. Try a more specific search.";
          return;
        }
        if (californiaResults.length === 1) {
          selectAddress(californiaResults[0], query);
          return;
        }
        showAddressResults(californiaResults, query);
        addressStatus.textContent = "Found " + californiaResults.length + " California matches. Choose the correct address.";
      })
      .catch(function (error) {
        addressStatus.textContent = "Address search failed: " + error.message;
      })
      .finally(function () {
        submitButton.disabled = false;
      });
  });

  addressSearch.addEventListener("input", clearAddressResults);

  var FEATURE_DEFINITIONS = {
    access: {
      label: "Access / Exit Point",
      geometry: "point",
      code: "AE",
      color: "#1687b9",
      shape: "square"
    },
    equipment: {
      label: "Emergency Response Equipment",
      geometry: "point",
      code: "ER",
      color: "#ee9226",
      shape: "circle"
    },
    shutoff: {
      label: "Emergency Shutoff",
      geometry: "point",
      code: "ES",
      color: "#d94c3e",
      shape: "octagon"
    },
    stormDrain: {
      label: "Storm Drain",
      geometry: "point",
      code: "SD",
      color: "#3d9ac8",
      shape: "diamond"
    },
    sewerDrain: {
      label: "Sewer Drain",
      geometry: "point",
      code: "SW",
      color: "#7057a5",
      shape: "hexagon"
    },
    flowArrow: {
      label: "Arrow",
      geometry: "point",
      color: "#126e69",
      shape: "arrow"
    },
    hazmatArea: {
      label: "Hazardous Material Handling & Storage Area",
      geometry: "polygon",
      color: "#c54432",
      fill: "#f0a637",
      defaultLabel: "Hazardous Material Handling & Storage Area"
    },
    stagingArea: {
      label: "Evacuation Staging Area",
      geometry: "polygon",
      color: "#24764d",
      fill: "#56b77a",
      defaultLabel: "Evacuation Staging Area"
    },
    loadingArea: {
      label: "Loading Area",
      geometry: "polygon",
      color: "#246ba0",
      fill: "#4b9ed2",
      defaultLabel: "Loading Area"
    },
    internalRoad: {
      label: "Internal Road",
      geometry: "line",
      color: "#344957",
      defaultLabel: ""
    },
    customZone: {
      label: "Custom Zone",
      geometry: "polygon",
      color: "#7651a5",
      fill: "#d8c8ed",
      defaultLabel: "Custom Zone"
    },
    customLine: {
      label: "Custom Line",
      geometry: "line",
      color: "#d04f91",
      defaultLabel: "Custom Line"
    },
    adjacentStreet: {
      label: "Adjacent Street",
      geometry: "point",
      color: "#243d4c",
      defaultLabel: "Adjacent Street",
      defaultTextSize: 13
    }
  };
  var CHECKLIST_FEATURE_TYPES = {
    streets: ["adjacentStreet"],
    access: ["access"],
    staging: ["stagingArea"],
    hazmat: ["hazmatArea"],
    equipment: ["equipment"],
    loading: ["loadingArea"],
    roads: ["internalRoad"],
    drains: ["stormDrain", "sewerDrain"],
    shutoffs: ["shutoff"]
  };
  var NOT_PRESENT_ITEMS = ["loading", "roads", "drains", "shutoffs"];
  var NOT_PRESENT_LEGEND_LABELS = {
    loading: "Loading Areas",
    roads: "Internal Roads",
    drains: "Storm and Sewer Drains",
    shutoffs: "Emergency Shutoffs"
  };
  var LEGEND_ORDER = [
    "access",
    "equipment",
    "shutoff",
    "stormDrain",
    "sewerDrain",
    "flowArrow",
    "hazmatArea",
    "stagingArea",
    "loadingArea",
    "internalRoad",
    "customZone",
    "customLine",
    "adjacentStreet"
  ];
  var featureSequence = 0;
  var finishDrawingButton = document.getElementById("finish-drawing");
  var drawingActions = document.getElementById("drawing-actions");
  var drawingStatus = document.getElementById("drawing-status");
  var legendPlaceholder = document.getElementById("legend-placeholder");
  var legendEntries = document.getElementById("legend-entries");
  var legendNotPresentTemplate = document.getElementById("legend-not-present-template");
  var checklistToolTargets = {
    streets: ['#add-street-label'],
    access: ['[data-marker-type="access"]'],
    staging: ['[data-draw-type="stagingArea"]'],
    hazmat: ['[data-draw-type="hazmatArea"]'],
    equipment: ['[data-marker-type="equipment"]'],
    loading: ['[data-draw-type="loadingArea"]'],
    roads: ['[data-draw-type="internalRoad"]'],
    drains: ['[data-marker-type="stormDrain"]', '[data-marker-type="sewerDrain"]'],
    shutoffs: ['[data-marker-type="shutoff"]']
  };

  function highlightControls(selectors) {
    var highlighted = new Set();
    selectors.forEach(function (selector) {
      document.querySelectorAll(selector).forEach(function (control) {
        if (highlighted.has(control)) {
          return;
        }
        highlighted.add(control);
        control.classList.add("is-guidance-highlight");
        if (guidanceHighlightTimers.has(control)) {
          window.clearTimeout(guidanceHighlightTimers.get(control));
        }
        guidanceHighlightTimers.set(control, window.setTimeout(function () {
          control.classList.remove("is-guidance-highlight");
          guidanceHighlightTimers.delete(control);
        }, 2500));
      });
    });
  }

  function highlightChecklistTools(key) {
    highlightControls(checklistToolTargets[key] || []);
  }

  function showDrawingStatus(message, duration) {
    drawingStatus.textContent = message;
    if (drawingStatusTimer !== null) {
      window.clearTimeout(drawingStatusTimer);
    }
    drawingStatusTimer = window.setTimeout(function () {
      if (drawingStatus.textContent === message) {
        drawingStatus.textContent = "";
      }
      drawingStatusTimer = null;
    }, duration);
  }

  function showPlacedFeatureHint(feature) {
    showDrawingStatus(
      "Placed " + FEATURE_DEFINITIONS[feature.type].label +
        ". Click any placed item on the map to open its popup to edit labels, adjust/rotate, or delete it.",
      4500
    );
  }

  ["required-checklist", "conditional-checklist"].forEach(function (id) {
    var checklist = document.getElementById(id);
    checklist.addEventListener("click", function (event) {
      if (event.target.closest("[data-not-present]")) {
        return;
      }
      var row = event.target.closest("li");
      var input = row && row.querySelector("input[data-item]");
      if (!input || input.getAttribute("data-item") === "north") {
        return;
      }
      var wasChecked = event.target === input ? !input.checked : input.checked;
      event.preventDefault();
      if (!wasChecked) {
        highlightChecklistTools(input.getAttribute("data-item"));
      }
    });
  });

  function countFeatures(type) {
    return features.filter(function (feature) {
      return feature.type === type;
    }).length;
  }

  function updateMarkerCounters() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-marker-count]"), function (counter) {
      var type = counter.getAttribute("data-marker-count");
      var count = countFeatures(type);
      counter.textContent = String(count);
      var markerButton = document.querySelector('[data-marker-type="' + type + '"]');
      if (markerButton) {
        markerButton.closest(".palette-item").classList.toggle("is-added", count > 0);
      }
      var removeButton = document.querySelector('[data-marker-remove="' + type + '"]');
      if (removeButton) {
        removeButton.disabled = count === 0;
      }
    });
    updateZoneClearButtons();
  }

  function updateZoneClearButtons() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-clear-type]"), function (button) {
      var count = countFeatures(button.getAttribute("data-clear-type"));
      button.disabled = count === 0;
      button.closest(".zone-tool-row").classList.toggle("is-added", count > 0);
    });
  }

  function updateChecklistCount() {
    var complete = checklistInputs.filter(function (input) {
      return input.checked;
    }).length;
    checklistCount.textContent = complete + " / " + checklistInputs.length;
    if (complete === checklistInputs.length && previousChecklistComplete < checklistInputs.length) {
      celebrateCompletion();
    }
    previousChecklistComplete = complete;
  }

  function celebrateCompletion() {
    var colors = ["#f8d45c", "#58e0a1", "#6cc8ff", "#ff7394", "#ffffff"];
    var bursts = [
      { left: 18, top: 28, delay: 0 },
      { left: 50, top: 18, delay: 300 },
      { left: 82, top: 30, delay: 650 }
    ];
    completionBanner.hidden = false;
    checklistCompletionBadge.hidden = false;
    checklistSection.classList.remove("is-complete");
    void checklistSection.offsetWidth;
    checklistSection.classList.add("is-complete");
    completionFireworks.replaceChildren();
    bursts.forEach(function (burst, burstIndex) {
      for (var index = 0; index < 18; index += 1) {
        var angle = (Math.PI * 2 * index) / 18;
        var radius = 62 + ((index + burstIndex) % 4) * 13;
        var particle = document.createElement("span");
        particle.className = "firework-particle" + (index % 5 === 0 ? " firework-sparkle" : "");
        particle.style.left = burst.left + "%";
        particle.style.top = burst.top + "%";
        particle.style.setProperty("--firework-x", Math.round(Math.cos(angle) * radius) + "px");
        particle.style.setProperty("--firework-y", Math.round(Math.sin(angle) * radius) + "px");
        particle.style.setProperty("--firework-color", colors[index % colors.length]);
        particle.style.animationDelay = burst.delay + "ms";
        completionFireworks.appendChild(particle);
      }
    });
    completionFireworks.hidden = false;
    if (celebrationTimeout !== null) {
      window.clearTimeout(celebrationTimeout);
    }
    celebrationTimeout = window.setTimeout(function () {
      completionBanner.hidden = true;
      checklistCompletionBadge.hidden = true;
      checklistSection.classList.remove("is-complete");
      completionFireworks.hidden = true;
      completionFireworks.replaceChildren();
      celebrationTimeout = null;
    }, 3500);
  }

  function syncChecklistFromFeatures() {
    checklistInputs.forEach(function (input) {
      var key = input.getAttribute("data-item");
      if (key === "north") {
        input.checked = true;
        input.disabled = true;
        return;
      }
      var relevantTypes = CHECKLIST_FEATURE_TYPES[key] || [];
      var isPresent = features.some(function (feature) {
        return relevantTypes.indexOf(feature.type) !== -1;
      }) || (key === "streets" && labelsToggle.checked && satelliteToggle.checked);
      if (isPresent && Object.prototype.hasOwnProperty.call(notPresent, key)) {
        notPresent[key] = false;
      }
      input.checked = isPresent || Boolean(notPresent[key]);
      input.disabled = key === "north";
      var notPresentButton = document.querySelector('[data-not-present="' + key + '"]');
      if (notPresentButton) {
        notPresentButton.disabled = isPresent;
        notPresentButton.setAttribute("aria-pressed", notPresent[key] ? "true" : "false");
      }
    });
    updateChecklistCount();
  }

  NOT_PRESENT_ITEMS.forEach(function (key) {
    var button = document.querySelector('[data-not-present="' + key + '"]');
    button.addEventListener("click", function () {
      notPresent[key] = !notPresent[key];
      syncChecklistFromFeatures();
      renderLegend();
      scheduleAutosave();
    });
  });

  function appendLegendEntry(type, matchingFeatures, labelText) {
    var definition = FEATURE_DEFINITIONS[type];
    var customFeature = (type === "customZone" || type === "customLine" || type === "flowArrow")
      ? matchingFeatures[0]
      : null;
    var featureColor = (customFeature && customFeature.color) || definition.color;
    var count = matchingFeatures.length;
    var entry = document.createElement("div");
    entry.className = "legend-entry";
    var symbol = document.createElement("span");
    symbol.className = "legend-swatch";
    symbol.style.borderColor = featureColor;
    if (definition.geometry === "polygon") {
      symbol.classList.add("legend-area-swatch");
      if (type === "hazmatArea") {
        symbol.classList.add("legend-hazmat-swatch");
      } else if (type === "customZone") {
        symbol.classList.add("legend-custom-zone-swatch");
        symbol.style.backgroundColor = customZoneFill(featureColor);
      } else {
        symbol.style.backgroundColor = definition.fill;
      }
    } else if (definition.geometry === "line") {
      symbol.classList.add(
        type === "customLine" ? "legend-custom-line-swatch" : "legend-road-swatch"
      );
      symbol.style.backgroundColor = featureColor;
    } else if (type === "adjacentStreet") {
      symbol.classList.add("legend-adjacent-street-swatch");
    } else {
      symbol.classList.add("legend-point-swatch");
      symbol.style.backgroundColor = featureColor;
      symbol.textContent = definition.code || (type === "flowArrow" ? "↑" : "");
    }
    var label = document.createElement("span");
    label.className = "legend-label";
    var notes = matchingFeatures
      .map(function (feature) {
        if (definition.geometry === "point" && type !== "adjacentStreet") {
          return feature.note.trim();
        }
        var customLabel = feature.label.trim();
        return customLabel && customLabel !== (definition.defaultLabel || "")
          ? customLabel
          : "";
      })
      .filter(function (value) {
        return value;
      });
    label.textContent = labelText || (definition.label +
      (notes.length
        ? " (" + (function () {
          var summary = notes.join(", ");
          return summary.length > 42
            ? summary.slice(0, 42).replace(/\s+$/, "") + "…"
            : summary;
        }()) + ")"
        : ""));
    var amount = document.createElement("span");
    amount.className = "legend-amount";
    amount.textContent = count > 1 ? "×" + count : "";
    entry.appendChild(symbol);
    entry.appendChild(label);
    entry.appendChild(amount);
    legendEntries.appendChild(entry);
  }

  function renderLegend() {
    syncChecklistFromFeatures();
    legendEntries.replaceChildren();
    var shown = 0;
    LEGEND_ORDER.forEach(function (type) {
      var matchingFeatures = features.filter(function (feature) {
        return feature.type === type;
      });
      if (!matchingFeatures.length) {
        return;
      }
      if (type === "customZone" || type === "customLine" || type === "flowArrow") {
        var groups = new Map();
        matchingFeatures.forEach(function (feature) {
          var rawLabel = type === "flowArrow" ? feature.note.trim() : feature.label.trim();
          var label = rawLabel || FEATURE_DEFINITIONS[type].defaultLabel || FEATURE_DEFINITIONS[type].label;
          var color = feature.color || FEATURE_DEFINITIONS[type].color;
          var key = label + "\u0000" + color;
          if (!groups.has(key)) {
            groups.set(key, { label: label, features: [] });
          }
          groups.get(key).features.push(feature);
        });
        groups.forEach(function (group) {
          appendLegendEntry(type, group.features, group.label);
          shown += 1;
        });
        return;
      }
      appendLegendEntry(type, matchingFeatures);
      shown += 1;
    });
    var absentItems = NOT_PRESENT_ITEMS.filter(function (key) {
      return notPresent[key];
    });
    if (absentItems.length) {
      var notPresentEntry = legendNotPresentTemplate.content.firstElementChild.cloneNode(true);
      notPresentEntry.querySelector(".legend-label").textContent =
        "Not Present (" + absentItems.map(function (key) {
          return NOT_PRESENT_LEGEND_LABELS[key];
        }).join(", ") + ")";
      legendEntries.appendChild(notPresentEntry);
    }
    var hasEntries = shown > 0 || absentItems.length > 0;
    legendPlaceholder.hidden = hasEntries;
    legendEntries.hidden = !hasEntries;
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "\"": "&quot;",
        "'": "&#39;"
      }[character];
    });
  }

  function markerSvg(type, size, color) {
    var definition = FEATURE_DEFINITIONS[type];
    var sizeStyle = ' style="width:' + size + 'px;height:' + size + 'px"';
    if (type === "flowArrow") {
      var arrowColor = color || definition.color;
      return '<svg class="svg-flow-arrow"' + sizeStyle + ' viewBox="0 0 40 40" aria-hidden="true">' +
        '<path d="M20 3 35 20 26 20 26 36 14 36 14 20 5 20Z" fill="' + arrowColor + '" stroke="#142a39" stroke-width="3" stroke-linejoin="round"/>' +
        '</svg>';
    }

    var shape;
    if (definition.shape === "square") {
      shape = '<rect x="4" y="4" width="32" height="32" rx="4"/>';
    } else if (definition.shape === "circle") {
      shape = '<circle cx="20" cy="20" r="16"/>';
    } else if (definition.shape === "octagon") {
      shape = '<polygon points="12,3 28,3 37,12 37,28 28,37 12,37 3,28 3,12"/>';
    } else if (definition.shape === "diamond") {
      shape = '<polygon points="20,2 38,20 20,38 2,20"/>';
    } else {
      shape = '<polygon points="11,3 29,3 38,20 29,37 11,37 2,20"/>';
    }
    return '<svg class="svg-point-marker"' + sizeStyle + ' viewBox="0 0 40 40" aria-hidden="true">' +
      '<g fill="' + definition.color + '" stroke="#142a39" stroke-width="3" stroke-linejoin="round">' + shape + '</g>' +
      '<text x="20" y="24" text-anchor="middle" fill="#fff" stroke="#142a39" stroke-width="0.55" paint-order="stroke" font-family="Arial,sans-serif" font-size="10" font-weight="800">' +
      definition.code + '</text></svg>';
  }

  function featureIcon(feature) {
    if (feature.type === "adjacentStreet") {
      var streetLabel = feature.label || "Adjacent Street";
      var textSize = normalizeTextSize(feature.textSize);
      var measureCanvas = document.createElement("canvas");
      var measureContext = measureCanvas.getContext("2d");
      measureContext.font = "700 " + textSize + "px Segoe UI, Arial, sans-serif";
      var streetWidth = Math.max(90, Math.ceil(measureContext.measureText(streetLabel).width + 24));
      var streetHeight = Math.ceil(textSize * 1.2 + 16);
      return L.divIcon({
        className: "site-marker-icon street-callout-icon",
        html: '<span class="map-rotatable-content street-rotatable-content" style="width:' +
          streetWidth + 'px;height:' + streetHeight + 'px;margin-left:' + (-streetWidth / 2) +
          'px"><span class="street-callout map-text-label">' +
          '<span style="font-size:' + textSize + 'px">' + escapeHtml(streetLabel) +
          "</span></span></span>",
        iconSize: [streetWidth, streetHeight],
        iconAnchor: [streetWidth / 2, streetHeight / 2]
      });
    }
    var badgeSize = 40 * markerScale;
    var hasNote = feature.note.trim().length > 0;
    var badge = '<span class="marker-icon-badge" style="width:' + badgeSize +
      'px;height:' + badgeSize + 'px;margin-left:' + (-badgeSize / 2) + 'px">' +
      markerSvg(feature.type, badgeSize, feature.color) + "</span>";
    var iconContent = feature.type === "flowArrow"
      ? '<span class="map-rotatable-content arrow-rotatable-content" style="width:' +
        badgeSize + 'px;height:' + badgeSize + 'px;margin-left:' + (-badgeSize / 2) +
        'px">' + badge + "</span>"
      : badge;
    if (hasNote) {
      iconContent += '<span class="marker-note-pill map-text-label" style="top:' +
        (42 * markerScale) + 'px">' +
        escapeHtml(feature.note) + "</span>";
    }
    var iconWidth = (hasNote ? 200 : 40) * markerScale;
    var iconHeight = (hasNote ? 64 : 40) * markerScale;
    return L.divIcon({
      className: "site-marker-icon",
      html: '<span class="marker-icon-content' + (hasNote ? " with-note" : "") +
        '" style="width:' + iconWidth + 'px;height:' + iconHeight + 'px">' +
        iconContent + "</span>",
      iconSize: [iconWidth, iconHeight],
      iconAnchor: [iconWidth / 2, 20 * markerScale]
    });
  }

  function getPolygonContainerBounds(feature) {
    var points = featureCoordinates(feature).map(function (latlng) {
      return map.latLngToContainerPoint(latlng);
    });
    if (!points.length) {
      return null;
    }
    return points.reduce(function (bounds, point) {
      bounds.left = Math.min(bounds.left, point.x);
      bounds.right = Math.max(bounds.right, point.x);
      bounds.top = Math.min(bounds.top, point.y);
      bounds.bottom = Math.max(bounds.bottom, point.y);
      return bounds;
    }, {
      left: Infinity,
      right: -Infinity,
      top: Infinity,
      bottom: -Infinity
    });
  }

  var LABEL_COLLISION_ANGLES = [];
  for (var labelAngle = 0; labelAngle < 360; labelAngle += 15) {
    var angleRadians = labelAngle * Math.PI / 180;
    LABEL_COLLISION_ANGLES.push({
      degrees: labelAngle,
      x: Math.cos(angleRadians),
      y: Math.sin(angleRadians)
    });
  }

  function overlapArea(first, second) {
    var width = Math.max(0, Math.min(first.right, second.right) - Math.max(first.left, second.left));
    var height = Math.max(0, Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top));
    return width * height;
  }

  function getPolygonObstacles(mapBounds, excludedFeature) {
    var scale = mapBounds.width / mapElement.clientWidth || 1;
    return features.filter(function (feature) {
      return feature !== excludedFeature &&
        FEATURE_DEFINITIONS[feature.type].geometry === "polygon";
    }).map(function (feature) {
      var bounds = getPolygonContainerBounds(feature);
      if (!bounds) {
        return null;
      }
      return {
        bounds: {
          left: mapBounds.left + bounds.left * scale,
          right: mapBounds.left + bounds.right * scale,
          top: mapBounds.top + bounds.top * scale,
          bottom: mapBounds.top + bounds.bottom * scale
        },
        points: featureCoordinates(feature).map(function (latlng) {
          var point = map.latLngToContainerPoint(latlng);
          return L.point(mapBounds.left + point.x * scale, mapBounds.top + point.y * scale);
        })
      };
    }).filter(function (obstacle) {
      return obstacle !== null;
    });
  }

  function getElementObstacles(selector, excludedElement, placedLabels) {
    return Array.prototype.slice.call(mapElement.querySelectorAll(selector))
      .filter(function (element) {
        if (element === excludedElement || getComputedStyle(element).visibility === "hidden") {
          return false;
        }
        if (placedLabels && element.matches(".marker-note-pill, .zone-tooltip") &&
            !placedLabels.has(element)) {
          return false;
        }
        var bounds = element.getBoundingClientRect();
        return bounds.width > 0 && bounds.height > 0;
      }).map(function (element) {
        return {
          bounds: element.getBoundingClientRect(),
          weight: element.classList.contains("user-positioned-label") ? 2000000 : 1000000
        };
      });
  }

  function scoreLabelPosition(bounds, mapBounds, obstacles) {
    var overflow = Math.max(0, mapBounds.left - bounds.left) +
      Math.max(0, bounds.right - mapBounds.right) +
      Math.max(0, mapBounds.top - bounds.top) +
      Math.max(0, bounds.bottom - mapBounds.bottom);
    var score = overflow ? 1000000 + overflow * 1000 : 0;
    obstacles.forEach(function (obstacle) {
      var overlap = obstacle.points
        ? polygonOverlapsBounds(obstacle.points, bounds)
        : overlapArea(bounds, obstacle.bounds) > 0;
      if (overlap) {
        score += obstacle.weight || 1000000;
      }
    });
    return score;
  }

  function polygonOverlapsBounds(points, bounds) {
    var corners = [
      L.point(bounds.left, bounds.top),
      L.point(bounds.right, bounds.top),
      L.point(bounds.right, bounds.bottom),
      L.point(bounds.left, bounds.bottom)
    ];
    if (points.some(function (point) {
      return point.x >= bounds.left && point.x <= bounds.right &&
        point.y >= bounds.top && point.y <= bounds.bottom;
    }) || corners.some(function (point) {
      return pointInPolygon(point, points);
    })) {
      return true;
    }

    var rectangleEdges = corners.map(function (corner, index) {
      return [corner, corners[(index + 1) % corners.length]];
    });
    return points.some(function (point, index) {
      var nextPoint = points[(index + 1) % points.length];
      return rectangleEdges.some(function (edge) {
        return segmentIntersection(point, nextPoint, edge[0], edge[1]) !== null;
      });
    });
  }

  function getPolygonRadialExtent(center, direction, points, maxDistance) {
    var endpoint = L.point(
      center.x + direction.x * maxDistance,
      center.y + direction.y * maxDistance
    );
    var intersections = [];
    points.forEach(function (start, index) {
      var end = points[(index + 1) % points.length];
      var intersection = segmentIntersection(center, endpoint, start, end);
      if (intersection && intersection.ratio > 0.000001) {
        intersections.push(intersection.ratio * maxDistance);
      }
    });
    if (!intersections.length) {
      return 0;
    }
    return pointInPolygon(center, points)
      ? Math.min.apply(Math, intersections)
      : Math.max.apply(Math, intersections);
  }

  function normalizeRadians(angle) {
    var fullTurn = Math.PI * 2;
    return ((angle % fullTurn) + fullTurn) % fullTurn;
  }

  function getMapViewportScale() {
    var bounds = mapElement.getBoundingClientRect();
    return mapElement.clientWidth ? bounds.width / mapElement.clientWidth : workspaceScale;
  }

  function getLabelAnchorPoint(feature, label) {
    if (FEATURE_DEFINITIONS[feature.type].geometry === "point") {
      var badge = label.closest(".marker-icon-content").querySelector(".marker-icon-badge");
      var badgeBounds = badge.getBoundingClientRect();
      return {
        x: badgeBounds.left + badgeBounds.width / 2,
        y: badgeBounds.top + badgeBounds.height / 2
      };
    }

    var mapBounds = mapElement.getBoundingClientRect();
    var viewportScale = getMapViewportScale();
    var center = map.latLngToContainerPoint(feature.labelLatLng || feature.layer.getCenter());
    return {
      x: mapBounds.left + center.x * viewportScale,
      y: mapBounds.top + center.y * viewportScale
    };
  }

  function getCustomLabelVector(offset) {
    var angle = offset.angleRad + normalizeBearing(map.getBearing()) * Math.PI / 180;
    return {
      x: Math.cos(angle) * offset.distancePx,
      y: Math.sin(angle) * offset.distancePx
    };
  }

  function getCustomLabelOffsetFromVector(x, y) {
    return {
      angleRad: normalizeRadians(
        Math.atan2(y, x) - normalizeBearing(map.getBearing()) * Math.PI / 180
      ),
      distancePx: Math.hypot(x, y)
    };
  }

  function getCurrentLabelOffset(feature, label) {
    var labelBounds = label.getBoundingClientRect();
    var anchor = getLabelAnchorPoint(feature, label);
    var viewportScale = getMapViewportScale();
    return getCustomLabelOffsetFromVector(
      (labelBounds.left + labelBounds.width / 2 - anchor.x) / viewportScale,
      (labelBounds.top + labelBounds.height / 2 - anchor.y) / viewportScale
    );
  }

  function applyLegacyCustomLabelOffset(feature, label) {
    var offset = feature.legacyCustomLabelOffset;
    if (!offset) {
      return;
    }
    if (FEATURE_DEFINITIONS[feature.type].geometry === "point") {
      var host = label.closest(".marker-icon-content");
      label.style.left = (host.clientWidth / 2 - label.offsetWidth / 2 + offset.dx) + "px";
      label.style.top = (42 * markerScale + offset.dy) + "px";
      label.style.right = "auto";
      label.style.bottom = "auto";
      label.style.transform = "none";
      label.style.translate = "none";
    } else {
      label.style.translate = offset.dx + "px " + offset.dy + "px";
    }
    feature.customLabelOffset = getCurrentLabelOffset(feature, label);
    feature.legacyCustomLabelOffset = null;
  }

  function applyCustomLabelOffset(feature, label, adjustment) {
    var offset = feature.customLabelOffset;
    if (!offset && !feature.labelLatLng) {
      label.classList.remove("user-positioned-label");
      return;
    }
    offset = offset || { angleRad: 0, distancePx: 0 };
    adjustment = adjustment || { x: 0, y: 0 };
    label.classList.add("user-positioned-label");
    var vector = getCustomLabelVector(offset);
    var targetX = vector.x + adjustment.x;
    var targetY = vector.y + adjustment.y;
    var viewportScale = getMapViewportScale();
    var anchor = getLabelAnchorPoint(feature, label);

    if (FEATURE_DEFINITIONS[feature.type].geometry === "point") {
      var host = label.closest(".marker-icon-content");
      if (!host) {
        return;
      }
      var hostBounds = host.getBoundingClientRect();
      label.style.left = (
        (anchor.x + targetX * viewportScale - hostBounds.left) / viewportScale -
        label.offsetWidth / 2
      ) + "px";
      label.style.top = (
        (anchor.y + targetY * viewportScale - hostBounds.top) / viewportScale -
        label.offsetHeight / 2
      ) + "px";
      label.style.right = "auto";
      label.style.bottom = "auto";
      label.style.transform = "none";
      label.style.translate = "none";
      return;
    }

    label.style.translate = "none";
    var labelBounds = label.getBoundingClientRect();
    var translationX = (
      anchor.x + targetX * viewportScale - labelBounds.left - labelBounds.width / 2
    ) / viewportScale;
    var translationY = (
      anchor.y + targetY * viewportScale - labelBounds.top - labelBounds.height / 2
    ) / viewportScale;
    label.style.translate = translationX + "px " + translationY + "px";
  }

  function bindDraggableMapLabel(feature, label) {
    if (!label || label.dataset.manualPositionBound === "true") {
      return;
    }
    label.dataset.manualPositionBound = "true";
    label.style.cursor = "grab";
    var dragState = null;
    var suppressNextClick = false;

    label.addEventListener("mousedown", function (event) {
      if (event.button !== 0) {
        return;
      }
      event.stopPropagation();
      dragState = {
        startX: event.clientX,
        startY: event.clientY,
        initialOffset: getCurrentLabelOffset(feature, label),
        viewportScale: getMapViewportScale(),
        moved: false
      };
      document.addEventListener("mousemove", onDragMove);
      document.addEventListener("mouseup", onDragEnd);
    });

    function onDragMove(event) {
      if (!dragState) {
        return;
      }
      var deltaX = event.clientX - dragState.startX;
      var deltaY = event.clientY - dragState.startY;
      if (!dragState.moved && Math.hypot(deltaX, deltaY) <= 4) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      dragState.moved = true;
      label.classList.add("user-label-dragging");
      var initialVector = getCustomLabelVector(dragState.initialOffset);
      feature.customLabelOffset = getCustomLabelOffsetFromVector(
        initialVector.x + deltaX / dragState.viewportScale,
        initialVector.y + deltaY / dragState.viewportScale
      );
      applyCustomLabelOffset(feature, label);
      if (FEATURE_DEFINITIONS[feature.type].geometry === "polygon") {
        updatePolygonLeaderLines();
      }
    }

    function onDragEnd(event) {
      if (!dragState) {
        return;
      }
      document.removeEventListener("mousemove", onDragMove);
      document.removeEventListener("mouseup", onDragEnd);
      if (dragState.moved) {
        event.preventDefault();
        event.stopPropagation();
        suppressNextClick = true;
        window.setTimeout(function () {
          suppressNextClick = false;
        }, 100);
        label.classList.remove("user-label-dragging");
        if (FEATURE_DEFINITIONS[feature.type].geometry === "line") {
          var labelBounds = label.getBoundingClientRect();
          var mapBounds = mapElement.getBoundingClientRect();
          feature.labelLatLng = map.containerPointToLatLng(L.point(
            (labelBounds.left + labelBounds.width / 2 - mapBounds.left) /
              dragState.viewportScale,
            (labelBounds.top + labelBounds.height / 2 - mapBounds.top) /
              dragState.viewportScale
          ));
          feature.customLabelOffset = null;
          label.style.translate = "none";
          var tooltip = feature.layer.getTooltip();
          if (tooltip) {
            tooltip.setLatLng(feature.labelLatLng);
          }
          label.classList.add("user-positioned-label");
        }
        scheduleAutosave();
        scheduleResolveLabelCollisions();
      }
      dragState = null;
    }

    label.addEventListener("click", function (event) {
      L.DomEvent.stop(event);
      if (suppressNextClick) {
        suppressNextClick = false;
        return;
      }
      var latlng = FEATURE_DEFINITIONS[feature.type].geometry === "point"
        ? feature.layer.getLatLng()
        : (feature.labelLatLng || feature.layer.getCenter());
      openFeatureEditor(feature, latlng);
    });
  }

  function createRadialLabelCandidates(
    centerX,
    centerY,
    width,
    height,
    parentExtent,
    maxDistance,
    clearance
  ) {
    var candidates = [];
    var edgeDistances = LABEL_COLLISION_ANGLES.map(function (direction) {
      return typeof parentExtent === "function" ? parentExtent(direction) : parentExtent;
    });
    for (var distance = 0; distance <= maxDistance; distance += 6) {
      LABEL_COLLISION_ANGLES.forEach(function (direction, angleIndex) {
        var support = Math.abs(direction.x) * width / 2 +
          Math.abs(direction.y) * height / 2;
        var edgeDistance = edgeDistances[angleIndex];
        var centerDistance = edgeDistance + support + clearance + distance;
        candidates.push({
          angle: direction.degrees,
          distance: distance,
          left: centerX + direction.x * centerDistance - width / 2,
          top: centerY + direction.y * centerDistance - height / 2
        });
      });
    }
    return candidates;
  }

  function createLabelNudgeCandidates() {
    var candidates = [{ x: 0, y: 0 }];
    for (var distance = 6; distance <= 36; distance += 6) {
      LABEL_COLLISION_ANGLES.forEach(function (direction) {
        candidates.push({
          x: direction.x * distance,
          y: direction.y * distance
        });
      });
    }
    return candidates;
  }

  function collectPositionableLabels() {
    var entries = [];
    features.forEach(function (feature) {
      if (FEATURE_DEFINITIONS[feature.type].geometry === "point" &&
          feature.type !== "adjacentStreet" && feature.note.trim()) {
        var markerElement = feature.layer.getElement();
        var note = markerElement && markerElement.querySelector(".marker-note-pill");
        if (note) {
          entries.push({ feature: feature, label: note });
        }
      } else if (FEATURE_DEFINITIONS[feature.type].geometry === "polygon" ||
          (FEATURE_DEFINITIONS[feature.type].geometry === "line" && feature.label)) {
        var tooltip = feature.layer.getTooltip();
        var label = tooltip && tooltip.getElement();
        if (label) {
          entries.push({ feature: feature, label: label });
        }
      }
    });
    return entries;
  }

  function hasPinnedLabel(feature) {
    return Boolean(feature.customLabelOffset || feature.labelLatLng);
  }

  function migrateLegacyLabelOffsets() {
    collectPositionableLabels().forEach(function (entry) {
      applyLegacyCustomLabelOffset(entry.feature, entry.label);
    });
  }

  function resetAutoLabelPosition(entry) {
    var label = entry.label;
    label.classList.remove("user-positioned-label");
    label.style.translate = "none";
    if (FEATURE_DEFINITIONS[entry.feature.type].geometry === "point") {
      label.style.left = "50%";
      label.style.top = (42 * markerScale) + "px";
      label.style.right = "auto";
      label.style.bottom = "auto";
      label.style.transform = "translateX(-50%)";
    }
  }

  function resolvePinnedLabel(entry, mapBounds, placedLabels) {
    var feature = entry.feature;
    var label = entry.label;
    applyCustomLabelOffset(feature, label);
    var obstacles = getElementObstacles(
      ".marker-icon-badge, .marker-note-pill, .street-callout, .zone-tooltip",
      label,
      placedLabels
    ).concat(getPolygonObstacles(mapBounds, null));
    var bounds = label.getBoundingClientRect();
    if (scoreLabelPosition(bounds, mapBounds, obstacles) === 0) {
      return;
    }

    var bestNudge = { x: 0, y: 0 };
    var bestScore = Infinity;
    var candidates = createLabelNudgeCandidates();
    for (var index = 1; index < candidates.length; index += 1) {
      var candidate = candidates[index];
      applyCustomLabelOffset(feature, label, candidate);
      var score = scoreLabelPosition(label.getBoundingClientRect(), mapBounds, obstacles);
      if (score < bestScore) {
        bestScore = score;
        bestNudge = candidate;
      }
      if (score === 0) {
        bestNudge = candidate;
        break;
      }
    }
    applyCustomLabelOffset(feature, label, bestNudge);
  }

  function resolveLabelCollisions() {
    var mapBounds = mapElement.getBoundingClientRect();
    if (!mapBounds.width || !mapBounds.height) {
      return;
    }

    var entries = collectPositionableLabels().filter(function (entry) {
      return entry.label.getBoundingClientRect().width > 0;
    });
    entries.forEach(function (entry) {
      bindDraggableMapLabel(entry.feature, entry.label);
      applyLegacyCustomLabelOffset(entry.feature, entry.label);
    });

    var pinnedEntries = entries.filter(function (entry) {
      return hasPinnedLabel(entry.feature);
    });
    var autoEntries = entries.filter(function (entry) {
      return !hasPinnedLabel(entry.feature);
    });
    var placedLabels = new Set(pinnedEntries.map(function (entry) {
      return entry.label;
    }));

    pinnedEntries.forEach(function (entry) {
      applyCustomLabelOffset(entry.feature, entry.label);
    });
    pinnedEntries.forEach(function (entry) {
      resolvePinnedLabel(entry, mapBounds, placedLabels);
    });

    autoEntries.forEach(function (entry) {
      var feature = entry.feature;
      var label = entry.label;
      resetAutoLabelPosition(entry);
      var obstacles = getElementObstacles(
        ".marker-icon-badge, .marker-note-pill, .street-callout, .zone-tooltip",
        label,
        placedLabels
      ).concat(getPolygonObstacles(mapBounds, null));

      if (FEATURE_DEFINITIONS[feature.type].geometry === "point") {
        var markerElement = feature.layer.getElement();
        var host = label.closest(".marker-icon-content");
        var badge = host && host.querySelector(".marker-icon-badge");
        if (!markerElement || !host || !badge) {
          return;
        }
        var hostBounds = host.getBoundingClientRect();
        var badgeBounds = badge.getBoundingClientRect();
        var labelBounds = label.getBoundingClientRect();
        var centerX = badgeBounds.left + badgeBounds.width / 2;
        var centerY = badgeBounds.top + badgeBounds.height / 2;
        var candidates = createRadialLabelCandidates(
          centerX,
          centerY,
          labelBounds.width,
          labelBounds.height,
          Math.max(badgeBounds.width, badgeBounds.height) / 2,
          36,
          4
        );
        var best = candidates[0];
        var bestScore = Infinity;
        for (var index = 0; index < candidates.length; index += 1) {
          var candidate = candidates[index];
          label.style.left = ((candidate.left - hostBounds.left) / getMapViewportScale()) + "px";
          label.style.top = ((candidate.top - hostBounds.top) / getMapViewportScale()) + "px";
          label.style.right = "auto";
          label.style.bottom = "auto";
          label.style.transform = "none";
          var score = scoreLabelPosition(label.getBoundingClientRect(), mapBounds, obstacles) +
            candidate.distance;
          if (score < bestScore) {
            bestScore = score;
            best = candidate;
          }
          if (index % LABEL_COLLISION_ANGLES.length === LABEL_COLLISION_ANGLES.length - 1 &&
              bestScore < 1000000) {
            break;
          }
        }
        label.style.left = ((best.left - hostBounds.left) / getMapViewportScale()) + "px";
        label.style.top = ((best.top - hostBounds.top) / getMapViewportScale()) + "px";
        label.style.right = "auto";
        label.style.bottom = "auto";
        label.style.transform = "none";
        label.style.translate = "none";
        label.setAttribute("data-angle", String(best.angle));
      } else {
        label.style.translate = "none";
        var originalBounds = label.getBoundingClientRect();
        if (!originalBounds.width || !originalBounds.height) {
          return;
        }
        var polygonCenter = map.latLngToContainerPoint(feature.layer.getCenter());
        var viewportScale = getMapViewportScale();
        var centerX = mapBounds.left + polygonCenter.x * viewportScale;
        var centerY = mapBounds.top + polygonCenter.y * viewportScale;
        var polygonPoints = featureCoordinates(feature).map(function (latlng) {
          var point = map.latLngToContainerPoint(latlng);
          return L.point(
            mapBounds.left + point.x * viewportScale,
            mapBounds.top + point.y * viewportScale
          );
        });
        var candidates = createRadialLabelCandidates(
          centerX,
          centerY,
          originalBounds.width,
          originalBounds.height,
          function (direction) {
            return getPolygonRadialExtent(
              L.point(centerX, centerY),
              direction,
              polygonPoints,
              Math.hypot(mapBounds.width, mapBounds.height) * 2
            );
          },
          36,
          4
        );
        var bestOffset = { x: 0, y: 0 };
        var bestScore = Infinity;
        for (var candidateIndex = 0; candidateIndex < candidates.length; candidateIndex += 1) {
          var candidate = candidates[candidateIndex];
          var offsetX = candidate.left - originalBounds.left;
          var offsetY = candidate.top - originalBounds.top;
          label.style.translate = (offsetX / viewportScale) + "px " +
            (offsetY / viewportScale) + "px";
          var score = scoreLabelPosition(label.getBoundingClientRect(), mapBounds, obstacles);
          if (score < bestScore) {
            bestScore = score;
            bestOffset = { x: offsetX, y: offsetY };
          }
          if (candidateIndex % LABEL_COLLISION_ANGLES.length ===
              LABEL_COLLISION_ANGLES.length - 1 && bestScore < 1000000) {
            break;
          }
        }
        label.style.translate = (bestOffset.x / viewportScale) + "px " +
          (bestOffset.y / viewportScale) + "px";
      }
      placedLabels.add(label);
    });
    updatePolygonLeaderLines();
  }

  function pointInPolygon(point, vertices) {
    var inside = false;
    for (var index = 0, previous = vertices.length - 1; index < vertices.length; previous = index, index += 1) {
      var currentPoint = vertices[index];
      var previousPoint = vertices[previous];
      var crosses = (currentPoint.y > point.y) !== (previousPoint.y > point.y) &&
        point.x < (previousPoint.x - currentPoint.x) *
          (point.y - currentPoint.y) /
          (previousPoint.y - currentPoint.y) + currentPoint.x;
      if (crosses) {
        inside = !inside;
      }
    }
    return inside;
  }

  function segmentIntersection(start, end, edgeStart, edgeEnd) {
    var lineX = end.x - start.x;
    var lineY = end.y - start.y;
    var edgeX = edgeEnd.x - edgeStart.x;
    var edgeY = edgeEnd.y - edgeStart.y;
    var denominator = lineX * edgeY - lineY * edgeX;
    if (Math.abs(denominator) < 0.000001) {
      return null;
    }
    var startX = edgeStart.x - start.x;
    var startY = edgeStart.y - start.y;
    var lineRatio = (startX * edgeY - startY * edgeX) / denominator;
    var edgeRatio = (startX * lineY - startY * lineX) / denominator;
    if (lineRatio < 0 || lineRatio > 1 || edgeRatio < 0 || edgeRatio > 1) {
      return null;
    }
    return {
      ratio: lineRatio,
      point: L.point(start.x + lineRatio * lineX, start.y + lineRatio * lineY)
    };
  }

  function closestPointOnSegment(point, start, end) {
    var segmentX = end.x - start.x;
    var segmentY = end.y - start.y;
    var lengthSquared = segmentX * segmentX + segmentY * segmentY;
    var ratio = lengthSquared
      ? ((point.x - start.x) * segmentX + (point.y - start.y) * segmentY) / lengthSquared
      : 0;
    ratio = Math.max(0, Math.min(1, ratio));
    return L.point(start.x + ratio * segmentX, start.y + ratio * segmentY);
  }

  function closestPointsOnSegments(firstStart, firstEnd, secondStart, secondEnd) {
    var crossing = segmentIntersection(firstStart, firstEnd, secondStart, secondEnd);
    if (crossing) {
      return { first: crossing.point, second: crossing.point, distance: 0 };
    }
    var candidates = [
      { first: firstStart, second: closestPointOnSegment(firstStart, secondStart, secondEnd) },
      { first: firstEnd, second: closestPointOnSegment(firstEnd, secondStart, secondEnd) },
      { first: closestPointOnSegment(secondStart, firstStart, firstEnd), second: secondStart },
      { first: closestPointOnSegment(secondEnd, firstStart, firstEnd), second: secondEnd }
    ];
    return candidates.reduce(function (closest, candidate) {
      var deltaX = candidate.first.x - candidate.second.x;
      var deltaY = candidate.first.y - candidate.second.y;
      var distance = deltaX * deltaX + deltaY * deltaY;
      if (!closest || distance < closest.distance) {
        return {
          first: candidate.first,
          second: candidate.second,
          distance: distance
        };
      }
      return closest;
    }, null);
  }

  function updatePolygonLeaderLines() {
    var width = mapElement.clientWidth;
    var height = mapElement.clientHeight;
    if (!width || !height) {
      polygonLeaderOverlay.replaceChildren();
      return;
    }
    polygonLeaderOverlay.setAttribute("viewBox", "0 0 " + width + " " + height);
    polygonLeaderOverlay.setAttribute("width", String(width));
    polygonLeaderOverlay.setAttribute("height", String(height));
    polygonLeaderOverlay.replaceChildren();
    var mapBounds = mapElement.getBoundingClientRect();
    var scale = mapBounds.width / width || 1;
    var labelEdges;

    features.forEach(function (feature) {
      if (FEATURE_DEFINITIONS[feature.type].geometry !== "polygon") {
        return;
      }
      var tooltip = feature.layer.getTooltip();
      var label = tooltip && tooltip.getElement();
      if (!label || !label.getBoundingClientRect().width) {
        return;
      }

      var points = featureCoordinates(feature).map(function (latlng) {
        return map.latLngToContainerPoint(latlng);
      });
      if (points.length < 3) {
        return;
      }
      var screenLabelBounds = label.getBoundingClientRect();
      var localLabelBounds = {
        left: (screenLabelBounds.left - mapBounds.left) / scale,
        right: (screenLabelBounds.right - mapBounds.left) / scale,
        top: (screenLabelBounds.top - mapBounds.top) / scale,
        bottom: (screenLabelBounds.bottom - mapBounds.top) / scale
      };
      var labelCenter = L.point(
        (localLabelBounds.left + localLabelBounds.right) / 2,
        (localLabelBounds.top + localLabelBounds.bottom) / 2
      );
      if (pointInPolygon(labelCenter, points)) {
        return;
      }
      labelEdges = [
        [L.point(localLabelBounds.left, localLabelBounds.top), L.point(localLabelBounds.right, localLabelBounds.top)],
        [L.point(localLabelBounds.right, localLabelBounds.top), L.point(localLabelBounds.right, localLabelBounds.bottom)],
        [L.point(localLabelBounds.right, localLabelBounds.bottom), L.point(localLabelBounds.left, localLabelBounds.bottom)],
        [L.point(localLabelBounds.left, localLabelBounds.bottom), L.point(localLabelBounds.left, localLabelBounds.top)]
      ];
      var closest = null;
      points.forEach(function (start, index) {
        var end = points[(index + 1) % points.length];
        labelEdges.forEach(function (edge) {
          var pair = closestPointsOnSegments(start, end, edge[0], edge[1]);
          if (!closest || pair.distance < closest.distance) {
            closest = pair;
          }
        });
      });
      if (!closest) {
        return;
      }
      var color = feature.layer.options.color || FEATURE_DEFINITIONS[feature.type].color;
      var pathData = "M " + closest.first.x + " " + closest.first.y +
        " L " + closest.second.x + " " + closest.second.y;
      var halo = document.createElementNS("http://www.w3.org/2000/svg", "path");
      halo.setAttribute("d", pathData);
      halo.setAttribute("class", "polygon-leader-halo");
      var line = document.createElementNS("http://www.w3.org/2000/svg", "path");
      line.setAttribute("d", pathData);
      line.setAttribute("class", "polygon-leader-line");
      line.setAttribute("stroke", color);
      polygonLeaderOverlay.appendChild(halo);
      polygonLeaderOverlay.appendChild(line);
    });
  }

  function scheduleResolveLabelCollisions() {
    if (collisionResolutionFrame) {
      return;
    }
    collisionResolutionFrame = window.requestAnimationFrame(function () {
      collisionResolutionFrame = 0;
      resolveLabelCollisions();
    });
  }

  map.on("zoom move rotate", function () {
    updatePolygonLeaderLines();
    scheduleResolveLabelCollisions();
  });
  map.on("resize", scheduleResolveLabelCollisions);

  function createTextNode(text) {
    var node = document.createElement("span");
    node.textContent = text;
    return node;
  }

  function bindFeatureLabel(feature) {
    if (feature.type === "adjacentStreet" || FEATURE_DEFINITIONS[feature.type].geometry === "point") {
      return;
    }
    if (feature.label) {
      var tooltip = feature.layer.getTooltip();
      var content = createTextNode(feature.label);
      if (tooltip) {
        tooltip.setContent(content);
      } else {
        feature.layer.bindTooltip(content, {
          permanent: true,
          direction: "center",
          className: "zone-tooltip map-text-label feature-label-" + feature.type,
          interactive: false
        });
      }
      if (FEATURE_DEFINITIONS[feature.type].geometry === "line") {
        feature.layer.getTooltip().setLatLng(
          feature.labelLatLng || feature.layer.getCenter()
        );
      }
    } else if (feature.layer.getTooltip()) {
      feature.layer.unbindTooltip();
    }
  }

  function applyHazmatHatch(layer) {
    layer.options.hazmatHatch = true;
    layer.redraw();
  }

  function customZoneFill(color) {
    if (color === FEATURE_DEFINITIONS.customZone.color) {
      return FEATURE_DEFINITIONS.customZone.fill;
    }
    var hex = /^#([0-9a-f]{6})$/i.exec(color || "");
    if (!hex) {
      return FEATURE_DEFINITIONS.customZone.fill;
    }
    var value = parseInt(hex[1], 16);
    var channels = [
      (value >> 16) & 255,
      (value >> 8) & 255,
      value & 255
    ].map(function (channel) {
      return Math.round(channel + (255 - channel) * 0.55);
    });
    return "#" + channels.map(function (channel) {
      return channel.toString(16).padStart(2, "0");
    }).join("");
  }

  function featureStyle(type, feature) {
    var definition = FEATURE_DEFINITIONS[type];
    if (type === "hazmatArea") {
      return {
        color: definition.color,
        weight: 3,
        dashArray: "7 4",
        fillColor: definition.fill,
        fillOpacity: 0.68
      };
    }
    if (type === "customZone") {
      return {
        color: feature ? feature.color : definition.color,
        weight: feature ? feature.weight : 3,
        dashArray: "2 5",
        fillColor: customZoneFill(feature ? feature.color : definition.color),
        fillOpacity: 0.38
      };
    }
    if (type === "stagingArea" || type === "loadingArea") {
      return {
        color: definition.color,
        weight: 3,
        fillColor: definition.fill,
        fillOpacity: 0.3
      };
    }
    if (type === "customLine") {
      return {
        color: feature ? feature.color : definition.color,
        weight: feature ? feature.weight : 4,
        lineCap: "round"
      };
    }
    return {
      color: definition.color,
      weight: 5,
      dashArray: "10 7",
      lineCap: "round"
    };
  }

  function normalizeRotation(value) {
    var number = Number(value);
    if (!Number.isFinite(number)) {
      return 0;
    }
    return ((number % 360) + 360) % 360;
  }

  function createFeatureLayer(feature, geometry) {
    var definition = FEATURE_DEFINITIONS[feature.type];
    if (definition.geometry === "point") {
      return L.marker(geometry, {
        icon: featureIcon(feature),
        draggable: true,
        autoPanOnFocus: false,
        bubblingMouseEvents: true
      });
    }
    if (definition.geometry === "polygon") {
      return L.polygon(geometry, featureStyle(feature.type, feature));
    }
    return L.polyline(geometry, featureStyle(feature.type, feature));
  }

  function updateFeaturePresentation(feature) {
    if (FEATURE_DEFINITIONS[feature.type].geometry === "point") {
      feature.layer.setIcon(featureIcon(feature));
      applyFeatureOrientation(feature);
    } else {
      bindFeatureLabel(feature);
    }
    scheduleResolveLabelCollisions();
  }

  function applyFeatureOrientation(feature) {
    var element = feature.layer.getElement();
    var rotatable = element && element.querySelector(".map-rotatable-content");
    if (!rotatable) {
      return;
    }
    var rotation = normalizeRotation(feature.rotation + map.getBearing());
    rotatable.style.transform = "rotate(" + rotation + "deg)";
  }

  function updateFeatureOrientations() {
    features.forEach(function (feature) {
      applyFeatureOrientation(feature);
    });
  }

  function resizeFeatureIcons() {
    features.forEach(function (feature) {
      if (FEATURE_DEFINITIONS[feature.type].geometry === "point") {
        feature.layer.setIcon(featureIcon(feature));
        applyFeatureOrientation(feature);
      }
    });
  }

  function addFeature(type, geometry, properties, options) {
    var definition = FEATURE_DEFINITIONS[type];
    if (!definition) {
      return null;
    }
    properties = properties || {};
    options = options || {};
    var feature = {
      id: "feature-" + (++featureSequence),
      type: type,
      label: typeof properties.label === "string"
        ? properties.label.slice(0, 45)
        : (definition.defaultLabel || ""),
      note: typeof properties.note === "string" ? properties.note.slice(0, 45) : "",
      rotation: normalizeRotation(properties.rotation),
      customLabelOffset: properties.customLabelOffset &&
        Number.isFinite(Number(properties.customLabelOffset.angleRad)) &&
        Number.isFinite(Number(properties.customLabelOffset.distancePx)) &&
        Number(properties.customLabelOffset.distancePx) >= 0
        ? {
          angleRad: normalizeRadians(Number(properties.customLabelOffset.angleRad)),
          distancePx: Math.max(0, Math.min(10000, Number(properties.customLabelOffset.distancePx)))
        }
        : null,
      labelLatLng: properties.labelLatLng &&
        Number.isFinite(Number(properties.labelLatLng.lat)) &&
        Number(properties.labelLatLng.lat) >= -90 &&
        Number(properties.labelLatLng.lat) <= 90 &&
        Number.isFinite(Number(properties.labelLatLng.lng)) &&
        Number(properties.labelLatLng.lng) >= -180 &&
        Number(properties.labelLatLng.lng) <= 180
        ? L.latLng(Number(properties.labelLatLng.lat), Number(properties.labelLatLng.lng))
        : null,
      legacyCustomLabelOffset: properties.customLabelOffset &&
        Number.isFinite(Number(properties.customLabelOffset.dx)) &&
        Number.isFinite(Number(properties.customLabelOffset.dy))
        ? {
          dx: Math.max(-10000, Math.min(10000, Number(properties.customLabelOffset.dx))),
          dy: Math.max(-10000, Math.min(10000, Number(properties.customLabelOffset.dy)))
        }
        : null,
      textSize: type === "adjacentStreet"
        ? normalizeTextSize(properties.textSize === undefined
          ? definition.defaultTextSize
          : properties.textSize)
        : undefined,
      color: type === "customZone" || type === "customLine" || type === "flowArrow"
        ? (CUSTOM_COLORS.indexOf(properties.color) !== -1
          ? properties.color
          : definition.color)
        : undefined,
      weight: type === "customZone" || type === "customLine"
        ? (type === "customLine" && [2, 4, 7].indexOf(Number(properties.weight)) !== -1
          ? Number(properties.weight)
          : (type === "customZone" ? 3 : 4))
        : undefined
    };
    feature.layer = createFeatureLayer(feature, geometry);
    feature.layer.addTo(map);
    applyFeatureOrientation(feature);
    if (type === "hazmatArea") {
      applyHazmatHatch(feature.layer);
    }
    if (definition.geometry === "polygon" || definition.geometry === "line") {
      feature.layer.on("tooltipopen", function (event) {
        var tooltipElement = event.tooltip && event.tooltip.getElement();
        bindDraggableMapLabel(feature, tooltipElement);
      });
    }
    bindFeatureLabel(feature);
    feature.layer.on("click", function (event) {
      if (!drawMode && event.originalEvent) {
        L.DomEvent.stopPropagation(event.originalEvent);
      }
      if (!drawMode) {
        openFeatureEditor(feature, event.latlng || feature.layer.getLatLng());
      }
    });
    if (definition.geometry === "point") {
      feature.layer.on("drag dragend", scheduleResolveLabelCollisions);
      feature.layer.on("dragend", scheduleAutosave);
    }
    features.push(feature);
    updateMarkerCounters();
    renderLegend();
    if (options.reminder !== false) {
      showPlacedFeatureHint(feature);
    }
    if (options.ripple) {
      triggerPlacementRipple(feature);
    }
    scheduleResolveLabelCollisions();
    scheduleAutosave();
    if (definition.geometry === "point" &&
        type !== "adjacentStreet" &&
        options.autoOpen !== false &&
        !autoOpenedMarkerTypes.has(type)) {
      autoOpenedMarkerTypes.add(type);
      openFeatureEditor(feature, feature.layer.getLatLng());
    }
    return feature;
  }

  function triggerPlacementRipple(feature) {
    var color = FEATURE_DEFINITIONS[feature.type].color;
    var rippleIcon = L.divIcon({
      className: "marker-ripple-container",
      html: '<span class="marker-ripple" style="--ripple-color:' + color + '"></span>',
      iconSize: [0, 0],
      iconAnchor: [0, 0]
    });
    var ripple = L.marker(feature.layer.getLatLng(), {
      icon: rippleIcon,
      interactive: false,
      keyboard: false,
      autoPanOnFocus: false,
      zIndexOffset: 10000
    }).addTo(map);
    window.setTimeout(function () {
      map.removeLayer(ripple);
    }, 750);
  }

  function deleteFeature(feature) {
    map.closePopup();
    if (editingFeature === feature) {
      clearEditingVertices();
    }
    map.removeLayer(feature.layer);
    features = features.filter(function (item) {
      return item !== feature;
    });
    updateMarkerCounters();
    renderLegend();
    scheduleResolveLabelCollisions();
    scheduleAutosave();
  }

  function featureCoordinates(feature) {
    var latlngs = feature.layer.getLatLngs();
    if (FEATURE_DEFINITIONS[feature.type].geometry === "polygon" &&
        latlngs.length && Array.isArray(latlngs[0])) {
      return latlngs[0];
    }
    return latlngs;
  }

  function clearEditingVertices() {
    editingFeature = null;
    if (editingLabelElement) {
      editingLabelElement.classList.remove("feature-label-editing");
      editingLabelElement = null;
    }
    editingVertexLayers.forEach(function (layer) {
      map.removeLayer(layer);
    });
    editingVertexLayers = [];
  }

  function updateFeatureGeometry(feature, coordinates) {
    feature.layer.setLatLngs(coordinates);
    if (feature.type === "hazmatArea") {
      applyHazmatHatch(feature.layer);
    }
    if (feature.layer.getTooltip()) {
      feature.layer.getTooltip().setLatLng(
        feature.labelLatLng || feature.layer.getCenter()
      );
    }
    updatePolygonLeaderLines();
    scheduleResolveLabelCollisions();
    scheduleAutosave();
  }

  function showEditingVertices(feature) {
    clearEditingVertices();
    editingFeature = feature;
    var tooltip = feature.layer.getTooltip();
    editingLabelElement = tooltip && tooltip.getElement();
    if (editingLabelElement) {
      editingLabelElement.classList.add("feature-label-editing");
    }
    featureCoordinates(feature).forEach(function (latlng, index) {
      var handle = L.marker(latlng, {
        draggable: true,
        autoPanOnFocus: false,
        pane: "vertexHandlesPane",
        icon: L.divIcon({
          className: "vertex-handle-icon",
          html: '<span class="vertex-handle"></span>',
          iconSize: [16, 16],
          iconAnchor: [8, 8]
        }),
        zIndexOffset: 10000
      }).addTo(map);
      handle.on("click", function (event) {
        if (event.originalEvent) {
          L.DomEvent.stopPropagation(event.originalEvent);
        }
      });
      handle.on("drag", function () {
        var coordinates = featureCoordinates(feature).slice();
        coordinates[index] = handle.getLatLng();
        updateFeatureGeometry(feature, coordinates);
      });
      editingVertexLayers.push(handle);
    });
  }

  map.on("popupclose", resetEditorPopupOffset);
  map.on("popupopen", function (event) {
    var popupElement = event.popup.getElement();
    if (popupElement) {
      popupElement.style.left = "";
      popupElement.style.bottom = "";
    }
  });

  var facilitySpellcheckWords = (
    "storage extinguisher flammable corrosive hazardous evacuation staging emergency shutoff " +
    "electrical diesel gasoline propane acetylene oxygen nitrogen chlorine ammonia sulfuric " +
    "hydrochloric battery batteries solvent solvents waste coolant antifreeze pesticide fertilizer " +
    "cabinet cylinder eyewash shower drain stormwater sewer driveway entrance loading unloading warehouse"
  ).split(/\s+/);

  function getEditDistance(first, second) {
    var previous = [];
    for (var index = 0; index <= second.length; index += 1) {
      previous[index] = index;
    }
    for (var firstIndex = 1; firstIndex <= first.length; firstIndex += 1) {
      var current = [firstIndex];
      for (var secondIndex = 1; secondIndex <= second.length; secondIndex += 1) {
        var substitution = previous[secondIndex - 1] +
          (first.charAt(firstIndex - 1) === second.charAt(secondIndex - 1) ? 0 : 1);
        current[secondIndex] = Math.min(
          previous[secondIndex] + 1,
          current[secondIndex - 1] + 1,
          substitution
        );
      }
      previous = current;
    }
    return previous[second.length];
  }

  function findFacilitySpellingSuggestion(value) {
    var wordPattern = /[A-Za-z]+/g;
    var match;
    while ((match = wordPattern.exec(value))) {
      var word = match[0].toLowerCase();
      if (facilitySpellcheckWords.indexOf(word) !== -1) {
        continue;
      }
      var maximumDistance = word.length <= 5 ? 1 : 2;
      var closestWord = "";
      var closestDistance = maximumDistance + 1;
      var closestCount = 0;
      facilitySpellcheckWords.forEach(function (candidate) {
        if (Math.abs(candidate.length - word.length) > maximumDistance) {
          return;
        }
        var distance = getEditDistance(word, candidate);
        if (distance < closestDistance) {
          closestWord = candidate;
          closestDistance = distance;
          closestCount = 1;
        } else if (distance === closestDistance) {
          closestCount += 1;
        }
      });
      if (closestDistance <= maximumDistance && closestCount === 1) {
        return {
          start: match.index,
          end: match.index + match[0].length,
          original: match[0],
          replacement: closestWord
        };
      }
    }
    return null;
  }

  function inputField(container, labelText, value, placeholder, onInput) {
    var label = document.createElement("div");
    label.className = "feature-editor-field";
    var labelTextElement = document.createElement("span");
    labelTextElement.textContent = labelText;
    var input = document.createElement("textarea");
    input.rows = 1;
    input.wrap = "soft";
    input.value = String(value || "").slice(0, 45);
    input.placeholder = placeholder || "";
    input.lang = "en";
    input.spellcheck = true;
    input.maxLength = 45;
    input.setAttribute("aria-label", labelText);
    var suggestionButton = document.createElement("button");
    suggestionButton.type = "button";
    suggestionButton.className = "spellcheck-suggestion";
    suggestionButton.hidden = true;
    var activeSuggestion = null;
    suggestionButton.addEventListener("click", function () {
      if (!activeSuggestion) {
        return;
      }
      var replacement = activeSuggestion.replacement;
      if (/^[A-Z]/.test(activeSuggestion.original)) {
        replacement = replacement.charAt(0).toUpperCase() + replacement.slice(1);
      }
      input.value = (
        input.value.slice(0, activeSuggestion.start) +
        replacement +
        input.value.slice(activeSuggestion.end)
      ).slice(0, 45);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus({ preventScroll: true });
    });
    input.addEventListener("input", function (event) {
      if (event.target.value.length > 45) {
        event.target.value = event.target.value.slice(0, 45);
      }
      onInput(event);
      activeSuggestion = findFacilitySpellingSuggestion(event.target.value);
      input.classList.toggle("has-spellcheck-suggestion", Boolean(activeSuggestion));
      suggestionButton.hidden = !activeSuggestion;
      if (activeSuggestion) {
        suggestionButton.textContent = "Did you mean: " + activeSuggestion.replacement + "?";
      }
    });
    input.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        map.closePopup();
      }
    });
    var inputRow = document.createElement("span");
    inputRow.className = "feature-editor-input-row";
    var doneButton = document.createElement("button");
    doneButton.type = "button";
    doneButton.className = "feature-done-button";
    doneButton.textContent = "Done";
    doneButton.addEventListener("click", function () {
      map.closePopup();
    });
    inputRow.appendChild(input);
    inputRow.appendChild(doneButton);
    label.appendChild(labelTextElement);
    label.appendChild(inputRow);
    label.appendChild(suggestionButton);
    container.appendChild(label);
    return input;
  }

  function resetEditorPopupOffset() {
    if (activePopupElement) {
      activePopupElement.style.left = "";
      activePopupElement.style.bottom = "";
      activePopupElement.classList.remove("feature-popup-dragging");
    }
    if (popupDragMoveHandler) {
      document.removeEventListener("mousemove", popupDragMoveHandler);
      popupDragMoveHandler = null;
    }
    if (popupDragUpHandler) {
      document.removeEventListener("mouseup", popupDragUpHandler);
      popupDragUpHandler = null;
    }
    activePopupElement = null;
  }

  function enablePopupDragging(popupElement) {
    resetEditorPopupOffset();
    activePopupElement = popupElement;
    popupElement.classList.add("feature-popup-draggable");
    popupElement.addEventListener("mousedown", function (event) {
      if (event.button !== 0) {
        return;
      }
      if (event.target.closest &&
          event.target.closest("textarea, input, button, select, a, .leaflet-popup-close-button")) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      popupElement.classList.add("feature-popup-dragging");
      var startX = event.clientX;
      var startY = event.clientY;
      var computedStyle = getComputedStyle(popupElement);
      var startLeft = parseFloat(computedStyle.left) || 0;
      var startBottom = parseFloat(computedStyle.bottom) || 0;
      popupDragMoveHandler = function (moveEvent) {
        moveEvent.preventDefault();
        moveEvent.stopPropagation();
        var dx = (moveEvent.clientX - startX) / workspaceScale;
        var dy = (moveEvent.clientY - startY) / workspaceScale;
        popupElement.style.left = (startLeft + dx) + "px";
        popupElement.style.bottom = (startBottom - dy) + "px";
      };
      popupDragUpHandler = function (upEvent) {
        upEvent.preventDefault();
        upEvent.stopPropagation();
        document.removeEventListener("mousemove", popupDragMoveHandler);
        document.removeEventListener("mouseup", popupDragUpHandler);
        popupDragMoveHandler = null;
        popupDragUpHandler = null;
        popupElement.classList.remove("feature-popup-dragging");
      };
      document.addEventListener("mousemove", popupDragMoveHandler);
      document.addEventListener("mouseup", popupDragUpHandler);
    });
  }

  function positionPopupWithinMap(popupElement, latlng) {
    var popupWidth = popupElement.offsetWidth;
    var mapWidth = mapElement.clientWidth;
    if (!popupWidth || popupWidth >= mapWidth) {
      return;
    }
    var anchorX = map.latLngToContainerPoint(latlng).x;
    var left = Math.max(0, Math.min(mapWidth - popupWidth, anchorX - popupWidth / 2));
    popupElement.style.left = (left - anchorX) + "px";
  }

  function openFeatureEditor(feature, latlng) {
    map.closePopup();
    resetEditorPopupOffset();
    var definition = FEATURE_DEFINITIONS[feature.type];
    var content = document.createElement("div");
    content.className = "feature-editor";
    var heading = document.createElement("h3");
    heading.className = "feature-editor-heading";
    var title = document.createElement("span");
    title.className = "feature-editor-heading-title";
    title.textContent = definition.label;
    var dragCue = document.createElement("span");
    dragCue.className = "feature-editor-drag-cue";
    var dragGrip = document.createElement("span");
    dragGrip.className = "feature-editor-drag-grip";
    dragGrip.setAttribute("aria-hidden", "true");
    dragGrip.textContent = "⋮⋮";
    var dragCueText = document.createElement("span");
    dragCueText.textContent = "Drag anywhere to move";
    dragCue.appendChild(dragGrip);
    dragCue.appendChild(dragCueText);
    heading.appendChild(title);
    heading.appendChild(dragCue);
    content.appendChild(heading);
    var textInput;

    if (definition.geometry === "point" && feature.type !== "adjacentStreet") {
      textInput = inputField(content, "Optional note", feature.note, "Add a note", function (event) {
        feature.note = event.target.value;
        updateFeaturePresentation(feature);
        renderLegend();
      });
    } else {
      var placeholder = feature.type === "hazmatArea"
        ? "Contents or hazard class"
        : (feature.type === "adjacentStreet" ? "Street name" : "");
      textInput = inputField(content, "Text label", feature.label, placeholder, function (event) {
        feature.label = event.target.value;
        updateFeaturePresentation(feature);
        renderLegend();
      });
    }

    var hasManuallyPositionedLabel = Boolean(
      (feature.customLabelOffset || feature.legacyCustomLabelOffset) &&
      ((definition.geometry === "point" &&
        feature.type !== "adjacentStreet" &&
        feature.note.trim()) ||
     ((definition.geometry === "polygon" || definition.geometry === "line") &&
      feature.label))
    ) || Boolean(feature.labelLatLng && definition.geometry === "line");
    if (hasManuallyPositionedLabel) {
      var resetLabelPosition = document.createElement("button");
      resetLabelPosition.type = "button";
      resetLabelPosition.className = "label-position-reset";
      resetLabelPosition.textContent = "Reset label position";
      resetLabelPosition.addEventListener("click", function (event) {
        event.stopPropagation();
        feature.customLabelOffset = null;
        feature.legacyCustomLabelOffset = null;
        feature.labelLatLng = null;
        var featureTooltip = feature.layer.getTooltip();
        if (featureTooltip) {
          featureTooltip.setLatLng(feature.layer.getCenter());
        }
        updateFeaturePresentation(feature);
        updatePolygonLeaderLines();
        scheduleAutosave();
      });
      content.appendChild(resetLabelPosition);
    }

    if (definition.geometry === "point" && feature.type !== "adjacentStreet") {
      var iconSizeField = document.createElement("div");
      iconSizeField.className = "feature-editor-field feature-icon-size-field";
      var iconSizeTitle = document.createElement("span");
      iconSizeTitle.textContent = "Icon Size";
      var iconSizeRow = document.createElement("div");
      iconSizeRow.className = "feature-icon-size-row";
      var iconSizeSlider = document.createElement("input");
      iconSizeSlider.type = "range";
      iconSizeSlider.min = "40";
      iconSizeSlider.max = "140";
      iconSizeSlider.step = "5";
      iconSizeSlider.value = markerSizeInput.value;
      iconSizeSlider.className = "feature-popover-icon-size";
      iconSizeSlider.setAttribute("aria-label", "Icon Size");
      var iconSizeOutput = document.createElement("output");
      iconSizeOutput.textContent = markerSizeValue.value;
      iconSizeSlider.addEventListener("input", function () {
        setMarkerSize(iconSizeSlider.value);
      });
      iconSizeRow.appendChild(iconSizeSlider);
      iconSizeRow.appendChild(iconSizeOutput);
      iconSizeField.appendChild(iconSizeTitle);
      iconSizeField.appendChild(iconSizeRow);
      content.appendChild(iconSizeField);
    }

    if (feature.type === "adjacentStreet") {
      var textSizeField = document.createElement("label");
      textSizeField.className = "feature-editor-field";
      var textSizeTitle = document.createElement("span");
      textSizeTitle.textContent = "Text Size";
      var textSizeRow = document.createElement("div");
      textSizeRow.className = "feature-icon-size-row";
      var textSizeSlider = document.createElement("input");
      textSizeSlider.type = "range";
      textSizeSlider.min = "10";
      textSizeSlider.max = "22";
      textSizeSlider.step = "1";
      textSizeSlider.value = String(normalizeTextSize(feature.textSize));
      textSizeSlider.setAttribute("aria-label", "Text Size");
      var textSizeOutput = document.createElement("output");
      textSizeOutput.textContent = textSizeSlider.value + "px";
      textSizeSlider.addEventListener("input", function () {
        feature.textSize = normalizeTextSize(textSizeSlider.value);
        textSizeOutput.textContent = feature.textSize + "px";
        updateFeaturePresentation(feature);
        renderLegend();
      });
      textSizeRow.appendChild(textSizeSlider);
      textSizeRow.appendChild(textSizeOutput);
      textSizeField.appendChild(textSizeTitle);
      textSizeField.appendChild(textSizeRow);
      content.appendChild(textSizeField);
    }

    if (feature.type === "customZone" || feature.type === "customLine" || feature.type === "flowArrow") {
      var colorField = document.createElement("div");
      colorField.className = "feature-editor-field";
      var colorTitle = document.createElement("span");
      colorTitle.textContent = "Color";
      var colorSwatches = document.createElement("div");
      colorSwatches.className = "feature-color-swatches";
      CUSTOM_COLORS.forEach(function (color) {
        var swatch = document.createElement("button");
        swatch.type = "button";
        swatch.className = "feature-color-swatch";
        swatch.style.backgroundColor = color;
        swatch.setAttribute("aria-label", color);
        swatch.setAttribute("aria-pressed", feature.color === color ? "true" : "false");
        swatch.title = color;
        swatch.addEventListener("click", function (event) {
          event.stopPropagation();
          feature.color = color;
          if (FEATURE_DEFINITIONS[feature.type].geometry === "point") {
            updateFeaturePresentation(feature);
          } else {
            feature.layer.setStyle(featureStyle(feature.type, feature));
          }
          colorSwatches.querySelectorAll(".feature-color-swatch").forEach(function (button) {
            button.setAttribute(
              "aria-pressed",
              button === swatch ? "true" : "false"
            );
          });
          renderLegend();
          scheduleAutosave();
        });
        colorSwatches.appendChild(swatch);
      });
      colorField.appendChild(colorTitle);
      colorField.appendChild(colorSwatches);
      content.appendChild(colorField);
    }

    if (feature.type === "customLine") {
      var thicknessField = document.createElement("div");
      thicknessField.className = "feature-editor-field";
      var thicknessTitle = document.createElement("span");
      thicknessTitle.textContent = "Thickness";
      var thicknessButtons = document.createElement("div");
      thicknessButtons.className = "feature-thickness-buttons";
      [
        { label: "Thin", weight: 2 },
        { label: "Normal", weight: 4 },
        { label: "Bold", weight: 7 }
      ].forEach(function (option) {
        var button = document.createElement("button");
        button.type = "button";
        button.className = "feature-thickness-button";
        button.textContent = option.label;
        button.setAttribute("aria-pressed", feature.weight === option.weight ? "true" : "false");
        button.addEventListener("click", function (event) {
          event.stopPropagation();
          feature.weight = option.weight;
          feature.layer.setStyle({ weight: option.weight });
          thicknessButtons.querySelectorAll(".feature-thickness-button").forEach(function (item) {
            item.setAttribute("aria-pressed", item === button ? "true" : "false");
          });
          scheduleAutosave();
        });
        thicknessButtons.appendChild(button);
      });
      thicknessField.appendChild(thicknessTitle);
      thicknessField.appendChild(thicknessButtons);
      content.appendChild(thicknessField);
    }

    if (feature.type === "flowArrow" || feature.type === "adjacentStreet") {
      var rotationLabel = document.createElement("label");
      rotationLabel.className = "feature-editor-field rotation-editor-field";
      var rotationTitle = document.createElement("span");
      rotationTitle.textContent = "Rotation";
      var rotationInput = document.createElement("input");
      rotationInput.type = "range";
      rotationInput.min = "0";
      rotationInput.max = "360";
      rotationInput.step = "1";
      rotationInput.value = String(Math.round(feature.rotation));
      rotationInput.setAttribute("aria-label", definition.label + " rotation");
      rotationInput.addEventListener("input", function () {
        feature.rotation = normalizeRotation(rotationInput.value);
        applyFeatureOrientation(feature);
      });
      rotationLabel.appendChild(rotationTitle);
      rotationLabel.appendChild(rotationInput);
      content.appendChild(rotationLabel);
    }

    var deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "delete-feature-button";
    deleteButton.textContent = "Delete";
    deleteButton.addEventListener("click", function () {
      deleteFeature(feature);
    });
    content.appendChild(deleteButton);
    if (definition.geometry === "polygon" || definition.geometry === "line") {
      showEditingVertices(feature);
    }
    var popupOptions = {
      maxWidth: 285,
      minWidth: 275,
      autoPan: false
    };
    resetEditorPopupOffset();
    var popupElement;
    if (definition.geometry === "point") {
      feature.layer.unbindPopup();
      feature.layer.bindPopup(content, popupOptions);
      feature.layer.openPopup();
      popupElement = feature.layer.getPopup().getElement();
    } else {
      var popup = L.popup(popupOptions)
        .setLatLng(latlng)
        .setContent(content);
      map.openPopup(popup);
      popupElement = popup.getElement();
    }
    enablePopupDragging(popupElement);
    positionPopupWithinMap(popupElement, latlng);
    if (textInput) {
      textInput.focus({ preventScroll: true });
    }
  }

  function addPointFeature(type, latlng) {
    if (FEATURE_DEFINITIONS[type] && FEATURE_DEFINITIONS[type].geometry === "point") {
      map.closePopup();
      return addFeature(type, latlng, {}, { ripple: true });
    }
    return null;
  }

  document.querySelectorAll("[data-marker-add]").forEach(function (button) {
    button.addEventListener("click", function () {
      addPointFeature(button.getAttribute("data-marker-add"), map.getCenter());
    });
  });

  document.querySelectorAll("[data-marker-remove]").forEach(function (button) {
    button.addEventListener("click", function () {
      var type = button.getAttribute("data-marker-remove");
      var lastFeature = features.slice().reverse().find(function (feature) {
        return feature.type === type;
      });
      if (lastFeature) {
        deleteFeature(lastFeature);
      }
    });
  });

  document.querySelectorAll("[data-clear-type]").forEach(function (button) {
    button.addEventListener("click", function () {
      var type = button.getAttribute("data-clear-type");
      var removedFeatures = features.filter(function (feature) {
        return feature.type === type;
      });
      if (drawMode && drawMode.type === type) {
        cancelDrawing("Drawing canceled.");
      }
      if (!removedFeatures.length) {
        return;
      }
      map.closePopup();
      if (removedFeatures.indexOf(editingFeature) !== -1) {
        clearEditingVertices();
      }
      removedFeatures.forEach(function (feature) {
        map.removeLayer(feature.layer);
      });
      features = features.filter(function (feature) {
        return feature.type !== type;
      });
      updateMarkerCounters();
      renderLegend();
      scheduleResolveLabelCollisions();
      scheduleAutosave();
      actionStatus.textContent = "Cleared " + FEATURE_DEFINITIONS[type].label + " items from the map.";
    });
  });

  document.querySelectorAll(".palette-drag-handle").forEach(function (handle) {
    handle.addEventListener("dragstart", function (event) {
      event.dataTransfer.setData("text/plain", handle.getAttribute("data-marker-type"));
      event.dataTransfer.effectAllowed = "copy";
    });
  });

  mapElement.addEventListener("dragover", function (event) {
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "copy";
    }
  });

  mapElement.addEventListener("drop", function (event) {
    event.preventDefault();
    if (drawMode || !event.dataTransfer) {
      return;
    }
    var type = event.dataTransfer.getData("text/plain");
    if (!FEATURE_DEFINITIONS[type] || FEATURE_DEFINITIONS[type].geometry !== "point") {
      return;
    }
    var bounds = mapElement.getBoundingClientRect();
    var point = L.point(
      (event.clientX - bounds.left) / workspaceScale,
      (event.clientY - bounds.top) / workspaceScale
    );
    addPointFeature(type, map.containerPointToLatLng(point));
  });

  function updateDrawingPreview(cursorLatLng) {
    if (!drawMode || drawMode.points.length === 0) {
      if (previewLayer) {
        map.removeLayer(previewLayer);
        previewLayer = null;
      }
      finishDrawingButton.disabled = true;
      return;
    }
    var previewPoints = drawMode.points.slice();
    if (cursorLatLng) {
      previewPoints.push(cursorLatLng);
      if (FEATURE_DEFINITIONS[drawMode.type].geometry === "polygon") {
        previewPoints.push(drawMode.points[0]);
      }
    }
    if (previewPoints.length >= 2) {
      var style = featureStyle(drawMode.type);
      var previewStyle = {
        color: style.color,
        weight: 2,
        dashArray: "5 6",
        opacity: 0.9,
        interactive: false
      };
      if (previewLayer) {
        previewLayer.setLatLngs(previewPoints);
      } else {
        previewLayer = L.polyline(previewPoints, previewStyle).addTo(map);
      }
    }
    finishDrawingButton.disabled = drawMode.points.length <
      (FEATURE_DEFINITIONS[drawMode.type].geometry === "polygon" ? 3 : 2);
  }

  function clearDrawingArtifacts() {
    drawingFinishHint.hidden = true;
    if (previewLayer) {
      map.removeLayer(previewLayer);
      previewLayer = null;
    }
    drawingVertexLayers.forEach(function (layer) {
      map.removeLayer(layer);
    });
    drawingVertexLayers = [];
  }

  function showDrawingFinishHint(point) {
    drawingFinishHint.style.left = (point.x + 12) + "px";
    drawingFinishHint.style.top = (point.y + 12) + "px";
    drawingFinishHint.hidden = false;
  }

  function setStreetPlacementMode(active) {
    streetPlacementMode = active;
    mapElement.classList.toggle("map-place-street", active);
    streetPlacementBadge.hidden = !active;
    if (drawingStatusTimer !== null) {
      window.clearTimeout(drawingStatusTimer);
      drawingStatusTimer = null;
    }
    drawingStatus.textContent = active
      ? "Click on the map to place the street label. Then click the placed text to edit or rotate it. Press Escape to cancel."
      : "";
  }

  function cancelDrawing(message) {
    clearDrawingArtifacts();
    drawMode = null;
    mapElement.classList.remove("map-drawing");
    drawingActions.hidden = true;
    drawingStatus.textContent = message || "";
    setMapLocked(lockToggle.checked);
  }

  function startDrawing(type) {
    if (drawMode) {
      cancelDrawing("");
    }
    if (streetPlacementMode) {
      setStreetPlacementMode(false);
    }
    if (drawingStatusTimer !== null) {
      window.clearTimeout(drawingStatusTimer);
      drawingStatusTimer = null;
    }
    map.closePopup();
    drawMode = { type: type, points: [] };
    mapElement.classList.add("map-drawing");
    map.doubleClickZoom.disable();
    drawingActions.hidden = false;
    finishDrawingButton.disabled = true;
    drawingStatus.textContent = FEATURE_DEFINITIONS[type].geometry === "polygon"
      ? "Click the map to add at least three boundary points, then finish the area."
      : "Click the map to add at least two road points, then finish the line.";
  }

  function finishDrawing() {
    if (!drawMode) {
      return;
    }
    var minimum = FEATURE_DEFINITIONS[drawMode.type].geometry === "polygon" ? 3 : 2;
    if (drawMode.points.length < minimum) {
      drawingStatus.textContent = "Add at least " + minimum + " map points before finishing.";
      return;
    }
    var type = drawMode.type;
    var points = drawMode.points.slice();
    clearDrawingArtifacts();
    drawMode = null;
    mapElement.classList.remove("map-drawing");
    drawingActions.hidden = true;
    drawingStatus.textContent = "";
    setMapLocked(lockToggle.checked);
    addFeature(type, points);
  }

  map.on("click", function (event) {
    var target = event.originalEvent && event.originalEvent.target;
    var clickedMapFeature = Boolean(
      target &&
      target.closest &&
      target.closest(".leaflet-interactive, .leaflet-marker-icon, .leaflet-popup, .leaflet-control")
    );
    if (streetPlacementMode) {
      if (clickedMapFeature) {
        return;
      }
      setStreetPlacementMode(false);
      var feature = addPointFeature("adjacentStreet", event.latlng);
      if (feature) {
        openFeatureEditor(feature, event.latlng);
      }
      return;
    }
    if (!drawMode) {
      if (!clickedMapFeature) {
        clearEditingVertices();
      }
      return;
    }
    drawMode.points.push(event.latlng);
    var definition = FEATURE_DEFINITIONS[drawMode.type];
    if (!clickedMapFeature) {
      clearEditingVertices();
    }
    var isPolygon = definition.geometry === "polygon";
    var isPolyline = definition.geometry === "line";
    var drawingVertex = L.circleMarker(event.latlng, {
      radius: 5,
      color: "#142a39",
      weight: 2,
      fillColor: definition.color,
      fillOpacity: 1,
      interactive: isPolygon || isPolyline
    }).addTo(map);
    if (isPolygon || isPolyline) {
      drawingVertex.on("mouseover", function (vertexEvent) {
        if (!drawMode || (isPolygon && drawMode.points.length < 3)) {
          return;
        }
        drawingVertex.setStyle({ radius: 8, color: "#ffffff", weight: 3 });
        showDrawingFinishHint(vertexEvent.containerPoint);
      });
      drawingVertex.on("mouseout", function () {
        drawingVertex.setStyle({ radius: 5, color: "#142a39", weight: 2 });
        drawingFinishHint.hidden = true;
      });
      drawingVertex.on("click", function (vertexEvent) {
        if (!drawMode ||
            (isPolygon && drawMode.points.length < 3) ||
            (isPolyline && (drawMode.points.length < 2 ||
              drawingVertexLayers.indexOf(drawingVertex) !== drawingVertexLayers.length - 1))) {
          return;
        }
        if (vertexEvent.originalEvent) {
          L.DomEvent.stop(vertexEvent.originalEvent);
        }
        finishDrawing();
      });
    }
    drawingVertexLayers.push(drawingVertex);
    updateDrawingPreview(event.latlng);
    drawingStatus.textContent = drawMode.points.length + " point" +
      (drawMode.points.length === 1 ? "" : "s") + " added.";
  });

  map.on("mousemove", function (event) {
    if (drawMode) {
      updateDrawingPreview(event.latlng);
    }
    if (!drawingFinishHint.hidden) {
      showDrawingFinishHint(event.containerPoint);
    }
    if (streetPlacementMode) {
      streetPlacementBadge.style.left = event.containerPoint.x + "px";
      streetPlacementBadge.style.top = event.containerPoint.y + "px";
    }
  });

  document.querySelectorAll("[data-draw-type]").forEach(function (button) {
    button.addEventListener("click", function () {
      startDrawing(button.getAttribute("data-draw-type"));
    });
  });

  finishDrawingButton.addEventListener("click", finishDrawing);
  document.getElementById("cancel-drawing").addEventListener("click", function () {
    cancelDrawing("Drawing canceled.");
  });

  document.getElementById("add-street-label").addEventListener("click", function () {
    if (drawMode) {
      cancelDrawing("");
    }
    setStreetPlacementMode(!streetPlacementMode);
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      if (drawMode) {
        cancelDrawing("Drawing canceled.");
      }
      if (streetPlacementMode) {
        setStreetPlacementMode(false);
      }
    }
  });

  function syncMapFeatures() {
    updateMarkerCounters();
    renderLegend();
  }

  function localDateString(date) {
    var year = date.getFullYear();
    var month = String(date.getMonth() + 1).padStart(2, "0");
    var day = String(date.getDate()).padStart(2, "0");
    return year + "-" + month + "-" + day;
  }

  if (!titleInputs.mapDate.value) {
    titleInputs.mapDate.value = localDateString(new Date());
  }

  function sanitizeCersId(value) {
    return String(value).replace(/\D/g, "").slice(0, 9);
  }

  titleInputs.cersId.addEventListener("input", function () {
    titleInputs.cersId.value = sanitizeCersId(titleInputs.cersId.value);
  });

  function sanitizeFileName(value) {
    return String(value)
      .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-")
      .replace(/\s+/g, " ")
      .replace(/[. ]+$/g, "")
      .trim()
      .replace(/-+/g, "-")
      .replace(/^[.-]+|[.-]+$/g, "");
  }

  function formatMapDateForExport(value) {
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    return match ? match[2] + "/" + match[3] + "/" + match[1] : value;
  }

  function featureProjectData(feature) {
    var definition = FEATURE_DEFINITIONS[feature.type];
    var data = {
      type: feature.type,
      label: feature.label,
      note: feature.note,
      rotation: feature.rotation
    };
    if (feature.type === "adjacentStreet") {
      data.textSize = normalizeTextSize(feature.textSize);
    }
    if (feature.type === "customZone" || feature.type === "customLine" || feature.type === "flowArrow") {
      data.color = feature.color;
      if (feature.weight !== undefined) {
        data.weight = feature.weight;
      }
    }
    if (feature.customLabelOffset) {
      data.customLabelOffset = {
        angleRad: feature.customLabelOffset.angleRad,
        distancePx: feature.customLabelOffset.distancePx
      };
    }
    if (feature.labelLatLng) {
      data.labelLatLng = {
        lat: feature.labelLatLng.lat,
        lng: feature.labelLatLng.lng
      };
    }
    if (definition.geometry === "point") {
      var position = feature.layer.getLatLng();
      data.latlng = [position.lat, position.lng];
    } else {
      var latlngs = feature.layer.getLatLngs();
      if (definition.geometry === "polygon" && latlngs.length && Array.isArray(latlngs[0])) {
        latlngs = latlngs[0];
      }
      data.coordinates = latlngs.map(function (latlng) {
        return [latlng.lat, latlng.lng];
      });
    }
    return data;
  }

  function collectProject() {
    migrateLegacyLabelOffsets();
    var center = map.getCenter();
    var serializedFeatures = features.map(featureProjectData);
    var fields = {};
    Object.keys(titleInputs).forEach(function (key) {
      fields[key] = key === "cersId"
        ? sanitizeCersId(titleInputs[key].value)
        : titleInputs[key].value;
    });

    var checklist = {};
    checklistInputs.forEach(function (input) {
      checklist[input.getAttribute("data-item")] = input.checked;
    });

    return {
      format: PROJECT_FORMAT,
      version: PROJECT_VERSION,
      fields: fields,
      map: {
        latitude: center.lat,
        longitude: center.lng,
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        markerSize: Number(markerSizeInput.value),
        locked: lockToggle.checked,
        showSatellite: satelliteToggle.checked,
        showStreetRoadLabels: labelsToggle.checked
      },
      checklist: checklist,
      notPresent: {
        loading: notPresent.loading,
        roads: notPresent.roads,
        drains: notPresent.drains,
        shutoffs: notPresent.shutoffs
      },
      features: serializedFeatures.filter(function (feature) {
        return feature.type !== "customZone" && feature.type !== "customLine";
      }),
      customZones: serializedFeatures.filter(function (feature) {
        return feature.type === "customZone";
      }),
      customLines: serializedFeatures.filter(function (feature) {
        return feature.type === "customLine";
      })
    };
  }

  function writeAutosave() {
    try {
      window.localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(collectProject()));
    } catch (error) {
      actionStatus.textContent = "Could not save browser autosave: " + error.message;
    }
  }

  function scheduleAutosave() {
    if (isApplyingProject) {
      return;
    }
    window.clearTimeout(autoSaveTimer);
    autoSaveTimer = window.setTimeout(writeAutosave, 350);
  }

  document.addEventListener("input", scheduleAutosave);
  document.addEventListener("change", scheduleAutosave);
  map.on("moveend zoomend", scheduleAutosave);

  document.getElementById("save-project").addEventListener("click", function () {
    var project = collectProject();
    var projectJson = JSON.stringify(project);
    var encodedProject = btoa(unescape(encodeURIComponent(projectJson)));
    var applicationUrl;
    if (/^https?:$/.test(window.location.protocol) &&
        window.location.hostname !== "localhost" &&
        window.location.hostname !== "127.0.0.1") {
      applicationUrl = window.location.origin + window.location.pathname;
    } else {
      applicationUrl = "https://kirkfordstonecreek.github.io/cers-sitemap-maker/";
    }
    var projectUrl = applicationUrl + "#map=" + encodedProject;
    var safeProjectJson = projectJson
      .replace(/</g, "\\u003c")
      .replace(/\u2028/g, "\\u2028")
      .replace(/\u2029/g, "\\u2029");
    var safeApplicationUrl = JSON.stringify(applicationUrl).replace(/</g, "\\u003c");
    var launcherHtml = "<!doctype html>\n" +
      '<html lang="en"><head><meta charset="utf-8">' +
      "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">" +
      "<title>CERS HMBP Site Map</title></head><body>" +
      '<script id="cers-hmbp-project" type="application/json">' + safeProjectJson + "</script>" +
      '<p>Your saved site map is opening. If it does not open automatically, ' +
      '<a id="open-saved-map" href="' + projectUrl + '">open the saved map</a>.</p>' +
      "<script>(function(){var state=document.getElementById('cers-hmbp-project').textContent;" +
      "var target=" + safeApplicationUrl +
      "+'#map='+btoa(unescape(encodeURIComponent(state)));" +
      "document.getElementById('open-saved-map').href=target;" +
      "window.location.replace(target);})();</script></body></html>";
    var blob = new Blob([launcherHtml], { type: "text/html;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    var facilityName = sanitizeFileName(titleInputs.facilityName.value)
      .replace(/\s+/g, "_") || "CERS_HMBP";
    link.download = facilityName + "_Site_Map.html";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 0);
    actionStatus.textContent = "Project saved as an HTML launcher file.";
  });

  document.getElementById("load-project").addEventListener("click", function () {
    projectFileInput.click();
  });

  function isValidProject(project) {
    return Boolean(
      project &&
      project.format === PROJECT_FORMAT &&
      project.version === PROJECT_VERSION &&
      project.fields &&
      project.map &&
      (project.map.showSatellite === undefined || typeof project.map.showSatellite === "boolean") &&
      Number.isFinite(Number(project.map.latitude)) &&
      Number(project.map.latitude) >= -90 &&
      Number(project.map.latitude) <= 90 &&
      Number.isFinite(Number(project.map.longitude)) &&
      Number(project.map.longitude) >= -180 &&
      Number(project.map.longitude) <= 180 &&
      Number.isFinite(Number(project.map.zoom)) &&
      Number.isFinite(Number(project.map.bearing)) &&
      (project.map.markerSize === undefined ||
        (Number.isFinite(Number(project.map.markerSize)) &&
          Number(project.map.markerSize) >= 40 &&
          Number(project.map.markerSize) <= 140)) &&
      (project.map.locked === undefined || typeof project.map.locked === "boolean") &&
      project.checklist &&
      (project.notPresent === undefined ||
        (project.notPresent &&
          NOT_PRESENT_ITEMS.every(function (key) {
            return project.notPresent[key] === undefined ||
              typeof project.notPresent[key] === "boolean";
          }))) &&
      (project.features === undefined || Array.isArray(project.features)) &&
      (project.customZones === undefined || Array.isArray(project.customZones)) &&
      (project.customLines === undefined || Array.isArray(project.customLines))
    );
  }

  function isValidCoordinate(coordinate) {
    return Array.isArray(coordinate) &&
      coordinate.length >= 2 &&
      Number.isFinite(Number(coordinate[0])) &&
      Number(coordinate[0]) >= -90 &&
      Number(coordinate[0]) <= 90 &&
      Number.isFinite(Number(coordinate[1])) &&
      Number(coordinate[1]) >= -180 &&
      Number(coordinate[1]) <= 180;
  }

  function isValidFeatureData(feature) {
    if (!feature || typeof feature !== "object" || !FEATURE_DEFINITIONS[feature.type]) {
      return false;
    }
    var definition = FEATURE_DEFINITIONS[feature.type];
    if (feature.label !== undefined && typeof feature.label !== "string") {
      return false;
    }
    if (feature.note !== undefined && typeof feature.note !== "string") {
      return false;
    }
    if (feature.rotation !== undefined && !Number.isFinite(Number(feature.rotation))) {
      return false;
    }
    if (feature.textSize !== undefined &&
        (!Number.isFinite(Number(feature.textSize)) ||
         Number(feature.textSize) < 10 ||
         Number(feature.textSize) > 22)) {
      return false;
    }
    if (feature.type === "customZone" || feature.type === "customLine" || feature.type === "flowArrow") {
      if (feature.color !== undefined &&
          (typeof feature.color !== "string" ||
           (CUSTOM_COLORS.indexOf(feature.color) === -1 &&
            feature.color !== FEATURE_DEFINITIONS[feature.type].color))) {
        return false;
      }
      if (feature.weight !== undefined &&
          (!Number.isFinite(Number(feature.weight)) ||
           (feature.type === "customLine" && [2, 4, 7].indexOf(Number(feature.weight)) === -1) ||
           (feature.type === "customZone" && Number(feature.weight) !== 3))) {
        return false;
      }
    }
    if (feature.customLabelOffset !== undefined) {
      var offset = feature.customLabelOffset;
      if (!offset || typeof offset !== "object" || Array.isArray(offset)) {
        return false;
      }
      var validPolarOffset = offset.angleRad !== null &&
        offset.angleRad !== "" &&
        offset.distancePx !== null &&
        offset.distancePx !== "" &&
        Number.isFinite(Number(offset.angleRad)) &&
        Number.isFinite(Number(offset.distancePx)) &&
        Number(offset.distancePx) >= 0 &&
        Number(offset.distancePx) <= 10000;
      var validLegacyOffset = offset.dx !== null &&
        offset.dx !== "" &&
        offset.dy !== null &&
        offset.dy !== "" &&
        Number.isFinite(Number(offset.dx)) &&
        Number.isFinite(Number(offset.dy)) &&
        Math.abs(Number(offset.dx)) <= 10000 &&
        Math.abs(Number(offset.dy)) <= 10000;
      if (!validPolarOffset && !validLegacyOffset) {
        return false;
      }
    }
    if (feature.labelLatLng !== undefined) {
      var labelPosition = feature.labelLatLng;
      if (definition.geometry !== "line" ||
          !labelPosition ||
          typeof labelPosition !== "object" ||
          Array.isArray(labelPosition) ||
          !Number.isFinite(Number(labelPosition.lat)) ||
          Number(labelPosition.lat) < -90 ||
          Number(labelPosition.lat) > 90 ||
          !Number.isFinite(Number(labelPosition.lng)) ||
          Number(labelPosition.lng) < -180 ||
          Number(labelPosition.lng) > 180) {
        return false;
      }
    }
    if (definition.geometry === "point") {
      return isValidCoordinate(feature.latlng);
    }
    var minimum = definition.geometry === "polygon" ? 3 : 2;
    return Array.isArray(feature.coordinates) &&
      feature.coordinates.length >= minimum &&
      feature.coordinates.every(isValidCoordinate);
  }

  function restoreFeature(featureData) {
    var definition = FEATURE_DEFINITIONS[featureData.type];
    var geometry;
    if (definition.geometry === "point") {
      geometry = L.latLng(Number(featureData.latlng[0]), Number(featureData.latlng[1]));
    } else {
      geometry = featureData.coordinates.map(function (coordinate) {
        return L.latLng(Number(coordinate[0]), Number(coordinate[1]));
      });
    }
    return addFeature(featureData.type, geometry, featureData, {
      reminder: false,
      autoOpen: false
    });
  }

  function validateProjectContents(project) {
    if (!isValidProject(project)) {
      throw new Error("This file is not a supported CERS HMBP Site Map Maker project.");
    }
    var savedFeatures = (project.features || [])
      .concat(project.customZones || [], project.customLines || []);
    if (!savedFeatures.every(isValidFeatureData) ||
        !(project.customZones || []).every(function (feature) {
          return feature.type === "customZone";
        }) ||
        !(project.customLines || []).every(function (feature) {
          return feature.type === "customLine";
        })) {
      throw new Error("The project contains an invalid map element.");
    }
    return savedFeatures;
  }

  function applyProject(project) {
    var savedFeatures = validateProjectContents(project);
    window.clearTimeout(autoSaveTimer);
    isApplyingProject = true;
    try {
      setMapLocked(false);
      Object.keys(titleInputs).forEach(function (key) {
        if (typeof project.fields[key] === "string") {
          titleInputs[key].value = key === "cersId"
            ? sanitizeCersId(project.fields[key])
            : project.fields[key];
        }
      });
      if (facilityValidationAttempted) {
        updateFacilityValidationState();
      }

      var latitude = Number(project.map.latitude);
      var longitude = Number(project.map.longitude);
      var zoom = Math.max(0, Math.min(21, Number(project.map.zoom)));
      map.setView([latitude, longitude], zoom);
      updateBearing(project.map.bearing);
      setMarkerSize(project.map.markerSize === undefined ? 75 : project.map.markerSize);
      satelliteToggle.checked = project.map.showSatellite !== false;
      satelliteToggle.dispatchEvent(new Event("change"));
      labelsToggle.checked = project.map.showStreetRoadLabels === true;
      labelsToggle.dispatchEvent(new Event("change"));

      if (drawMode) {
        cancelDrawing("");
      }
      if (streetPlacementMode) {
        setStreetPlacementMode(false);
      }
      clearEditingVertices();
      features.forEach(function (feature) {
        map.removeLayer(feature.layer);
      });
      features = [];
      savedFeatures.forEach(function (feature) {
        if (feature.type !== "adjacentStreet" &&
            FEATURE_DEFINITIONS[feature.type].geometry === "point") {
          autoOpenedMarkerTypes.add(feature.type);
        }
      });
      NOT_PRESENT_ITEMS.forEach(function (key) {
        notPresent[key] = Boolean(project.notPresent && project.notPresent[key] === true);
      });
      savedFeatures.forEach(restoreFeature);
      syncChecklistFromFeatures();
      syncMapFeatures();
      lockToggle.checked = project.map.locked === true;
      setMapLocked(lockToggle.checked);
    } finally {
      isApplyingProject = false;
    }
    writeAutosave();
  }

  function extractProjectFromFile(contents, fileName) {
    if (/\.html?$/i.test(fileName) || /^\s*</.test(contents)) {
      var parsedDocument = new DOMParser().parseFromString(contents, "text/html");
      var projectScript = parsedDocument.getElementById("cers-hmbp-project");
      if (!projectScript) {
        throw new Error("This HTML file does not contain a saved CERS HMBP site map.");
      }
      return JSON.parse(projectScript.textContent);
    }
    return JSON.parse(contents);
  }

  projectFileInput.addEventListener("change", function () {
    var file = projectFileInput.files && projectFileInput.files[0];
    if (!file) {
      return;
    }

    var reader = new FileReader();
    reader.addEventListener("load", function () {
      try {
        applyProject(extractProjectFromFile(String(reader.result), file.name));
        actionStatus.textContent = "Project loaded successfully.";
      } catch (error) {
        actionStatus.textContent = "Could not load project: " + error.message;
      }
    });
    reader.addEventListener("error", function () {
      actionStatus.textContent = "Could not read the selected project file.";
    });
    reader.readAsText(file);
    projectFileInput.value = "";
  });

  var clearConfirmDialog = document.createElement("dialog");
  clearConfirmDialog.className = "compliance-dialog";
  clearConfirmDialog.setAttribute("aria-labelledby", "clear-confirm-heading");
  clearConfirmDialog.innerHTML =
    '<h2 id="clear-confirm-heading">Clear Map</h2>' +
    "<p>Are you sure you want to delete your map and start fresh?</p>" +
    '<div class="compliance-dialog-actions">' +
      '<button type="button" class="secondary-button" data-clear-choice="no">No</button>' +
      '<button type="button" class="primary-button" data-clear-choice="yes">Yes</button>' +
    "</div>";
  document.body.appendChild(clearConfirmDialog);

  clearConfirmDialog.addEventListener("click", function (event) {
    var button = event.target.closest("[data-clear-choice]");
    if (!button) {
      return;
    }
    var confirmed = button.getAttribute("data-clear-choice") === "yes";
    clearConfirmDialog.close();
    if (confirmed) {
      executeClearMapAndForm();
    }
  });

  function clearMapAndForm() {
    clearConfirmDialog.showModal();
    var noButton = clearConfirmDialog.querySelector('[data-clear-choice="no"]');
    if (noButton) {
      noButton.focus({ preventScroll: true });
    }
  }

  function executeClearMapAndForm() {
    window.clearTimeout(autoSaveTimer);
    isApplyingProject = true;
    try {
      setMapLocked(false);
      if (drawMode) {
        cancelDrawing("");
      }
      if (streetPlacementMode) {
        setStreetPlacementMode(false);
      }
      clearEditingVertices();
      map.closePopup();
      addressSearch.value = "";
      clearAddressResults();
      addressStatus.textContent =
        "Search a California address to center the map and fill Facility Address.";
      features.forEach(function (feature) {
        map.removeLayer(feature.layer);
      });
      features = [];
      map.setView(DEFAULT_CENTER, DEFAULT_ZOOM);
      updateBearing(0);
      setMarkerSize(75);
      titleInputs.facilityName.value = "";
      titleInputs.cersId.value = "";
      titleInputs.facilityAddress.value = "";
      titleInputs.mapDate.value = "";
      titleInputs.preparer.value = "";
      facilityValidationAttempted = false;
      facilityValidationBanner.hidden = true;
      [titleInputs.facilityName, titleInputs.cersId, titleInputs.facilityAddress]
        .forEach(function (input) {
          input.classList.remove("validation-error");
          input.removeAttribute("aria-invalid");
        });
      NOT_PRESENT_ITEMS.forEach(function (key) {
        notPresent[key] = false;
      });
      checklistInputs.forEach(function (input) {
        input.checked = false;
      });
      satelliteToggle.checked = true;
      satelliteToggle.dispatchEvent(new Event("change"));
      labelsToggle.checked = false;
      labelsToggle.dispatchEvent(new Event("change"));
      lockToggle.checked = false;
      setMapLocked(false);
      syncChecklistFromFeatures();
      syncMapFeatures();
      window.localStorage.removeItem(AUTOSAVE_KEY);
      actionStatus.textContent = "Map and browser autosave cleared.";
    } catch (error) {
      actionStatus.textContent = "Could not clear the map: " + error.message;
    } finally {
      isApplyingProject = false;
      window.clearTimeout(autoSaveTimer);
    }
  }

  document.getElementById("clear-map").addEventListener("click", clearMapAndForm);

  function restoreStartupProject() {
    var hash = window.location.hash;
    if (hash.indexOf("#map=") === 0) {
      try {
        var hashProject = JSON.parse(decodeURIComponent(escape(atob(hash.slice(5)))));
        applyProject(hashProject);
        window.history.replaceState(
          null,
          "",
          window.location.pathname + window.location.search
        );
        actionStatus.textContent = "Project opened from the saved map link.";
      } catch (error) {
        actionStatus.textContent = "Could not open saved map link: " + error.message;
      }
      return;
    }
    try {
      var savedProject = window.localStorage.getItem(AUTOSAVE_KEY);
      if (savedProject) {
        applyProject(JSON.parse(savedProject));
        actionStatus.textContent = "Browser autosave restored.";
      }
    } catch (error) {
      actionStatus.textContent = "Could not restore browser autosave: " + error.message;
    }
  }

  function getMissingChecklistItems() {
    var required = [];
    var conditional = [];
    checklistInputs.forEach(function (input) {
      if (input.checked) {
        return;
      }
      var item = {
        key: input.getAttribute("data-item"),
        label: input.closest("label").textContent.trim()
      };
      if (NOT_PRESENT_ITEMS.indexOf(item.key) !== -1) {
        conditional.push(item);
      } else {
        required.push(item);
      }
    });
    return { required: required, conditional: conditional };
  }

  function showComplianceDialog(missing) {
    pendingComplianceMissing = missing;
    complianceMissingItems.replaceChildren();
    missing.required.concat(missing.conditional).forEach(function (item) {
      var listItem = document.createElement("li");
      var instructions = {
        streets: "Use Adjacent Street on the right, then click the map to place the street label. Click the label to edit or rotate it.",
        access: "Add an Access / Exit Point marker using + or drag it from the right panel onto the map.",
        staging: "Choose Evacuation Staging Area on the right, click at least three boundary points, then finish the drawing.",
        hazmat: "Choose Hazardous Material Handling & Storage Area on the right, click at least three boundary points, then finish the drawing.",
        equipment: "Add an Emergency Response Equipment marker using + or drag it from the right panel onto the map.",
        loading: "If present, draw a Loading Area with the right-panel tool. Otherwise, click Not Present beside Loading areas on the left.",
        roads: "If present, draw an Internal Road with the right-panel tool. Otherwise, click Not Present beside Internal roads on the left.",
        drains: "If present, add Storm Drain and/or Sewer Drain markers from the right panel. Otherwise, click Not Present beside Storm and sewer drains on the left.",
        shutoffs: "If present, add an Emergency Shutoff marker from the right panel. Otherwise, click Not Present beside Emergency shutoffs on the left."
      };
      listItem.textContent = item.label + " — " + instructions[item.key];
      complianceMissingItems.appendChild(listItem);
    });
    complianceRequiredWarning.hidden = missing.required.length === 0;
    confirmMissingExportButton.hidden =
      missing.required.length > 0 || missing.conditional.length === 0;
    confirmMissingExportButton.dataset.conditionalKeys = missing.conditional
      .map(function (item) {
        return item.key;
      })
      .join(",");
    complianceDialog.showModal();
  }

  function isFacilityAddressValid(value) {
    var address = String(value || "").trim();
    return /[a-zA-Z]/.test(address) && /[0-9]/.test(address);
  }

  function isFacilityInformationFieldValid(input) {
    if (input === titleInputs.facilityAddress) {
      return isFacilityAddressValid(input.value);
    }
    return Boolean(input.value.trim());
  }

  function getInvalidFacilityFields() {
    return [titleInputs.facilityName, titleInputs.cersId, titleInputs.facilityAddress]
      .filter(function (input) {
        return !isFacilityInformationFieldValid(input);
      });
  }

  function updateFacilityValidationState() {
    var fields = [titleInputs.facilityName, titleInputs.cersId, titleInputs.facilityAddress];
    fields.forEach(function (input) {
      var isValid = isFacilityInformationFieldValid(input);
      input.classList.toggle("validation-error", !isValid);
      input.setAttribute("aria-invalid", isValid ? "false" : "true");
    });
    if (!getInvalidFacilityFields().length) {
      facilityValidationBanner.hidden = true;
    }
  }

  function validateFacilityInformation() {
    facilityValidationAttempted = true;
    updateFacilityValidationState();
    var invalidFields = getInvalidFacilityFields();
    if (invalidFields.length) {
      facilityValidationBanner.textContent =
        "Enter Facility Name, CERS ID, and a street address containing both letters and numbers before exporting the PDF.";
      facilityValidationBanner.hidden = false;
      invalidFields[0].focus({ preventScroll: true });
      return false;
    }
    facilityValidationBanner.hidden = true;
    return true;
  }

  [titleInputs.facilityName, titleInputs.cersId, titleInputs.facilityAddress]
    .forEach(function (input) {
      input.addEventListener("input", function () {
        if (facilityValidationAttempted) {
          updateFacilityValidationState();
        }
      });
    });

  function getSnapshotTileEntries() {
    var layers = satelliteToggle.checked ? [imageryLayer] : [];
    if (satelliteToggle.checked && map.hasLayer(labelLayer)) {
      layers.push(labelLayer);
    }
    return layers.reduce(function (entries, layer, layerIndex) {
      Object.keys(layer._tiles || {}).forEach(function (key) {
        var tile = layer._tiles[key];
        if (tile && tile.el && tile.coords) {
          entries.push({
            image: tile.el,
            coords: tile.coords,
            layerIndex: layerIndex,
            current: tile.current !== false
          });
        }
      });
      return entries;
    }, []).sort(function (first, second) {
      return first.layerIndex - second.layerIndex ||
        first.coords.z - second.coords.z ||
        Number(first.current) - Number(second.current);
    });
  }

  function waitForSnapshotTiles(entries) {
    var pendingImages = entries.map(function (entry) {
      return entry.image;
    }).filter(function (image) {
      return !image.complete;
    });
    if (!pendingImages.length) {
      return Promise.resolve();
    }
    return new Promise(function (resolve, reject) {
      var remaining = pendingImages.length;
      var settled = false;
      var timeout = window.setTimeout(function () {
        if (!settled) {
          settled = true;
          reject(new Error("Map tiles did not finish loading before export."));
        }
      }, 12000);

      function finishOne() {
        remaining -= 1;
        if (remaining === 0 && !settled) {
          settled = true;
          window.clearTimeout(timeout);
          resolve();
        }
      }

      pendingImages.forEach(function (image) {
        var onFinish = function () {
          image.removeEventListener("load", onFinish);
          image.removeEventListener("error", onFinish);
          finishOne();
        };
        image.addEventListener("load", onFinish, { once: true });
        image.addEventListener("error", onFinish, { once: true });
        if (image.complete) {
          onFinish();
        }
      });
    });
  }

  function snapshotPointForElement(element, mapBounds, scale) {
    var bounds = element.getBoundingClientRect();
    return {
      x: (bounds.left + bounds.width / 2 - mapBounds.left) / scale,
      y: (bounds.top + bounds.height / 2 - mapBounds.top) / scale
    };
  }

  function traceRoundedRectangle(context, x, y, width, height, radius) {
    var curve = Math.max(0, Math.min(radius, width / 2, height / 2));
    context.beginPath();
    context.moveTo(x + curve, y);
    context.lineTo(x + width - curve, y);
    context.quadraticCurveTo(x + width, y, x + width, y + curve);
    context.lineTo(x + width, y + height - curve);
    context.quadraticCurveTo(x + width, y + height, x + width - curve, y + height);
    context.lineTo(x + curve, y + height);
    context.quadraticCurveTo(x, y + height, x, y + height - curve);
    context.lineTo(x, y + curve);
    context.quadraticCurveTo(x, y, x + curve, y);
    context.closePath();
  }

  function canvasTextLines(context, text, maxWidth) {
    var paragraphs = String(text).split(/\r?\n/);
    var lines = [];
    paragraphs.forEach(function (paragraph) {
      var words = paragraph.split(/\s+/).filter(Boolean);
      if (!words.length) {
        lines.push("");
        return;
      }
      var line = "";
      words.forEach(function (word) {
        var candidate = line ? line + " " + word : word;
        if (line && context.measureText(candidate).width > maxWidth) {
          lines.push(line);
          line = word;
        } else {
          line = candidate;
        }
        if (context.measureText(line).width > maxWidth) {
          var fragment = "";
          Array.from(line).forEach(function (character) {
            if (fragment && context.measureText(fragment + character).width > maxWidth) {
              lines.push(fragment);
              fragment = character;
            } else {
              fragment += character;
            }
          });
          line = fragment;
        }
      });
      if (line) {
        lines.push(line);
      }
    });
    return lines.length ? lines : [""];
  }

  function drawSnapshotLabel(context, element, mapBounds, scale, rotation, textElement) {
    if (!element || !element.offsetWidth || !element.offsetHeight) {
      return;
    }
    var point = snapshotPointForElement(element, mapBounds, scale);
    var width = element.offsetWidth;
    var height = element.offsetHeight;
    var boxStyle = getComputedStyle(element);
    var textStyle = getComputedStyle(textElement || element);
    var fontSize = parseFloat(textStyle.fontSize) || 10;
    var lineHeight = parseFloat(textStyle.lineHeight) || fontSize * 1.2;
    var borderWidth = parseFloat(boxStyle.borderTopWidth) || 0;
    var paddingLeft = parseFloat(boxStyle.paddingLeft) || 0;
    var paddingRight = parseFloat(boxStyle.paddingRight) || 0;
    var paddingTop = parseFloat(boxStyle.paddingTop) || 0;
    var availableHeight = Math.max(1, height - paddingTop * 2 - borderWidth * 2);
    var rawWeight = Number(textStyle.fontWeight);
    var fontWeight = Number.isFinite(rawWeight)
      ? (rawWeight >= 700 ? "700" : "400")
      : (textStyle.fontWeight === "bold" ? "700" : "400");
    var fontStyle = textStyle.fontStyle && textStyle.fontStyle !== "normal"
      ? textStyle.fontStyle + " "
      : "";
    var text = (textElement || element).innerText || (textElement || element).textContent || "";
    var maxWidth = parseFloat(boxStyle.maxWidth);
    var isNoWrap = boxStyle.whiteSpace === "nowrap" || textStyle.whiteSpace === "nowrap";
    var radius = parseFloat(boxStyle.borderTopLeftRadius) || 4;

    context.save();
    context.translate(point.x, point.y);
    if (rotation) {
      context.rotate(rotation * Math.PI / 180);
    }
    context.font = fontStyle + fontWeight + " " + fontSize + "px Arial, Helvetica, sans-serif";
    if (isNoWrap) {
      var fullWidth = context.measureText(text).width;
      width = Math.max(
        width,
        Math.ceil(fullWidth + paddingLeft + paddingRight + borderWidth * 2 + 4)
      );
    } else {
      width += 4;
      var longestWordWidth = String(text).split(/\s+/).reduce(function (longest, word) {
        return Math.max(longest, context.measureText(word).width);
      }, 0);
      width = Math.max(
        width,
        longestWordWidth + paddingLeft + paddingRight + borderWidth * 2 + 4
      );
    }
    if (!isNoWrap && Number.isFinite(maxWidth) && maxWidth > 0) {
      width = Math.min(width, maxWidth);
    }
    var availableWidth = Math.max(1, width - paddingLeft - paddingRight - borderWidth * 2);
    context.shadowColor = "rgba(0, 0, 0, 0.2)";
    context.shadowBlur = 3;
    context.shadowOffsetY = 1;
    traceRoundedRectangle(context, -width / 2, -height / 2, width, height, radius);
    if (boxStyle.backgroundColor !== "rgba(0, 0, 0, 0)" &&
        boxStyle.backgroundColor !== "transparent") {
      context.fillStyle = boxStyle.backgroundColor;
      context.fill();
    }
    context.shadowColor = "transparent";
    context.shadowBlur = 0;
    context.shadowOffsetY = 0;
    if (borderWidth) {
      context.lineWidth = borderWidth;
      context.strokeStyle = boxStyle.borderTopColor || "#243d4c";
      context.stroke();
    }

    var textAlign = textStyle.textAlign === "left" || textStyle.textAlign === "start"
      ? "left"
      : (textStyle.textAlign === "right" || textStyle.textAlign === "end" ? "right" : "center");
    var textAnchorX = textAlign === "left"
      ? -width / 2 + paddingLeft + borderWidth
      : (textAlign === "right" ? width / 2 - paddingRight - borderWidth : 0);
    context.fillStyle = textStyle.color || "#172b3b";
    context.textAlign = textAlign;
    context.textBaseline = "middle";
    var lines = isNoWrap ? [text] : canvasTextLines(context, text, availableWidth);
    var maxLines = Math.max(1, Math.floor(availableHeight / lineHeight));
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = lines[maxLines - 1].replace(/\s+\S*$/, "") + "…";
    }
    var totalTextHeight = lines.length * lineHeight;
    var firstLineY = -totalTextHeight / 2 + lineHeight / 2;
    lines.forEach(function (line, index) {
      context.fillText(line, textAnchorX, firstLineY + index * lineHeight, availableWidth);
    });
    context.restore();
  }

  function drawSnapshotTiles(context, entries) {
    entries.forEach(function (entry) {
      var image = entry.image;
      var coords = entry.coords;
      if (!image.complete || !image.naturalWidth || !image.naturalHeight) {
        return;
      }
      var n = Math.pow(2, coords.z);
      var lngW = (coords.x / n) * 360 - 180;
      var lngE = ((coords.x + 1) / n) * 360 - 180;
      var latN = Math.atan(Math.sinh(Math.PI * (1 - (2 * coords.y) / n))) * 180 / Math.PI;
      var latS = Math.atan(Math.sinh(Math.PI * (1 - (2 * (coords.y + 1)) / n))) * 180 / Math.PI;
      var nw = map.latLngToContainerPoint([latN, lngW]);
      var ne = map.latLngToContainerPoint([latN, lngE]);
      var sw = map.latLngToContainerPoint([latS, lngW]);
      var ax = (ne.x - nw.x) / 256;
      var ay = (ne.y - nw.y) / 256;
      var bx = (sw.x - nw.x) / 256;
      var by = (sw.y - nw.y) / 256;
      var opacity = parseFloat(getComputedStyle(image).opacity);

      context.save();
      context.globalAlpha = Number.isFinite(opacity) ? opacity : 1;
      context.setTransform(2 * ax, 2 * ay, 2 * bx, 2 * by, 2 * nw.x, 2 * nw.y);
      context.drawImage(image, -0.5, -0.5, 257, 257);
      context.restore();
    });
  }

  function projectedSnapshotPoints(coordinates) {
    return coordinates.map(function (latlng) {
      return map.latLngToContainerPoint(latlng);
    });
  }

  function drawSnapshotFeatureGeometry(context) {
    features.forEach(function (feature) {
      var definition = FEATURE_DEFINITIONS[feature.type];
      if (definition.geometry === "point") {
        return;
      }
      var options = feature.layer.options;
      var coordinates = featureCoordinates(feature);
      if (!coordinates.length) {
        return;
      }
      var points = projectedSnapshotPoints(coordinates);
      if (points.length < (definition.geometry === "polygon" ? 3 : 2)) {
        return;
      }
      context.save();
      context.beginPath();
      context.moveTo(points[0].x, points[0].y);
      points.slice(1).forEach(function (point) {
        context.lineTo(point.x, point.y);
      });
      if (definition.geometry === "polygon") {
        context.closePath();
        context.globalAlpha = options.fillOpacity === undefined ? 1 : options.fillOpacity;
        context.fillStyle = feature.type === "hazmatArea"
          ? getHazmatCanvasPattern(context)
          : (options.fillColor || options.color || definition.fill);
        context.fill("evenodd");
        context.globalAlpha = options.opacity === undefined ? 1 : options.opacity;
      }
      context.lineWidth = options.weight || 1;
      context.strokeStyle = options.color || definition.color;
      context.lineCap = options.lineCap || "round";
      context.lineJoin = options.lineJoin || "round";
      var dashArray = options.dashArray;
      context.setLineDash(dashArray
        ? (Array.isArray(dashArray) ? dashArray : String(dashArray).split(/[ ,]+/).map(Number))
        : []);
      context.stroke();
      context.restore();
    });
  }

  function drawSnapshotLeaderLines(context) {
    var width = mapElement.clientWidth;
    var mapBounds = mapElement.getBoundingClientRect();
    var scale = mapBounds.width / width || workspaceScale || 1;

    features.forEach(function (feature) {
      if (FEATURE_DEFINITIONS[feature.type].geometry !== "polygon") {
        return;
      }
      var tooltip = feature.layer.getTooltip();
      var label = tooltip && tooltip.getElement();
      if (!label || !label.getBoundingClientRect().width) {
        return;
      }
      var points = featureCoordinates(feature).map(function (latlng) {
        return map.latLngToContainerPoint(latlng);
      });
      if (points.length < 3) {
        return;
      }
      var screenLabelBounds = label.getBoundingClientRect();
      var localLabelBounds = {
        left: (screenLabelBounds.left - mapBounds.left) / scale,
        right: (screenLabelBounds.right - mapBounds.left) / scale,
        top: (screenLabelBounds.top - mapBounds.top) / scale,
        bottom: (screenLabelBounds.bottom - mapBounds.top) / scale
      };
      var labelCenter = L.point(
        (localLabelBounds.left + localLabelBounds.right) / 2,
        (localLabelBounds.top + localLabelBounds.bottom) / 2
      );
      if (pointInPolygon(labelCenter, points)) {
        return;
      }
      var labelEdges = [
        [L.point(localLabelBounds.left, localLabelBounds.top), L.point(localLabelBounds.right, localLabelBounds.top)],
        [L.point(localLabelBounds.right, localLabelBounds.top), L.point(localLabelBounds.right, localLabelBounds.bottom)],
        [L.point(localLabelBounds.right, localLabelBounds.bottom), L.point(localLabelBounds.left, localLabelBounds.bottom)],
        [L.point(localLabelBounds.left, localLabelBounds.bottom), L.point(localLabelBounds.left, localLabelBounds.top)]
      ];
      var closest = null;
      points.forEach(function (start, index) {
        var end = points[(index + 1) % points.length];
        labelEdges.forEach(function (edge) {
          var pair = closestPointsOnSegments(start, end, edge[0], edge[1]);
          if (!closest || pair.distance < closest.distance) {
            closest = pair;
          }
        });
      });
      if (!closest) {
        return;
      }
      var color = feature.layer.options.color || FEATURE_DEFINITIONS[feature.type].color;
      context.save();
      context.lineCap = "round";
      context.beginPath();
      context.moveTo(closest.first.x, closest.first.y);
      context.lineTo(closest.second.x, closest.second.y);
      context.strokeStyle = "rgba(255, 255, 255, 0.92)";
      context.lineWidth = 4;
      context.stroke();
      context.beginPath();
      context.moveTo(closest.first.x, closest.first.y);
      context.lineTo(closest.second.x, closest.second.y);
      context.strokeStyle = color;
      context.lineWidth = 1.75;
      context.stroke();
      context.restore();
    });
  }

  function traceSnapshotMarkerShape(context, type) {
    if (type === "access") {
      traceRoundedRectangle(context, 4, 4, 32, 32, 4);
    } else if (type === "equipment") {
      context.beginPath();
      context.arc(20, 20, 16, 0, Math.PI * 2);
    } else if (type === "shutoff") {
      context.beginPath();
      context.moveTo(12, 3);
      context.lineTo(28, 3);
      context.lineTo(37, 12);
      context.lineTo(37, 28);
      context.lineTo(28, 37);
      context.lineTo(12, 37);
      context.lineTo(3, 28);
      context.lineTo(3, 12);
      context.closePath();
    } else if (type === "stormDrain") {
      context.beginPath();
      context.moveTo(20, 2);
      context.lineTo(38, 20);
      context.lineTo(20, 38);
      context.lineTo(2, 20);
      context.closePath();
    } else if (type === "sewerDrain") {
      context.beginPath();
      context.moveTo(11, 3);
      context.lineTo(29, 3);
      context.lineTo(38, 20);
      context.lineTo(29, 37);
      context.lineTo(11, 37);
      context.lineTo(2, 20);
      context.closePath();
    } else {
      context.beginPath();
      context.moveTo(20, 3);
      context.lineTo(35, 20);
      context.lineTo(26, 20);
      context.lineTo(26, 36);
      context.lineTo(14, 36);
      context.lineTo(14, 20);
      context.lineTo(5, 20);
      context.closePath();
    }
  }

  function rotationFromElement(element) {
    var match = (element && element.style.transform || "").match(/rotate\(\s*(-?(?:\d+|\d*\.\d+))deg\s*\)/);
    return match ? Number(match[1]) : 0;
  }

  function drawSnapshotMarker(context, feature, mapBounds, scale) {
    var element = feature.layer.getElement();
    if (!element) {
      return;
    }
    if (feature.type === "adjacentStreet") {
      var streetCallout = element.querySelector(".street-callout");
      var rotatableStreet = element.querySelector(".map-rotatable-content");
      drawSnapshotLabel(
        context,
        streetCallout,
        mapBounds,
        scale,
        rotationFromElement(rotatableStreet),
        streetCallout && streetCallout.querySelector("span")
      );
      return;
    }

    var badge = element.querySelector(".marker-icon-badge");
    if (!badge) {
      return;
    }
    var rotatable = element.querySelector(".map-rotatable-content");
    var center = map.latLngToContainerPoint(feature.layer.getLatLng());
    var size = badge.offsetWidth || 40 * markerScale;
    var definition = FEATURE_DEFINITIONS[feature.type];
    var isArrow = feature.type === "flowArrow";
    context.save();
    context.translate(center.x, center.y);
    if (isArrow) {
      context.rotate(rotationFromElement(rotatable) * Math.PI / 180);
    }
    context.scale(size / 40, size / 40);
    context.translate(-20, -20);
    traceSnapshotMarkerShape(context, feature.type);
    context.fillStyle = feature.color || definition.color;
    context.fill();
    context.lineWidth = 3;
    context.strokeStyle = "#142a39";
    context.lineJoin = "round";
    context.stroke();
    if (definition.code) {
      context.font = "800 10px Arial, Helvetica, sans-serif";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.lineWidth = 0.55;
      context.strokeStyle = "#142a39";
      context.strokeText(definition.code, 20, 22);
      context.fillStyle = "#fff";
      context.fillText(definition.code, 20, 22);
    }
    context.restore();
  }

  function drawSnapshotScale(context, mapBounds, scale) {
    var scaleLines = mapElement.querySelectorAll(".leaflet-control-scale-line");
    scaleLines.forEach(function (line) {
      if (!line.offsetWidth || !line.offsetHeight) {
        return;
      }
      var rect = line.getBoundingClientRect();
      var x = (rect.left - mapBounds.left) / scale;
      var y = (rect.top - mapBounds.top) / scale;
      var width = line.offsetWidth;
      var height = line.offsetHeight;
      var style = getComputedStyle(line);
      context.fillStyle = style.backgroundColor || "rgba(255,255,255,0.84)";
      context.fillRect(x, y, width, height);
      context.strokeStyle = style.borderTopColor || "#152b3a";
      context.lineWidth = parseFloat(style.borderTopWidth) || 2;
      context.strokeRect(x, y, width, height);
      context.font = "9px Arial, Helvetica, sans-serif";
      context.fillStyle = style.color || "#152b3a";
      context.textAlign = "left";
      context.textBaseline = "alphabetic";
      context.fillText(line.innerText, x + 2, y + height - 2, width - 4);
    });
  }

  function drawSnapshotNorthArrow(context, mapBounds, scale) {
    var arrow = document.getElementById("north-arrow");
    if (!arrow) {
      return;
    }
    var center = snapshotPointForElement(arrow, mapBounds, scale);
    var style = getComputedStyle(arrow);
    context.save();
    context.beginPath();
    context.arc(center.x, center.y, arrow.offsetWidth / 2, 0, Math.PI * 2);
    context.fillStyle = style.backgroundColor || "rgba(255,255,255,0.92)";
    context.fill();
    context.lineWidth = parseFloat(style.borderTopWidth) || 1;
    context.strokeStyle = style.borderTopColor || "rgba(20,42,57,0.7)";
    context.stroke();
    context.translate(center.x, center.y);
    context.rotate(rotationFromElement(northArrowNeedle) * Math.PI / 180);
    context.font = "900 9px Arial, Helvetica, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = "#142a39";
    context.fillText("N", 0, -8);
    context.beginPath();
    context.moveTo(0, -2);
    context.lineTo(8, 12);
    context.lineTo(0, 8);
    context.lineTo(-8, 12);
    context.closePath();
    context.fillStyle = "#167c80";
    context.fill();
    context.restore();
  }

  function drawSnapshotAttribution(context, mapBounds, scale) {
    var attribution = mapElement.querySelector(".leaflet-control-attribution");
    if (!attribution || !attribution.innerText.trim()) {
      return;
    }
    var rect = attribution.getBoundingClientRect();
    var width = attribution.offsetWidth;
    var height = attribution.offsetHeight;
    var x = (rect.left - mapBounds.left) / scale;
    var y = (rect.top - mapBounds.top) / scale;
    var style = getComputedStyle(attribution);
    context.font = (style.fontWeight || "normal") + " " +
      (parseFloat(style.fontSize) || 9) + "px Arial, Helvetica, sans-serif";
    context.textAlign = "right";
    context.textBaseline = "bottom";
    context.fillStyle = style.color || "#333";
    context.fillText(attribution.innerText.trim().replace(/\s+/g, " "), x + width, y + height, width);
  }

  async function renderMapSnapshotDataUrl() {
    var width = mapElement.offsetWidth;
    var height = mapElement.offsetHeight;
    if (!width || !height || !mapSnapshotCanvas) {
      throw new Error("The map snapshot canvas is unavailable.");
    }
    var tileEntries = getSnapshotTileEntries();
    await waitForSnapshotTiles(tileEntries.filter(function (entry) {
      return entry.current;
    }));
    updatePolygonLeaderLines();

    mapSnapshotCanvas.width = width * 2;
    mapSnapshotCanvas.height = height * 2;
    var context = mapSnapshotCanvas.getContext("2d");
    if (!context) {
      throw new Error("A 2D canvas context could not be created for the map snapshot.");
    }
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, mapSnapshotCanvas.width, mapSnapshotCanvas.height);
    context.scale(2, 2);
    context.fillStyle = satelliteToggle.checked ? "#dde3e7" : "#ffffff";
    context.fillRect(0, 0, width, height);

    var mapBounds = mapElement.getBoundingClientRect();
    var scale = mapBounds.width / width || workspaceScale || 1;
    drawSnapshotTiles(context, tileEntries);
    drawSnapshotFeatureGeometry(context);

    drawSnapshotLeaderLines(context);
    features.forEach(function (feature) {
      if (FEATURE_DEFINITIONS[feature.type].geometry === "point") {
        drawSnapshotMarker(context, feature, mapBounds, scale);
      }
    });
    mapElement.querySelectorAll(".marker-note-pill, .zone-tooltip").forEach(function (label) {
      drawSnapshotLabel(context, label, mapBounds, scale, 0);
    });
    drawSnapshotScale(context, mapBounds, scale);
    drawSnapshotNorthArrow(context, mapBounds, scale);
    drawSnapshotAttribution(context, mapBounds, scale);
    return mapSnapshotCanvas.toDataURL("image/png");
  }

  async function exportPortraitPdf() {
    if (!validateFacilityInformation()) {
      return;
    }
    var PdfConstructor = window.jspdf && window.jspdf.jsPDF;
    if (typeof window.html2canvas !== "function" || typeof PdfConstructor !== "function") {
      actionStatus.textContent = "PDF export libraries could not be loaded. Check your internet connection and reload.";
      return;
    }

    var exportButton = document.getElementById("export-pdf");
    var sheet = document.getElementById("blueprint-sheet");
    exportButton.disabled = true;
    sheet.classList.add("pdf-exporting");
    actionStatus.textContent = "Preparing Portrait PDF…";

    try {
      await document.fonts.ready;
      var mapSnapshotUrl = await renderMapSnapshotDataUrl();
      workspaceStage.style.transform = "none";
      workspaceStage.style.marginLeft = "auto";
      workspaceStage.style.marginRight = "auto";
      workspaceStage.style.marginBottom = "0";
      workspaceScale = 1;
      updatePolygonLeaderLines();
      await new Promise(function (resolve) {
        window.requestAnimationFrame(function () {
          window.requestAnimationFrame(resolve);
        });
      });
      var canvas = await window.html2canvas(sheet, {
        scale: 2,
        scrollX: 0,
        scrollY: 0,
        useCORS: true,
        allowTaint: false,
        backgroundColor: "#ffffff",
        logging: false,
        onclone: async function (clonedDocument) {
          var clonedSheet = clonedDocument.getElementById("blueprint-sheet");
          if (!clonedSheet) {
            return;
          }
          clonedSheet.style.setProperty("transform", "none", "important");
          var clonedMap = clonedSheet.querySelector("#map");
          if (clonedMap) {
            var mapImage = clonedDocument.createElement("img");
            mapImage.className = "pdf-map-snapshot-image";
            mapImage.src = mapSnapshotUrl;
            mapImage.alt = "Rendered site map snapshot";
            mapImage.style.width = "100%";
            mapImage.style.height = "100%";
            mapImage.style.display = "block";
            clonedMap.replaceChildren(mapImage);
            await mapImage.decode();
          }
          var fontElements = [clonedSheet].concat(
            Array.prototype.slice.call(clonedSheet.querySelectorAll("*"))
          );
          fontElements.forEach(function (element) {
            element.style.setProperty(
              "font-family",
              "Arial, Helvetica, sans-serif",
              "important"
            );
            element.style.setProperty("font-variant-ligatures", "none", "important");
            element.style.setProperty("font-feature-settings", '"kern" 0', "important");
          });
          var clonedLegendEntries = clonedSheet.querySelector(".legend-entries");
          if (clonedLegendEntries) {
            clonedLegendEntries.style.rowGap = "4px";
            clonedLegendEntries.querySelectorAll(".legend-entry").forEach(function (entry) {
              entry.style.minHeight = "15px";
              entry.style.lineHeight = "1.25";
            });
          }
          clonedSheet.querySelectorAll(".title-field").forEach(function (field) {
            field.style.gap = "2px";
            field.style.paddingTop = "3px";
            field.style.paddingBottom = "3px";
            field.querySelectorAll("span").forEach(function (label) {
              label.style.lineHeight = "1.2";
              label.style.marginBottom = "1px";
            });
          });
          var sourceInputs = sheet.querySelectorAll(".title-grid input");
          clonedSheet.querySelectorAll(".title-grid input").forEach(function (input, index) {
            var computed = window.getComputedStyle(sourceInputs[index]);
            var sourceInput = sourceInputs[index];
            var valueBlock = clonedDocument.createElement("div");
            valueBlock.className = "title-export-value";
            valueBlock.textContent = sourceInput.id === "map-date"
              ? formatMapDateForExport(sourceInput.value)
              : sourceInput.value;
            valueBlock.style.setProperty(
              "font-family",
              "Arial, Helvetica, sans-serif",
              "important"
            );
            valueBlock.style.setProperty("font-variant-ligatures", "none", "important");
            valueBlock.style.setProperty("font-feature-settings", '"kern" 0', "important");
            valueBlock.style.fontSize = computed.fontSize;
            valueBlock.style.fontWeight = computed.fontWeight;
            valueBlock.style.color = computed.color;
            valueBlock.style.textAlign = computed.textAlign;
            valueBlock.style.boxSizing = computed.boxSizing;
            valueBlock.style.padding = computed.padding;
            valueBlock.style.width = "100%";
            valueBlock.style.minWidth = "0";
            valueBlock.style.lineHeight = "1.35";
            valueBlock.style.overflow = "visible";
            valueBlock.style.whiteSpace = "pre-wrap";
            input.replaceWith(valueBlock);
          });
        }
      });
      var pdf = new PdfConstructor({
        orientation: "portrait",
        unit: "in",
        format: "letter",
        compress: true
      });
      pdf.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, 8.5, 11, undefined, "FAST");
      var filename = sanitizeFileName(titleInputs.facilityName.value) || "Facility";
      pdf.save(filename + "-Site Map.pdf");
      actionStatus.textContent = "Portrait PDF exported.";
    } catch (error) {
      actionStatus.textContent = "Could not export PDF: " + error.message;
    } finally {
      updateWorkspaceScale();
      sheet.classList.remove("pdf-exporting");
      exportButton.disabled = false;
    }
  }

  document.getElementById("export-pdf").addEventListener("click", function () {
    if (!validateFacilityInformation()) {
      return;
    }
    var missing = getMissingChecklistItems();
    if (!missing.required.length && !missing.conditional.length) {
      exportPortraitPdf();
      return;
    }
    showComplianceDialog(missing);
  });

  document.getElementById("return-to-map").addEventListener("click", function () {
    if (pendingComplianceMissing) {
      var selectors = [];
      pendingComplianceMissing.required.concat(pendingComplianceMissing.conditional)
        .forEach(function (item) {
          selectors = selectors.concat(checklistToolTargets[item.key] || []);
          if (NOT_PRESENT_ITEMS.indexOf(item.key) !== -1) {
            selectors.push('[data-not-present="' + item.key + '"]');
          }
        });
      highlightControls(selectors);
      pendingComplianceMissing = null;
    }
    complianceDialog.close();
    mapElement.focus({ preventScroll: true });
  });

  confirmMissingExportButton.addEventListener("click", function () {
    var conditionalKeys = confirmMissingExportButton.dataset.conditionalKeys
      .split(",")
      .filter(Boolean);
    conditionalKeys.forEach(function (key) {
      if (NOT_PRESENT_ITEMS.indexOf(key) !== -1) {
        notPresent[key] = true;
      }
    });
    syncChecklistFromFeatures();
    renderLegend();
    complianceDialog.close();
    exportPortraitPdf();
  });

  document.getElementById("export-anyway").addEventListener("click", function () {
    pendingComplianceMissing = null;
    complianceDialog.close();
    exportPortraitPdf();
  });

  updateBearing(0);
  syncMapFeatures();
  restoreStartupProject();
}());

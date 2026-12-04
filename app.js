(function () {
  "use strict";

  var DEFAULT_CENTER = [36.7783, -119.4179];
  var DEFAULT_ZOOM = 6;
  var PROJECT_FORMAT = "cers-hmbp-site-map";
  var PROJECT_VERSION = 1;

  var mapElement = document.getElementById("map");
  var addressForm = document.getElementById("address-form");
  var addressSearch = document.getElementById("address-search");
  var addressStatus = document.getElementById("address-status");
  var rotationSlider = document.getElementById("rotation-slider");
  var northArrowNeedle = document.getElementById("north-arrow-needle");
  var markerSizeInput = document.getElementById("marker-size");
  var markerSizeValue = document.getElementById("marker-size-value");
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
  var celebrationTimeout = null;
  var collisionResolutionFrame = 0;
  var editingLabelElement = null;
  var activePopupElement = null;
  var popupDragMoveHandler = null;
  var popupDragUpHandler = null;
  var editingFeature = null;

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
  var movementMethods = {
    panBy: map.panBy,
    panTo: map.panTo,
    setView: map.setView,
    flyTo: map.flyTo
  };
  var leaderLinePane = map.createPane("leaderLinePane");
  leaderLinePane.style.zIndex = "450";
  leaderLinePane.style.pointerEvents = "none";
  var leaderLineRenderer = L.canvas({ pane: "leaderLinePane", padding: 0.5 });
  var polygonLeaderLayers = [];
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

  L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    {
      attribution: "Tiles &copy; Esri",
      crossOrigin: true,
      maxNativeZoom: 19,
      maxZoom: 21
    }
  ).addTo(map);

  var labelLayer = L.tileLayer(
    "https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}",
    {
      attribution: "Reference &copy; Esri",
      crossOrigin: true,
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
    scheduleResolveLabelCollisions();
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
    if (labelsToggle.checked) {
      labelLayer.addTo(map);
    } else {
      map.removeLayer(labelLayer);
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
      label: "Drain Flow Arrow",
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
    "adjacentStreet"
  ];
  var featureSequence = 0;
  var finishDrawingButton = document.getElementById("finish-drawing");
  var drawingActions = document.getElementById("drawing-actions");
  var drawingStatus = document.getElementById("drawing-status");
  var legendPlaceholder = document.getElementById("legend-placeholder");
  var legendEntries = document.getElementById("legend-entries");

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
      }) || (key === "streets" && labelsToggle.checked);
      if (isPresent && Object.prototype.hasOwnProperty.call(notPresent, key)) {
        notPresent[key] = false;
      }
      input.checked = isPresent || Boolean(notPresent[key]);
      input.disabled = true;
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
    });
  });

  function renderLegend() {
    legendEntries.replaceChildren();
    var shown = 0;
    LEGEND_ORDER.forEach(function (type) {
      var definition = FEATURE_DEFINITIONS[type];
      var count = countFeatures(type);
      if (!count) {
        return;
      }

      var entry = document.createElement("div");
      entry.className = "legend-entry";
      var symbol = document.createElement("span");
      symbol.className = "legend-swatch";
      symbol.style.borderColor = definition.color;
      if (definition.geometry === "polygon") {
        symbol.classList.add("legend-area-swatch");
        if (type === "hazmatArea") {
          symbol.classList.add("legend-hazmat-swatch");
        } else {
          symbol.style.backgroundColor = definition.fill;
        }
      } else if (definition.geometry === "line") {
        symbol.classList.add("legend-road-swatch");
      } else if (type === "adjacentStreet") {
        symbol.classList.add("legend-adjacent-street-swatch");
      } else {
        symbol.classList.add("legend-point-swatch");
        symbol.style.backgroundColor = definition.color;
        symbol.textContent = definition.code || (type === "flowArrow" ? "↑" : "");
      }
      var label = document.createElement("span");
      label.className = "legend-label";
      var notes = features
        .filter(function (feature) {
          return feature.type === type;
        })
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
      label.textContent = definition.label +
        (notes.length
          ? " (" + (function () {
            var summary = notes.join(", ");
            return summary.length > 42
              ? summary.slice(0, 42).replace(/\s+$/, "") + "…"
              : summary;
          }()) + ")"
          : "");
      var amount = document.createElement("span");
      amount.className = "legend-amount";
      amount.textContent = count > 1 ? "×" + count : "";
      entry.appendChild(symbol);
      entry.appendChild(label);
      entry.appendChild(amount);
      legendEntries.appendChild(entry);
      shown += 1;
    });
    legendPlaceholder.hidden = shown > 0;
    legendEntries.hidden = shown === 0;
    syncChecklistFromFeatures();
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

  function markerSvg(type, size) {
    var definition = FEATURE_DEFINITIONS[type];
    var sizeStyle = ' style="width:' + size + 'px;height:' + size + 'px"';
    if (type === "flowArrow") {
      return '<svg class="svg-flow-arrow"' + sizeStyle + ' viewBox="0 0 40 40" aria-hidden="true">' +
        '<path d="M20 3 35 20 26 20 26 36 14 36 14 20 5 20Z" fill="#126e69" stroke="#142a39" stroke-width="3" stroke-linejoin="round"/>' +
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
      markerSvg(feature.type, badgeSize) + "</span>";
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

  var LABEL_COLLISION_DIRECTIONS = [
    { name: "bottom", x: 0, y: 1 },
    { name: "bottom-left", x: -Math.SQRT1_2, y: Math.SQRT1_2 },
    { name: "bottom-right", x: Math.SQRT1_2, y: Math.SQRT1_2 },
    { name: "left", x: -1, y: 0 },
    { name: "right", x: 1, y: 0 },
    { name: "top", x: 0, y: -1 },
    { name: "top-left", x: -Math.SQRT1_2, y: -Math.SQRT1_2 },
    { name: "top-right", x: Math.SQRT1_2, y: -Math.SQRT1_2 }
  ];
  var LABEL_COLLISION_RADII = [26, 44, 64, 86];

  function overlapArea(first, second) {
    var width = Math.max(0, Math.min(first.right, second.right) - Math.max(first.left, second.left));
    var height = Math.max(0, Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top));
    return width * height;
  }

  function getPolygonObstacles(mapBounds, excludedFeature) {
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
          left: mapBounds.left + bounds.left,
          right: mapBounds.left + bounds.right,
          top: mapBounds.top + bounds.top,
          bottom: mapBounds.top + bounds.bottom
        },
        weight: 20
      };
    }).filter(function (obstacle) {
      return obstacle !== null;
    });
  }

  function getElementObstacles(selector, excludedElement) {
    return Array.prototype.slice.call(mapElement.querySelectorAll(selector))
      .filter(function (element) {
        if (element === excludedElement || getComputedStyle(element).visibility === "hidden") {
          return false;
        }
        var bounds = element.getBoundingClientRect();
        return bounds.width > 0 && bounds.height > 0;
      }).map(function (element) {
        var isPolygonLabel = element.classList.contains("zone-tooltip");
        return {
          bounds: element.getBoundingClientRect(),
          weight: isPolygonLabel ? 4 : 1
        };
      });
  }

  function scoreLabelPosition(bounds, mapBounds, obstacles) {
    var overflow = Math.max(0, mapBounds.left - bounds.left) +
      Math.max(0, bounds.right - mapBounds.right) +
      Math.max(0, mapBounds.top - bounds.top) +
      Math.max(0, bounds.bottom - mapBounds.bottom);
    var score = overflow ? 100000 + overflow * 100 : 0;
    obstacles.forEach(function (obstacle) {
      score += overlapArea(bounds, obstacle.bounds) * obstacle.weight;
    });
    return score;
  }

  function createRadialLabelCandidates(centerX, centerY, width, height, baseCandidate, badgeRadius) {
    var candidates = [baseCandidate];
    LABEL_COLLISION_DIRECTIONS.forEach(function (direction) {
      LABEL_COLLISION_RADII.forEach(function (distance) {
        var radius = badgeRadius + Math.max(width, height) / 2 + distance;
        candidates.push({
          side: direction.name,
          left: centerX + direction.x * radius - width / 2,
          top: centerY + direction.y * radius - height / 2
        });
      });
    });
    return candidates;
  }

  function resolveLabelCollisions() {
    var mapBounds = mapElement.getBoundingClientRect();
    if (!mapBounds.width || !mapBounds.height) {
      return;
    }

    for (var pass = 0; pass < 2; pass += 1) {
      var notePills = Array.prototype.slice.call(
        mapElement.querySelectorAll(".marker-note-pill")
      );
      notePills.forEach(function (note) {
        var host = note.closest(".marker-icon-content");
        var badge = host && host.querySelector(".marker-icon-badge");
        if (!host || !badge || !note.getBoundingClientRect().width) {
          return;
        }

        var hostBounds = host.getBoundingClientRect();
        var badgeBounds = badge.getBoundingClientRect();
        note.style.left = "50%";
        note.style.top = (42 * markerScale) + "px";
        note.style.right = "auto";
        note.style.bottom = "auto";
        note.style.transform = "translateX(-50%)";
        var noteBounds = note.getBoundingClientRect();
        var noteWidth = noteBounds.width;
        var noteHeight = noteBounds.height;
        var centerX = badgeBounds.left + badgeBounds.width / 2;
        var centerY = badgeBounds.top + badgeBounds.height / 2;
        var candidates = createRadialLabelCandidates(
          centerX,
          centerY,
          noteWidth,
          noteHeight,
          {
            side: "bottom",
            left: noteBounds.left,
            top: noteBounds.top
          },
          Math.max(badgeBounds.width, badgeBounds.height) / 2
        );
        var obstacles = getElementObstacles(
          ".marker-icon-badge, .marker-note-pill, .street-callout, .zone-tooltip",
          note
        ).concat(getPolygonObstacles(mapBounds, null));
        var best = candidates[0];
        var bestScore = Infinity;

        candidates.forEach(function (candidate) {
          note.style.left = (candidate.left - hostBounds.left) + "px";
          note.style.top = (candidate.top - hostBounds.top) + "px";
          note.style.right = "auto";
          note.style.bottom = "auto";
          note.style.transform = "none";
          var bounds = note.getBoundingClientRect();
          var score = scoreLabelPosition(bounds, mapBounds, obstacles);
          if (score < bestScore) {
            bestScore = score;
            best = candidate;
          }
        });

        note.style.left = (best.left - hostBounds.left) + "px";
        note.style.top = (best.top - hostBounds.top) + "px";
        note.style.right = "auto";
        note.style.bottom = "auto";
        note.style.transform = "none";
        note.setAttribute("data-position", best.side);
      });

      features.filter(function (feature) {
        return FEATURE_DEFINITIONS[feature.type].geometry === "polygon";
      }).forEach(function (feature) {
        var tooltip = feature.layer.getTooltip();
        var label = tooltip && tooltip.getElement();
        if (!label || !label.getBoundingClientRect().width) {
          return;
        }
        label.style.translate = "none";
        var originalBounds = label.getBoundingClientRect();
        if (!originalBounds.width || !originalBounds.height) {
          return;
        }
        var polygonCenter = map.latLngToContainerPoint(feature.layer.getCenter());
        var candidates = createRadialLabelCandidates(
          mapBounds.left + polygonCenter.x,
          mapBounds.top + polygonCenter.y,
          originalBounds.width,
          originalBounds.height,
          {
            side: "center",
            left: originalBounds.left,
            top: originalBounds.top
          },
          0
        );
        var obstacles = getElementObstacles(
          ".marker-icon-badge, .marker-note-pill, .street-callout, .zone-tooltip",
          label
        ).concat(getPolygonObstacles(mapBounds, feature));
        var bestOffset = { x: 0, y: 0 };
        var bestScore = Infinity;
        candidates.forEach(function (candidate) {
          var offsetX = candidate.left - originalBounds.left;
          var offsetY = candidate.top - originalBounds.top;
          label.style.translate = offsetX + "px " + offsetY + "px";
          var bounds = label.getBoundingClientRect();
          var score = scoreLabelPosition(bounds, mapBounds, obstacles);
          if (score < bestScore) {
            bestScore = score;
            bestOffset = { x: offsetX, y: offsetY };
          }
        });
        label.style.translate = bestOffset.x + "px " + bestOffset.y + "px";
      });
    }
    renderPolygonLabelLeaders();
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

  function getPolygonExitPoint(center, labelCenter, vertices) {
    var firstIntersection = null;
    vertices.forEach(function (start, index) {
      var end = vertices[(index + 1) % vertices.length];
      var intersection = segmentIntersection(center, labelCenter, start, end);
      if (intersection && intersection.ratio >= -0.000001 &&
          (!firstIntersection || intersection.ratio < firstIntersection.ratio)) {
        firstIntersection = intersection;
      }
    });
    return firstIntersection && firstIntersection.point;
  }

  function getLabelEntryPoint(start, end, bounds) {
    var edges = [
      [L.point(bounds.left, bounds.top), L.point(bounds.right, bounds.top)],
      [L.point(bounds.right, bounds.top), L.point(bounds.right, bounds.bottom)],
      [L.point(bounds.right, bounds.bottom), L.point(bounds.left, bounds.bottom)],
      [L.point(bounds.left, bounds.bottom), L.point(bounds.left, bounds.top)]
    ];
    var firstIntersection = null;
    edges.forEach(function (edge) {
      var intersection = segmentIntersection(start, end, edge[0], edge[1]);
      if (intersection && intersection.ratio > 0.000001 &&
          (!firstIntersection || intersection.ratio < firstIntersection.ratio)) {
        firstIntersection = intersection;
      }
    });
    return firstIntersection && firstIntersection.point;
  }

  function renderPolygonLabelLeaders() {
    polygonLeaderLayers.forEach(function (layer) {
      map.removeLayer(layer);
    });
    polygonLeaderLayers = [];
    var mapBounds = mapElement.getBoundingClientRect();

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
      var labelBounds = label.getBoundingClientRect();
      var localLabelBounds = {
        left: labelBounds.left - mapBounds.left,
        right: labelBounds.right - mapBounds.left,
        top: labelBounds.top - mapBounds.top,
        bottom: labelBounds.bottom - mapBounds.top
      };
      var labelCenter = L.point(
        (localLabelBounds.left + localLabelBounds.right) / 2,
        (localLabelBounds.top + localLabelBounds.bottom) / 2
      );
      if (pointInPolygon(labelCenter, points)) {
        return;
      }
      var polygonCenter = map.latLngToContainerPoint(feature.layer.getCenter());
      var perimeterPoint = getPolygonExitPoint(polygonCenter, labelCenter, points);
      var labelEntryPoint = getLabelEntryPoint(polygonCenter, labelCenter, localLabelBounds);
      if (!perimeterPoint || !labelEntryPoint) {
        return;
      }
      var endpoints = [
        map.containerPointToLatLng(perimeterPoint),
        map.containerPointToLatLng(labelEntryPoint)
      ];
      var color = feature.layer.options.color || FEATURE_DEFINITIONS[feature.type].color;
      var halo = L.polyline(endpoints, {
        pane: "leaderLinePane",
        renderer: leaderLineRenderer,
        color: "#ffffff",
        weight: 4,
        opacity: 1,
        lineCap: "round",
        interactive: false
      }).addTo(map);
      var line = L.polyline(endpoints, {
        pane: "leaderLinePane",
        renderer: leaderLineRenderer,
        color: color,
        weight: 1.5,
        opacity: 1,
        lineCap: "round",
        interactive: false
      }).addTo(map);
      polygonLeaderLayers.push(halo, line);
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

  map.on("zoom move rotate", scheduleResolveLabelCollisions);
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
    } else if (feature.layer.getTooltip()) {
      feature.layer.unbindTooltip();
    }
  }

  function applyHazmatHatch(layer) {
    layer.options.hazmatHatch = true;
    layer.redraw();
  }

  function featureStyle(type) {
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
    if (type === "stagingArea" || type === "loadingArea") {
      return {
        color: definition.color,
        weight: 3,
        fillColor: definition.fill,
        fillOpacity: 0.3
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
      return L.polygon(geometry, featureStyle(feature.type));
    }
    return L.polyline(geometry, featureStyle(feature.type));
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

  function addFeature(type, geometry, properties) {
    var definition = FEATURE_DEFINITIONS[type];
    if (!definition) {
      return null;
    }
    properties = properties || {};
    var feature = {
      id: "feature-" + (++featureSequence),
      type: type,
      label: typeof properties.label === "string"
        ? properties.label.slice(0, 45)
        : (definition.defaultLabel || ""),
      note: typeof properties.note === "string" ? properties.note.slice(0, 45) : "",
      rotation: normalizeRotation(properties.rotation),
      textSize: type === "adjacentStreet"
        ? normalizeTextSize(properties.textSize === undefined
          ? definition.defaultTextSize
          : properties.textSize)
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
        if (!tooltipElement || tooltipElement.dataset.featureEditorBound === "true") {
          return;
        }
        tooltipElement.dataset.featureEditorBound = "true";
        tooltipElement.addEventListener("click", function (clickEvent) {
          L.DomEvent.stop(clickEvent);
          openFeatureEditor(feature, feature.layer.getCenter());
        });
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
    }
    features.push(feature);
    updateMarkerCounters();
    renderLegend();
    scheduleResolveLabelCollisions();
    return feature;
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
      feature.layer.getTooltip().setLatLng(feature.layer.getCenter());
    }
    scheduleResolveLabelCollisions();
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
    input.wrap = "off";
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
        var dx = moveEvent.clientX - startX;
        var dy = moveEvent.clientY - startY;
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
    var popup = L.popup({
      maxWidth: 240,
      minWidth: 190,
      autoPan: false
    })
      .setLatLng(latlng)
      .setContent(content);
    resetEditorPopupOffset();
    map.openPopup(popup);
    enablePopupDragging(popup.getElement());
    if (textInput) {
      textInput.focus({ preventScroll: true });
    }
  }

  function addPointFeature(type, latlng) {
    if (FEATURE_DEFINITIONS[type] && FEATURE_DEFINITIONS[type].geometry === "point") {
      map.closePopup();
      return addFeature(type, latlng);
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
    var point = L.point(event.clientX - bounds.left, event.clientY - bounds.top);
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
    drawingStatus.textContent = active
      ? "Click on a road to place an Adjacent Street label. Press Escape to cancel."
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
    var drawingVertex = L.circleMarker(event.latlng, {
      radius: 5,
      color: "#142a39",
      weight: 2,
      fillColor: definition.color,
      fillOpacity: 1,
      interactive: isPolygon
    }).addTo(map);
    if (isPolygon) {
      drawingVertex.on("mouseover", function (vertexEvent) {
        if (!drawMode || drawMode.points.length < 3) {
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
        if (!drawMode || drawMode.points.length < 3) {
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
    var center = map.getCenter();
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
        showStreetRoadLabels: labelsToggle.checked
      },
      checklist: checklist,
      notPresent: {
        loading: notPresent.loading,
        roads: notPresent.roads,
        drains: notPresent.drains,
        shutoffs: notPresent.shutoffs
      },
      features: features.map(featureProjectData)
    };
  }

  document.getElementById("save-project").addEventListener("click", function () {
    var project = collectProject();
    var blob = new Blob([JSON.stringify(project, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    var facilityName = sanitizeFileName(titleInputs.facilityName.value) || "Facility";
    link.download = facilityName + "-Site Map.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 0);
    actionStatus.textContent = "Project saved as a JSON file.";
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
      Number.isFinite(Number(project.map.latitude)) &&
      Number(project.map.latitude) >= -90 &&
      Number(project.map.latitude) <= 90 &&
      Number.isFinite(Number(project.map.longitude)) &&
      Number(project.map.longitude) >= -180 &&
      Number(project.map.longitude) <= 180 &&
      Number.isFinite(Number(project.map.zoom)) &&
      Number.isFinite(Number(project.map.bearing)) &&
      project.checklist &&
      (project.notPresent === undefined ||
        (project.notPresent &&
          NOT_PRESENT_ITEMS.every(function (key) {
            return project.notPresent[key] === undefined ||
              typeof project.notPresent[key] === "boolean";
          }))) &&
      (project.features === undefined || Array.isArray(project.features))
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
    return addFeature(featureData.type, geometry, featureData);
  }

  projectFileInput.addEventListener("change", function () {
    var file = projectFileInput.files && projectFileInput.files[0];
    if (!file) {
      return;
    }

    var reader = new FileReader();
    reader.addEventListener("load", function () {
      try {
        var project = JSON.parse(String(reader.result));
        if (!isValidProject(project)) {
          throw new Error("This file is not a supported CERS HMBP Site Map Maker project.");
        }
        var savedFeatures = project.features || [];
        if (!savedFeatures.every(isValidFeatureData)) {
          throw new Error("The project contains an invalid map element.");
        }

        Object.keys(titleInputs).forEach(function (key) {
          if (typeof project.fields[key] === "string") {
            titleInputs[key].value = key === "cersId"
              ? sanitizeCersId(project.fields[key])
              : project.fields[key];
          }
        });

        var latitude = Number(project.map.latitude);
        var longitude = Number(project.map.longitude);
        var zoom = Math.max(0, Math.min(21, Number(project.map.zoom)));
        map.setView([latitude, longitude], zoom);
        updateBearing(project.map.bearing);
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
        NOT_PRESENT_ITEMS.forEach(function (key) {
          notPresent[key] = Boolean(project.notPresent && project.notPresent[key] === true);
        });
        savedFeatures.forEach(restoreFeature);
        syncMapFeatures();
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
    complianceMissingItems.replaceChildren();
    missing.required.concat(missing.conditional).forEach(function (item) {
      var listItem = document.createElement("li");
      listItem.textContent = item.label;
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

  async function exportPortraitPdf() {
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
      await new Promise(function (resolve) {
        window.requestAnimationFrame(function () {
          window.requestAnimationFrame(resolve);
        });
      });
      var canvas = await window.html2canvas(sheet, {
        scale: 3,
        useCORS: true,
        allowTaint: false,
        backgroundColor: "#ffffff",
        logging: false,
        onclone: function (clonedDocument) {
          var clonedSheet = clonedDocument.getElementById("blueprint-sheet");
          if (!clonedSheet) {
            return;
          }
          var clonedWindow = clonedDocument.defaultView || window;
          var sourceInputs = sheet.querySelectorAll("input");
          clonedSheet.querySelectorAll("input").forEach(function (input, index) {
            var computed = clonedWindow.getComputedStyle(input);
            var sourceInput = sourceInputs[index];
            var valueBlock = clonedDocument.createElement("div");
            valueBlock.className = "title-export-value";
            valueBlock.textContent = sourceInput.id === "map-date"
              ? formatMapDateForExport(sourceInput.value)
              : sourceInput.value;
            valueBlock.style.fontFamily = computed.fontFamily;
            valueBlock.style.fontSize = computed.fontSize;
            valueBlock.style.fontWeight = computed.fontWeight;
            valueBlock.style.color = computed.color;
            valueBlock.style.textAlign = computed.textAlign;
            valueBlock.style.letterSpacing = computed.letterSpacing;
            valueBlock.style.boxSizing = computed.boxSizing;
            valueBlock.style.padding = computed.padding;
            valueBlock.style.width = "100%";
            valueBlock.style.minWidth = "0";
            valueBlock.style.lineHeight = "1.35";
            valueBlock.style.overflow = "visible";
            valueBlock.style.whiteSpace = "nowrap";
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
      sheet.classList.remove("pdf-exporting");
      exportButton.disabled = false;
    }
  }

  document.getElementById("export-pdf").addEventListener("click", function () {
    var missing = getMissingChecklistItems();
    if (!missing.required.length && !missing.conditional.length) {
      exportPortraitPdf();
      return;
    }
    showComplianceDialog(missing);
  });

  document.getElementById("return-to-map").addEventListener("click", function () {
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
    complianceDialog.close();
    exportPortraitPdf();
  });

  updateBearing(0);
  syncMapFeatures();
}());

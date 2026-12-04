# CERS Hazardous Materials Business Plan (HMBP) Site Map Maker

## Purpose & Scope

Build a simple, browser-based web app designed specifically for small "mom-and-pop" hazardous materials facilities to build and export a CERS-ready site map PDF in 30 to 60 minutes with zero training.

The map requirements and element palette are strictly limited to the requirements of California Health & Safety Code Section 25505(a)(2). Do not extrapolate or add extra non-statutory markers or categories. Use the statutory names shown in this plan.

## Architecture

- 100% client-side HTML, CSS, and vanilla JavaScript: `index.html`, `styles.css`, and `app.js`.
- Hosted on GitHub Pages.
- No backend server or build tools required.
- External browser libraries are loaded by CDN as specified below; application logic remains vanilla JavaScript.

## Phase 1: Portrait Blueprint Layout, Responsive Satellite Map & Title Block

### Center 8.5" x 11" Portrait Blueprint Sheet

The center workspace displays a live, letter-size portrait blueprint sheet:

1. **Top Header Band:** Clean bordered header reading "SITE MAP", centered at the top; use a larger, bolder title and compact header padding.
2. **Upper Map Canvas:** Full-width flexible Leaflet.js map frame whose left and right edges align with the top header and the Key / Legend and Facility Information boxes below. Use `width: 100%`, `flex: 1 1 auto`, and `min-height: 380px` rather than a fixed aspect ratio. Default to Esri World Imagery satellite tiles with `crossOrigin: "anonymous"`, `maxNativeZoom: 19`, and `maxZoom: 21`. Configure the map for `maxZoom: 21`.
   - Map zoom settings: `zoomSnap: 0.25`, `zoomDelta: 0.25`, and `wheelPxPerZoomLevel: 120`.
   - Optional street-label overlay using only Esri's `World_Transportation` road-reference tiles (`https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`), with `crossOrigin: "anonymous"`, `maxNativeZoom: 18`, and `maxZoom: 21`. Do not include place-name or boundary labels.
   - Dynamic Scale Bar in the lower-left corner.
   - Crisp North Arrow in a padded circular compass badge anchored in the lower-right corner, above Leaflet attribution text. Keep the arrow and "N" indicator inside the badge as they rotate.
3. **Map Rotation:** Include `leaflet-rotate` 0.2.8 from `https://unpkg.com/leaflet-rotate@0.2.8/dist/leaflet-rotate-src.js`. Support map bearings from 0 to 360 degrees. Keep the lower-right North Arrow synchronized to the map bearing.
4. **Middle Key / Legend Box:** Compact, clean bordered box directly below the map frame with placeholder text: "Symbols and zones placed on the map will appear here automatically". Use automatic height and a two-column grid for active legend rows, including conditional items marked Not Present.
5. **Bottom Blueprint Title Block:** Compact engineering-style bordered footer grid at the bottom edge with directly editable fields for Facility Name, CERS ID, Facility Address, Map Date (defaulting to today's date), and Preparer. Keep the title, legend, and footer padding tight so the complete 8.5" x 11" sheet fits without overflow. CERS ID accepts numeric digits only, up to 9 characters.

### Left Tool Panel

- Single address search bar using Esri's ArcGIS World Geocoding REST API at `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates`. Send `SingleLine`, `countryCode=USA`, `searchExtent=-124.48,32.53,-114.13,42.01`, `outFields=Match_addr,StAddr,City,Region,Postal`, `maxLocations=6`, and `f=json`. If a vague query returns no California candidates, retry with `, California` appended to `SingleLine`. Accept candidates only when `attributes.Region` is `California` or `attributes.Match_addr` contains `, CA`. A single California match is selected automatically; multiple matches appear in a clickable dropdown directly below the search input. Selecting a result flies to `[candidate.location.y, candidate.location.x]` at zoom 19 and fills the editable Facility Address field using the candidate's street, city, and postal code. When no California match is found, show an inline message and do not move the map. Do not use hardcoded address fallback coordinates.
- Map Rotation controls: smooth 0–360° slider and quick buttons (-15°, +15°, and Reset North), synchronized live with the map bearing and lower-right North Arrow. Do not show a numeric degree readout.
- Toggle switch for "Show Street & Road Labels" over the satellite imagery.
- Toggle switch for "Lock Map View" that disables dragging, scroll-wheel zoom, double-click zoom, touch zoom, box zoom, keyboard map controls, zoom buttons, mouse-wheel zoom events, and rotation; a capturing wheel listener prevents default behavior and propagation while locked. Hide the zoom buttons and show a clear visual badge while locked; re-enable map controls when unlocked.
- While locked, guard `map.panBy`, `map.panTo`, `map.setView`, and `map.flyTo` so focus or popup internals cannot move the map; restore the original Leaflet methods when unlocked. Set `autoPanOnFocus: false` on every marker and `autoPan: false` on every popup.
- Opening any feature editor focuses its text field with `preventScroll: true`; reset any scroll offsets on the map container so editor focus cannot shift the map.
- Dragging anywhere on the edit popup card (except its inputs and controls) moves the entire outer `.leaflet-popup` bubble, close button, and pointer tip together horizontally and vertically by updating its `left` and `bottom` offsets without altering Leaflet's transform. Show a six-dot grip and "Drag anywhere to move" cue; use grab/grabbing cursors and preserve text/pointer cursors on form controls. Reset the offsets whenever the popup closes or opens again. Keep polygon and Internal Road vertex handles above labels and active after the editor closes or while its popup is dragged. Empty map background clears the handles; selecting another polygon or Internal Road replaces them with that shape's handles.
- Adjacent Street placement enters a crosshair mode with a pointer-following "Click on street to place label" badge. Clicking the map stamps a label at that location and opens its editor; Escape cancels placement.
- Newly placed point markers, including Adjacent Street labels, show pointer-transparent, crisp dual-ring accent ripples centered on their map coordinates. Use a zero-size Leaflet icon anchored at the point, a 0.75-second animation, and 120px maximum diameter. Do not show placement ripples for map movement or loading a saved project.
- Keep the 250px left sidebar, fixed 780px center blueprint sheet, and 250px right sidebar together in a centered flex workspace stage with fixed 20px gaps. Scale only the outer stage to fit viewport width, using `Math.min(1, (window.innerWidth - 24) / stageNaturalWidth)` on load, resize, orientation changes, and visual viewport resize; account for this CSS scale in pointer and drag coordinates. Do not shrink the stage to fit viewport height or change the sheet's internal width. For PDF capture, temporarily remove only the outer stage transform, leave Leaflet's viewport size unchanged, refresh polygon leader lines, wait for document fonts, then restore responsive scaling. Use legible sidebar typography: 16px section titles, bold 13.5px control labels, 12.5px checklist/helper text, and 11.5px legend text, with tightened vertical spacing.
- Live HSC Section 25505(a)(2) 10-item progress checklist, divided into these groups. "North orientation" is complete automatically. Checklist items are synchronized with the currently placed map elements in Phase 2; users cannot mark an item complete without showing it on the map.
  - Enabling "Show Street & Road Labels" also satisfies "Adjacent streets"; disabling the overlay clears that item only when no manually placed Adjacent Street label remains.

#### Required ("A site map that contains")

1. North orientation
2. Adjacent streets
3. Access and exit points
4. Evacuation staging areas
5. Hazardous material handling and storage areas
6. Emergency response equipment

#### Conditional ("and, if present")

7. Loading areas
8. Internal roads
9. Storm and sewer drains
10. Emergency shutoffs

### Right Tool Panel

- Clean sidebar header with streamlined Draggable Markers and Zone Tools, without phase kicker tags. Each Zone Tools row has a compact Clear button that removes all placed features of that type. Highlight marker and zone controls with a soft emerald fill, green border, and check badge when at least one feature of that type is on the map; restore neutral styling when its count returns to zero.
- "Save Progress" and "Load Map" actions save and restore project fields, map center, zoom, bearing, label-overlay state, and all placed map elements (coordinates, notes, labels, and rotations) in a local JSON file. Save downloads a sanitized `[Facility Name]-Site Map.json`; when Facility Name is empty or sanitizes to empty, use `Facility-Site Map.json`.
- "Export Portrait PDF" requires non-whitespace Facility Name and CERS ID values, plus a Facility Address containing at least one letter and one digit, before starting the Phase 3 validation flow. If any value is invalid, mark each invalid title-block field with a red validation border, focus the first invalid field, and show a clear warning. Export downloads the finished portrait PDF.

## Phase 2: Streamlined GPS-Anchored SVG Markers, Polygons & Dynamic Key

Add the streamlined element palette using GPS-anchored Leaflet layers and a clean, high-contrast professional color palette. Point elements use latitude/longitude coordinates and remain anchored to facility features when the map is zoomed or rotated. Initialize Leaflet with `preferCanvas: true` and render polygon and line features on an HTML5 canvas renderer for reliable portrait PDF capture. Render the hazardous-material area's amber fill and diagonal red hatch as a repeating Canvas pattern while retaining the polygon border and fill opacity.

### Draggable SVG Point Markers

Include draggable SVG markers with + / - counters. A shared Icon Size slider ranges from 40% to 140% in 5% steps, defaulting to 75%, and uniformly resizes each placed marker using both its visual size and Leaflet icon dimensions and anchor. The same synchronized slider is available in each placed marker's editor. Adjacent Street labels are excluded from Icon Size; their editors instead have an individual Text Size slider from 10px to 22px, defaulting to 13px, and store that size with the project. Give street labels a distinct dark roadway-sign appearance with bold white text. Clicking a placed marker opens a 275px-wide editor with a 285px maximum, 10px corner radius, and balanced 14px vertical / 16px horizontal content margins, for an optional note or deletion. Keep the editor card within the map viewport by centering it on its feature and clamping it to the horizontal bounds without panning the map. Marker, polygon, Internal Road, and Adjacent Street text editors use one-row English-spellchecked textareas capped at 45 characters; enforce the cap on saved-project load and map-label rendering too. Textareas use a fixed 44px height without scrollbars. Show clickable built-in spelling suggestions for close misspellings of common hazardous-material and facility terms, in addition to browser spellcheck. The editor saves and closes with Enter or a visible Done button. Its popup can be dragged horizontally and vertically from the card background or header using `left` and `bottom` offsets, with a six-dot grip, a "Drag anywhere to move" cue, and no movement when form controls are used; reset its offsets on close and reopen. Keep Access / Exit Point, Emergency Response Equipment, Emergency Shutoff, Storm Drain, and Sewer Drain upright on the page and do not show rotation controls for these markers. Show degree rotation controls only for Drain Flow Arrow and Adjacent Street. Apply each of those angles inside the marker's inner element as the sum of its item angle and the current map bearing, so it remains aligned with the ground as the map rotates. Show custom marker notes in a small pill below each map icon and next to its Key / Legend entry. Let users drag marker note pills and polygon labels; a drag over 4px pins the label at its chosen offset, while a click or drag of 4px or less opens the editor. Save pinned offsets as map-bearing-relative polar offsets (`angleRad`, `distancePx`) and provide a "Reset label position" action in the editor. Rotate pinned labels around their parent with the map; during collision resolution, first keep each pin at its saved angle and distance when clear, otherwise search outward in 6px rings for the nearest collision-free nudge. Then place unpinned labels around icons and polygons, treating all resolved pins as obstacles. Read older saved Cartesian offsets and convert them to the new polar format when loaded. Make each marker note pill, polygon/road label, and street callout clickable to open the corresponding editor; empty satellite imagery must not open an editor.

- Access / Exit Point (`AE`)
- Emergency Response Equipment (`ER`, unified statutory marker)
- Emergency Shutoff (`ES`, unified statutory marker)
- Storm Drain (`SD`)
- Sewer Drain (`SW`)
- Drain Flow Arrow (rotatable directional arrow)

Users can drag a marker from the sidebar onto the map or use its + control to place it at the map center.

### Zone & Road Tools

- Hazardous Material Handling & Storage Area (red/amber hatched polygon with an optional editable contents or hazard-class label)
- Evacuation Staging Area (green polygon labeled "Evacuation Staging Area")
- Loading Area (blue polygon labeled "Loading Area")
- Internal Road (click-to-draw dashed/solid polyline)
- Adjacent Street (crosshair click-to-place, draggable and rotatable upright street-name callout)

Polygon and line tools use click-to-draw with finish/cancel controls, visible colored dots at every clicked vertex, and a live dashed rubber-band preview that follows the cursor (including polygon closure). Once a polygon has three vertices, hovering any vertex highlights it and displays "Click to finish drawing" beside the cursor; clicking a placed vertex completes the polygon without adding another point. Clicking a placed zone or Internal Road displays draggable circular handles at its vertices for reshaping; update the geometry and label position while dragging. Keep selected handles visible after the editor closes, while its draggable title is moved, and while another point feature is edited. Empty map background clears the handles; selecting a different zone or road replaces them with that feature's handles. Clicking a placed zone, road, or street label opens an editor for its text and, for street labels, rotation and individual Text Size; each editor supports deletion. Display the exact "Hazardous Material Handling & Storage Area" text in the center of each new hazardous-material polygon immediately and keep it editable.

The Key / Legend dynamically displays only the marker types, zones, roads, and street labels currently placed on the map, using their exact statutory names and including custom marker notes or custom zone, road, and street labels in parentheses, with no extra spacer characters. Truncate any combined parenthetical note summary to 42 characters followed by an ellipsis, while leaving map labels unchanged. Give every legend row a strict three-column grid (`24px 1fr auto`), with the centered symbol in a fixed 24px first column. Render point marker swatches as code-bearing circles (`AE`, `ER`, `ES`, `SD`, and `SW`), polygon areas as squares, the hazardous-material swatch with the same amber tint and diagonal red hatching as its map polygon, and roads as line symbols. Adjacent Street labels must display their full text without clipping. Use a two-column CSS Grid with row-major flow for every legend entry, including the muted `Not Present (...)` row, so it occupies the next open grid cell. Keep the box height automatic and let the map use the remaining blueprint-sheet height. Marker note pills and polygon/road label badges use an 82%-opaque white frosted background, wrap at word boundaries, and remain clickable. Scan 24 angles at 15-degree increments around each icon and polygon, starting 4px outside the parent border and proceeding outward in 6px increments to 36px. Place user-pinned labels first at their map-bearing-relative polar offsets; when a collision occurs, nudge outward from that chosen point in 6px rings. Place automatic labels second around icons and polygons while treating pinned and already-placed labels as obstacles. Penalize overlap with icon badges, placed labels, polygon interiors, and map edges; select the nearest collision-free position. Draw shifted-outside polygon labels with two SVG strokes in a pointer-transparent map-viewport overlay at z-index 450, between polygon fills and icons/labels. Compute both endpoints in map-viewport pixels at the closest outer polygon edge and label border; update synchronously on map movement, zoom, rotation, vertex edits, and collision resolution.

The left checklist automatically checks or unchecks the corresponding statutory item as elements are added or removed. Storm and sewer drain markers jointly satisfy the "Storm and sewer drains" checklist item; a Drain Flow Arrow alone does not. Each of the four conditional ("If Present") items has a "Not Present" toggle; selecting it satisfies that item until a corresponding map element is placed, which clears the toggle. Save and restore all four not-present states with the local JSON project. All map feature popovers have auto-pan disabled so opening an editor never shifts the map. Polygon and road labels remain clickable while editing, with reduced opacity; vertex handles use a higher pane z-index so they remain easy to grab. Automatically resolve collisions between marker note pills, marker badges, polygon bounds, map labels, and map edges after map movement or feature changes.

## Phase 3: Pre-Export Validation Modal & Portrait PDF Export

- Load `html2canvas` and `jsPDF` from CDNs. Before export, check all 10 HSC 25505(a)(2) items. Show a modal listing missing items and a "Return to Map" action. If any of the six required items are missing, do not allow export. If only conditional ("and, if present") items are missing, allow "Confirm Missing Conditional Items Do Not Exist & Export"; confirmation marks those conditional items Not Present in the project.
- When all 10 items are complete, export directly. Before changing the outer workspace scale, render the untouched Leaflet view to an offscreen 2x HTML5 Canvas using `renderMapSnapshotDataUrl()`. Enable `crossOrigin: "anonymous"` on the Esri satellite and street-reference tile layers. Draw the background, loaded imagery and label tiles, polygons with the hazardous-material diagonal hatch, Internal Road lines, polygon leader strokes, marker icons and label pills, the scale bar, the rotated North Arrow, and Esri attribution in deterministic order. Draw map-coordinate features from projected LatLngs and tile grid coordinates in the current rotated map coordinate system; draw screen overlays from their positions relative to `#map` divided by the active workspace scale. Return a PNG data URL from the renderer.
- After making the snapshot, temporarily set only the outer workspace scale wrapper's transform to `none`, leave the Leaflet viewport size unchanged, refresh polygon leader lines, wait for document fonts, then capture only `#blueprint-sheet` with `html2canvas` at scale 2 and zero scroll offsets. Restore responsive workspace scaling in a `finally` block. Temporarily hide Leaflet zoom controls, vertex edit handles, open popovers, and app-only overlays. In `onclone`, replace the cloned `#map` contents with one full-size snapshot image so html2canvas does not process Leaflet's rotated panes. Apply Arial, Helvetica, sans-serif with ligatures disabled and kerning disabled across the cloned sheet. Replace Facility Information inputs with value-bearing divs using `white-space: pre-wrap`, `line-height: 1.35`, and `overflow: visible`, and give legend rows and Facility Information fields explicit vertical spacing. Use an `en-US` Map Date field and format its cloned title-block value as `MM/DD/YYYY`. Generate a crisp, single-page 8.5" x 11" portrait PDF with `jsPDF`, named `[Facility Name]-Site Map.pdf` (using `Facility-Site Map.pdf` when the facility name is empty or sanitizes to empty).
- Transitioning the checklist from fewer than 10 items to 10 / 10 pulses the checklist with an emerald glow and "10/10 COMPLETE!" badge, displays "All 10 HSC § 25505(a)(2) Requirements Complete — Ready to Export!" across the top of the workspace, and launches a pointer-transparent, multi-burst fireworks and sparkle animation over the viewport. The celebration automatically cleans itself up after 3.5 seconds.

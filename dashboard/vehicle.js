/**
 * FLEET ORCHESTRATOR | Micro Vehicle Intelligence Cockpit Controller
 * 
 * Features:
 * - 60 FPS GTA Top-Down Camera with continuous interpolated (lerped) car motion
 * - Real SUMO TraCI route tracking with glowing neon GPS navigation line
 * - Synchronized Start/Stop/Reset simulation controls
 * - Real-time slide-down Toast Notifications (Accidents, Emergencies, Congestion, AI Bypass)
 * - Tactical Audio Chimes (Web Audio API)
 * - Live Surrounding SUMO traffic visualization
 * - Dynamic Vehicle Selector mapped to active SUMO vehicles
 * - Multi-perspective camera modes (GTA Top-Down, 3D Chase, Front Dash, Top-Down Flat)
 */

const API_URL = "http://127.0.0.1:8000";

// URL Parameter Parsing
const urlParams = new URLSearchParams(window.location.search);
let currentVehicleId = urlParams.get("id") || "auto";

// Camera & Cockpit State
let cameraMode = "GTA"; // "GTA", "FOLLOW", "FRONT", "TOP"
let gtaZoom = 1.6;      // Zoom scale factor for GTA camera
let liveVehicleData = null;
let networkData = null;
let animationFrameId = null;
let isDemoRunning = false;
let demoStep = 1;
let demoTimer = null;

// Smooth Lerp State for Ego Vehicle in GTA View
let carLerp = { x: 110.0, y: 220.0, angle: 90.0, speed: 0.0 };
let targetCarPos = { x: 110.0, y: 220.0, angle: 90.0, speed: 0.0 };
let hasInitializedCarPos = false;

// Notification Tracking
let seenNotificationKeys = new Set();
let toastTimer = null;
let audioCtx = null;

// Canvases
const cockpitCanvas = document.getElementById("cockpitCanvas");
const cockpitCtx = cockpitCanvas.getContext("2d");

const miniMapCanvas = document.getElementById("miniMapCanvas");
const miniMapCtx = miniMapCanvas.getContext("2d");

// Resize Canvases
function resizeCanvases() {
    if (cockpitCanvas && cockpitCanvas.parentElement) {
        cockpitCanvas.width = cockpitCanvas.parentElement.clientWidth;
        cockpitCanvas.height = cockpitCanvas.parentElement.clientHeight;
    }
    if (miniMapCanvas && miniMapCanvas.parentElement) {
        miniMapCanvas.width = miniMapCanvas.parentElement.clientWidth;
        miniMapCanvas.height = miniMapCanvas.parentElement.clientHeight;
    }
}
window.addEventListener("resize", resizeCanvases);
resizeCanvases();

// Live Clock
function updateClock() {
    const elClock = document.getElementById("liveClock");
    if (elClock) {
        const now = new Date();
        elClock.textContent = now.toTimeString().split(" ")[0];
    }
}
setInterval(updateClock, 1000);
updateClock();

// ----------------------------------------------------------------------
// WEB AUDIO API TACTICAL SOUND FX
// ----------------------------------------------------------------------
function playTacticalChime(type) {
    try {
        if (!audioCtx) {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            if (AudioContextClass) audioCtx = new AudioContextClass();
        }
        if (!audioCtx || audioCtx.state === "suspended") {
            audioCtx && audioCtx.resume();
        }
        if (!audioCtx) return;

        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain);
        gain.connect(audioCtx.destination);

        if (type === "accident") {
            // Critical warning beep
            osc.type = "sawtooth";
            osc.frequency.setValueAtTime(480, now);
            osc.frequency.exponentialRampToValueAtTime(320, now + 0.35);
            gain.gain.setValueAtTime(0.12, now);
            gain.gain.exponentialRampToValueAtTime(0.01, now + 0.35);
            osc.start(now);
            osc.stop(now + 0.35);
        } else if (type === "emergency") {
            // High priority siren chirp
            osc.type = "sine";
            osc.frequency.setValueAtTime(650, now);
            osc.frequency.linearRampToValueAtTime(880, now + 0.2);
            gain.gain.setValueAtTime(0.12, now);
            gain.gain.exponentialRampToValueAtTime(0.01, now + 0.3);
            osc.start(now);
            osc.stop(now + 0.3);
        } else if (type === "bypass") {
            // Futuristic AI prompt chime
            osc.type = "sine";
            osc.frequency.setValueAtTime(523.25, now);
            osc.frequency.setValueAtTime(659.25, now + 0.1);
            osc.frequency.setValueAtTime(783.99, now + 0.2);
            gain.gain.setValueAtTime(0.08, now);
            gain.gain.exponentialRampToValueAtTime(0.01, now + 0.4);
            osc.start(now);
            osc.stop(now + 0.4);
        } else {
            // Subtle advisory click
            osc.type = "triangle";
            osc.frequency.setValueAtTime(440, now);
            gain.gain.setValueAtTime(0.05, now);
            gain.gain.exponentialRampToValueAtTime(0.01, now + 0.15);
            osc.start(now);
            osc.stop(now + 0.15);
        }
    } catch (e) {
        // Audio playback error or blocked by autoplay policy
    }
}

// ----------------------------------------------------------------------
// TOAST NOTIFICATIONS & NOTIFICATION FEED
// ----------------------------------------------------------------------
const toastEl = document.getElementById("vehicleNotificationToast");
const toastIcon = document.getElementById("toastIcon");
const toastSeverity = document.getElementById("toastSeverity");
const toastTitle = document.getElementById("toastTitle");
const toastMessage = document.getElementById("toastMessage");
const toastAction = document.getElementById("toastAction");
const toastClose = document.getElementById("toastClose");
const notifFeed = document.getElementById("notificationsFeed");
const notifCountBadge = document.getElementById("notifCount");

function showVehicleToast(notif) {
    if (!toastEl) return;

    if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
    }

    toastEl.className = `vehicle-toast active toast-${notif.type || 'congestion'}`;
    if (toastIcon) toastIcon.textContent = notif.icon || "ℹ️";
    if (toastSeverity) toastSeverity.textContent = notif.severity || "NOTIFICATION";
    if (toastTitle) toastTitle.textContent = notif.title || "TRAFFIC UPDATE";
    if (toastMessage) toastMessage.textContent = notif.message || "";
    if (toastAction) {
        if (notif.action) {
            toastAction.textContent = notif.action;
            toastAction.style.display = "inline-block";
        } else {
            toastAction.style.display = "none";
        }
    }

    playTacticalChime(notif.type);

    // Auto-dismiss after 6.5 seconds
    toastTimer = setTimeout(() => {
        dismissToast();
    }, 6500);
}

function dismissToast() {
    if (toastEl) {
        toastEl.classList.remove("active");
    }
    if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
    }
}

if (toastClose) {
    toastClose.addEventListener("click", dismissToast);
}

function addNotificationToFeed(notif) {
    if (!notifFeed) return;

    // Remove empty placeholder if present
    const emptyMsg = notifFeed.querySelector(".empty-feed");
    if (emptyMsg) emptyMsg.remove();

    const item = document.createElement("div");
    item.className = `notif-item ${notif.type || ''}`;
    item.innerHTML = `
        <div class="notif-header">
            <span class="notif-badge ${notif.type || ''}">${notif.icon || '●'} ${notif.severity || 'ALERT'}</span>
            <span class="notif-time">${notif.timestamp || new Date().toLocaleTimeString()}</span>
        </div>
        <div class="notif-title">${notif.title}</div>
        <div class="notif-body">${notif.message}</div>
        ${notif.action ? `<div class="notif-action">↳ ${notif.action}</div>` : ''}
    `;

    notifFeed.insertBefore(item, notifFeed.firstChild);

    // Keep max 12 items in feed
    while (notifFeed.children.length > 12) {
        notifFeed.removeChild(notifFeed.lastChild);
    }

    if (notifCountBadge) {
        const count = notifFeed.querySelectorAll(".notif-item").length;
        notifCountBadge.textContent = `${count} ALERTS`;
    }
}

function processNotifications(notifications) {
    if (!notifications || !Array.isArray(notifications)) return;

    notifications.forEach(notif => {
        // Unique key combines id and title
        const key = `${notif.id}_${notif.title}`;
        if (!seenNotificationKeys.has(key)) {
            seenNotificationKeys.add(key);
            showVehicleToast(notif);
            addNotificationToFeed(notif);
        }
    });
}

// ----------------------------------------------------------------------
// NETWORK TOPOLOGY & FLEET VEHICLE LIST
// ----------------------------------------------------------------------
async function loadNetwork() {
    try {
        const res = await fetch(`${API_URL}/network`);
        networkData = await res.json();
    } catch (e) {
        console.warn("Network topology fetch fallback:", e);
    }
}

async function loadVehicleList() {
    try {
        const res = await fetch(`${API_URL}/vehicles`);
        const data = await res.json();
        const selector = document.getElementById("vehicleSelector");
        if (!selector || !data.vehicles || data.vehicles.length === 0) return;

        const previousVal = selector.value;
        selector.innerHTML = "";

        let foundCurrent = false;
        data.vehicles.forEach(v => {
            const opt = document.createElement("option");
            opt.value = v.id;
            opt.textContent = `${v.id} (${v.status} • ${v.road_name.split(" ")[0]})`;
            if (v.id.toUpperCase() === currentVehicleId.toUpperCase()) {
                opt.selected = true;
                foundCurrent = true;
            }
            selector.appendChild(opt);
        });

        // If current vehicle is not in list (or was "auto"), lock onto the first active vehicle
        if (!foundCurrent && data.vehicles.length > 0) {
            currentVehicleId = data.vehicles[0].id;
            selector.value = currentVehicleId;
            window.history.replaceState(null, "", `?id=${currentVehicleId}`);
        }

        selector.onchange = (e) => {
            currentVehicleId = e.target.value;
            window.history.replaceState(null, "", `?id=${currentVehicleId}`);
            hasInitializedCarPos = false;
            pollVehicleState();
        };
    } catch (e) {
        console.warn("Vehicle list fetch fallback:", e);
    }
}

// ----------------------------------------------------------------------
// TELEMETRY & STATE POLLING
// ----------------------------------------------------------------------
async function pollVehicleState() {
    try {
        const res = await fetch(`${API_URL}/vehicles/${currentVehicleId}/state`);
        const data = await res.json();
        if (data.status === "success" && data.vehicle) {
            liveVehicleData = data;

            // Sync smooth lerp coordinates
            const v = data.vehicle;
            targetCarPos.x = typeof v.x === "number" ? v.x : 110.0;
            targetCarPos.y = typeof v.y === "number" ? v.y : 220.0;
            targetCarPos.angle = typeof v.angle === "number" ? v.angle : 90.0;
            targetCarPos.speed = typeof v.speed_kmh === "number" ? v.speed_kmh : 0.0;

            if (!hasInitializedCarPos) {
                carLerp.x = targetCarPos.x;
                carLerp.y = targetCarPos.y;
                carLerp.angle = targetCarPos.angle;
                carLerp.speed = targetCarPos.speed;
                hasInitializedCarPos = true;
            }

            updateUI(data);

            // Process notifications
            if (data.notifications) {
                processNotifications(data.notifications);
            }
        }
    } catch (err) {
        // Silent catch during server restarts
    }
}

// Update All Micro Dashboard UI Panels
function updateUI(data) {
    const v = data.vehicle;
    if (!v) return;

    // Vehicle Header
    const elVDisplay = document.getElementById("vDisplayId");
    if (elVDisplay) elVDisplay.textContent = `VEHICLE ${v.id}`;
    
    const elCarla = document.getElementById("carlaTag");
    if (elCarla) elCarla.textContent = `${v.id} Live TraCI Cockpit`;

    const elMetaRoute = document.getElementById("metaRoute");
    if (elMetaRoute) elMetaRoute.textContent = `${v.origin || 'West Gateway'} → ${v.destination || 'East CBD'}`;

    const elMetaRoad = document.getElementById("metaRoad");
    if (elMetaRoad) elMetaRoad.textContent = `${v.road_name} (${v.road_id})`;

    const elLaneHeading = document.getElementById("metaLaneHeading");
    if (elLaneHeading) elLaneHeading.textContent = `Lane ${v.lane} • ${v.heading}`;

    const elLastSync = document.getElementById("metaLastSync");
    if (elLastSync) elLastSync.textContent = data.is_live ? "Live SUMO TraCI (60 FPS)" : "Simulation Standby";

    const badgeStatus = document.getElementById("badgeStatus");
    if (badgeStatus) {
        badgeStatus.textContent = `● ${v.status}`;
        if (v.status === "COLLISION") badgeStatus.className = "badge badge-active text-red";
        else if (v.status === "EMERGENCY") badgeStatus.className = "badge badge-active text-cyan";
        else if (v.status === "REROUTED") badgeStatus.className = "badge badge-active text-amber";
        else badgeStatus.className = "badge badge-active";
    }

    const badgePriority = document.getElementById("badgePriority");
    if (badgePriority) badgePriority.textContent = v.priority_level || "STANDARD FLEET";

    // HUD overlay on live canvas
    const hudId = document.getElementById("hudVehId");
    if (hudId) hudId.textContent = v.id;
    const hudSpeed = document.getElementById("hudVehSpeed");
    if (hudSpeed) hudSpeed.textContent = `${v.speed_kmh} km/h`;
    const hudLane = document.getElementById("hudVehLane");
    if (hudLane) hudLane.textContent = `LANE ${v.lane}`;
    const hudAutonomy = document.getElementById("hudVehAutonomy");
    if (hudAutonomy) hudAutonomy.textContent = v.is_rerouted ? "BYPASS DIVERSION" : "AUTONOMOUS NAVIGATION";

    // Live Telemetry Panel
    const telSpeed = document.getElementById("telSpeed");
    if (telSpeed) telSpeed.innerHTML = `${v.speed_kmh} <span class="unit">km/h</span>`;
    const telAccel = document.getElementById("telAccel");
    if (telAccel) telAccel.innerHTML = `${v.acceleration >= 0 ? '+' : ''}${v.acceleration} <span class="unit">m/s²</span>`;
    const telLane = document.getElementById("telLane");
    if (telLane) telLane.textContent = `Lane ${v.lane}`;
    const telHeading = document.getElementById("telHeading");
    if (telHeading) telHeading.textContent = v.heading;
    const telDistRem = document.getElementById("telDistRem");
    if (telDistRem) telDistRem.textContent = `${v.distance_remaining_km} km`;
    const telEta = document.getElementById("telEta");
    if (telEta) telEta.textContent = v.eta_formatted || "01:42";
    const telTrip = document.getElementById("telTrip");
    if (telTrip) telTrip.textContent = v.trip_time_formatted || "02:18";

    // Traffic Condition
    const traf = data.traffic_condition;
    if (traf) {
        const trafRoad = document.getElementById("trafRoad");
        if (trafRoad) trafRoad.textContent = traf.road_name;
        const trafLoad = document.getElementById("trafLoadPercent");
        if (trafLoad) trafLoad.textContent = `${traf.traffic_load_percent}%`;
        const barLoad = document.getElementById("barTrafLoad");
        if (barLoad) barLoad.style.width = `${traf.traffic_load_percent}%`;
        const trafSpeed = document.getElementById("trafAvgSpeed");
        if (trafSpeed) trafSpeed.textContent = `${traf.avg_speed_kmh} km/h`;
        const trafQueue = document.getElementById("trafQueue");
        if (trafQueue) trafQueue.textContent = `${traf.queue_vehicles} vehicles`;
        const tagCong = document.getElementById("tagTrafficCongestion");
        if (tagCong) tagCong.textContent = traf.congestion_level;

        const predLoad = document.getElementById("predLoad");
        if (predLoad) predLoad.textContent = `${traf.predicted_5min_load_percent}%`;
        const predSpeed = document.getElementById("predSpeed");
        if (predSpeed) predSpeed.textContent = `${traf.predicted_5min_speed_kmh} km/h`;
        const predQueue = document.getElementById("predQueue");
        if (predQueue) predQueue.textContent = `${traf.predicted_5min_queue} veh`;
    }

    // AI Forecast Sparkline
    const pred = data.ai_prediction;
    if (pred) {
        const fcNow = document.getElementById("fcNow");
        if (fcNow) fcNow.textContent = pred.current_load.toFixed(2);
        const fc5 = document.getElementById("fc5Min");
        if (fc5) fc5.textContent = pred.plus_5min_load.toFixed(2);
        const fc10 = document.getElementById("fc10Min");
        if (fc10) fc10.textContent = pred.plus_10min_load.toFixed(2);

        const y1 = Math.max(10, 70 - (pred.current_load * 60));
        const y2 = Math.max(10, 70 - (pred.plus_5min_load * 60));
        const y3 = Math.max(10, 70 - (pred.plus_10min_load * 60));

        const pts = `20,${y1} 150,${y2} 280,${y3}`;
        const chartLine = document.getElementById("svgChartLine");
        if (chartLine) chartLine.setAttribute("points", pts);
        const chartArea = document.getElementById("svgChartArea");
        if (chartArea) chartArea.setAttribute("points", `20,${y1} 150,${y2} 280,${y3} 280,80 20,80`);
        const dot1 = document.getElementById("svgDot1");
        if (dot1) dot1.setAttribute("cy", y1);
        const dot2 = document.getElementById("svgDot2");
        if (dot2) dot2.setAttribute("cy", y2);
        const dot3 = document.getElementById("svgDot3");
        if (dot3) dot3.setAttribute("cy", y3);
    }

    // Current Incident Card
    const inc = data.incident;
    if (inc) {
        const incType = document.getElementById("incType");
        if (incType) incType.textContent = inc.type;
        const incLoc = document.getElementById("incLocation");
        if (incLoc) incLoc.textContent = `${inc.landmark} (${inc.road})`;
        const incDist = document.getElementById("incDistance");
        if (incDist) incDist.textContent = inc.active ? `${inc.distance_to_incident_m} m ahead` : "Clear of Incident";
        const incLane = document.getElementById("incLaneImpact");
        if (incLane) incLane.textContent = inc.lanes_impacted;
        const incImpact = document.getElementById("incImpactMsg");
        if (incImpact) incImpact.textContent = inc.expected_impact;
        const badgeSev = document.getElementById("badgeIncidentSeverity");
        if (badgeSev) badgeSev.textContent = inc.active ? "⚠ INCIDENT DETECTED" : "✓ CORRIDOR CLEAR";
    }

    // Counterfactual Engine & Selected Action
    const cf = data.counterfactual;
    if (cf) {
        const selAct = document.getElementById("selActionName");
        if (selAct) selAct.textContent = cf.selected_action;
        const selEv = document.getElementById("selEvidence");
        if (selEv) selEv.innerHTML = `<strong>Why this action?</strong> ${cf.why_this_action}`;
    }

    // Route Change Dynamics
    const rc = data.route_change;
    if (rc) {
        const rcDist = document.getElementById("rcDistDiff");
        if (rcDist) rcDist.textContent = rc.distance_diff_km;
        const rcTime = document.getElementById("rcTimeSaved");
        if (rcTime) rcTime.textContent = rc.time_saved;
        const rcTraf = document.getElementById("rcTrafficDiff");
        if (rcTraf) rcTraf.textContent = rc.predicted_traffic_change;
        const rcReason = document.getElementById("rcReason");
        if (rcReason) rcReason.textContent = rc.reason;
        const oldRoute = document.getElementById("textOldRoute");
        if (oldRoute) oldRoute.textContent = (rc.old_route || []).join(" → ");
        const newRoute = document.getElementById("textNewRoute");
        if (newRoute) newRoute.textContent = (rc.new_route || []).join(" → ");
        const rcStatus = document.getElementById("rcStatusTag");
        if (rcStatus) rcStatus.textContent = rc.rerouted ? "ROUTE UPDATED • BYPASS ACTIVE" : "STANDARD CORRIDOR • OPTIMAL";
    }

    // Influence Analysis
    const inf = data.influence;
    if (inf) {
        const infScore = document.getElementById("infScore");
        if (infScore) infScore.innerHTML = `${inf.score} <span class="inf-total">/ 100</span>`;
        const infRating = document.getElementById("infRating");
        if (infRating) infRating.textContent = inf.rating;
        const factBottle = document.getElementById("factBottleneck");
        if (factBottle) factBottle.textContent = inf.bottleneck_proximity;
        const factShared = document.getElementById("factSharedRoute");
        if (factShared) factShared.textContent = inf.shared_route_usage;
        const factJunct = document.getElementById("factJunction");
        if (factJunct) factJunct.textContent = inf.junction_influence;
        const factDown = document.getElementById("factDownstream");
        if (factDown) factDown.textContent = inf.downstream_impact;
        const infAff = document.getElementById("infPotentiallyAffected");
        if (infAff) infAff.textContent = inf.potentially_affected_vehicles;
    }

    // Minimum Intervention Coordination
    const mi = data.minimum_intervention;
    if (mi) {
        const funAff = document.getElementById("funnelAffected");
        if (funAff) funAff.textContent = mi.affected_vehicles;
        const funSel = document.getElementById("funnelSelected");
        if (funSel) funSel.textContent = mi.vehicles_selected_count;
        const intRole = document.getElementById("intRoleTag");
        if (intRole) intRole.textContent = mi.is_this_vehicle_selected ?
            `${v.id}: INTERVENTION REQUIRED (Diverted)` : `${v.id}: UNTOUCHED (Passive Flow)`;

        const chips = document.getElementById("otherSelectedChips");
        if (chips && mi.selected_vehicles) {
            chips.innerHTML = mi.selected_vehicles.map(sv => `
                <span class="chip-veh ${sv.toUpperCase() === v.id.toUpperCase() ? 'active' : ''}" onclick="switchVehicle('${sv}')">${sv}</span>
            `).join("");
        }
    }

    // Emergency Corridor
    const emg = data.emergency_corridor;
    if (emg) {
        const emgAct = document.getElementById("emgActionForVeh");
        if (emgAct) emgAct.textContent = emg.action_for_this_vehicle;
        const emgStat = document.getElementById("emgCorridorStatus");
        if (emgStat) emgStat.textContent = emg.active ? "EMERGENCY ACTIVE" : "STANDBY";
    }

    // Route Stability
    const stab = data.route_stability;
    if (stab) {
        const stabScore = document.getElementById("stabScore");
        if (stabScore) stabScore.textContent = `${stab.stability_score}%`;
        const stabCount = document.getElementById("stabCount");
        if (stabCount) stabCount.textContent = stab.changes_count;
        const stabTime = document.getElementById("stabLastTime");
        if (stabTime) stabTime.textContent = `${stab.last_change_sec} sec ago`;
    }
}

function switchVehicle(id) {
    currentVehicleId = id;
    const selector = document.getElementById("vehicleSelector");
    if (selector) selector.value = id;
    window.history.replaceState(null, "", `?id=${id}`);
    hasInitializedCarPos = false;
    pollVehicleState();
}

// ----------------------------------------------------------------------
// 60 FPS COCKPIT & GTA MAP RENDERING ENGINE
// ----------------------------------------------------------------------
let animTime = 0;

function renderCockpitFrame() {
    animTime += 0.035;

    // Smooth Lerp for vehicle position and angle
    const lerpRate = 0.12;
    carLerp.x += (targetCarPos.x - carLerp.x) * lerpRate;
    carLerp.y += (targetCarPos.y - carLerp.y) * lerpRate;
    carLerp.speed += (targetCarPos.speed - carLerp.speed) * lerpRate;

    // Angle shortest-arc interpolation
    let dAngle = (targetCarPos.angle - carLerp.angle) % 360;
    if (dAngle > 180) dAngle -= 360;
    if (dAngle < -180) dAngle += 360;
    carLerp.angle += dAngle * lerpRate;

    const w = cockpitCanvas.width;
    const h = cockpitCanvas.height;
    cockpitCtx.clearRect(0, 0, w, h);

    const v = liveVehicleData ? liveVehicleData.vehicle : null;
    const currentSpeed = carLerp.speed;
    const isRerouted = v ? v.is_rerouted : false;
    const currentLane = v ? v.lane : 2;

    if (cameraMode === "GTA") {
        // GTA Map Style Centered Top-Down Camera
        drawGtaTopDown(w, h, currentSpeed, isRerouted);
    } else if (cameraMode === "FOLLOW" || cameraMode === "3D") {
        // 3D Perspective Chase Camera
        drawPerspectiveRoad(w, h, currentSpeed, isRerouted, currentLane);
        drawFocusedCar3D(w / 2, h * 0.72, currentLane, isRerouted);
        drawSurroundingCars3D(w, h, currentSpeed);
    } else if (cameraMode === "TOP") {
        // Flat Top-Down Orthographic Road
        drawTopDownRoad(w, h, currentSpeed, isRerouted, currentLane);
    } else if (cameraMode === "FRONT") {
        // Front Dash Camera
        drawFrontViewRoad(w, h, currentSpeed, isRerouted);
    }

    animationFrameId = requestAnimationFrame(renderCockpitFrame);
}

// ----------------------------------------------------------------------
// GTA TOP-DOWN CAMERA ENGINE
// Centered on the vehicle, drawing real SUMO roads, GPS route line, and traffic
// ----------------------------------------------------------------------
function drawGtaTopDown(w, h, currentSpeed, isRerouted) {
    const cx = w / 2;
    const cy = h / 2;

    // Coordinate conversion: SUMO (X east, Y north) -> Screen (X right, Y down)
    function worldToScreen(wx, wy) {
        return {
            x: cx + (wx - carLerp.x) * gtaZoom,
            y: cy - (wy - carLerp.y) * gtaZoom
        };
    }

    // 1. Dark Urban Ground & Dynamic Velocity Grid
    cockpitCtx.fillStyle = "#070b12";
    cockpitCtx.fillRect(0, 0, w, h);

    // Dynamic grid that moves with car displacement
    const gridSize = 40 * gtaZoom;
    const offsetX = (cx - (carLerp.x * gtaZoom)) % gridSize;
    const offsetY = (cy + (carLerp.y * gtaZoom)) % gridSize;

    cockpitCtx.beginPath();
    cockpitCtx.strokeStyle = "rgba(56, 189, 248, 0.035)";
    cockpitCtx.lineWidth = 1;
    for (let x = offsetX - gridSize; x < w + gridSize; x += gridSize) {
        cockpitCtx.moveTo(x, 0);
        cockpitCtx.lineTo(x, h);
    }
    for (let y = offsetY - gridSize; y < h + gridSize; y += gridSize) {
        cockpitCtx.moveTo(0, y);
        cockpitCtx.lineTo(w, y);
    }
    cockpitCtx.stroke();

    // 2. Render Road Network from SUMO net
    if (networkData && networkData.roads) {
        networkData.roads.forEach(road => {
            if (!road.shape || road.shape.length < 2) return;

            // Viewport culling: test if road points are anywhere near screen
            const pts = road.shape.map(pt => worldToScreen(pt.x, pt.y));
            const minX = Math.min(...pts.map(p => p.x));
            const maxX = Math.max(...pts.map(p => p.x));
            const minY = Math.min(...pts.map(p => p.y));
            const maxY = Math.max(...pts.map(p => p.y));
            if (maxX < -80 || minX > w + 80 || maxY < -80 || minY > h + 80) return;

            const lanes = road.lanes || 2;
            const roadWidth = Math.max(14, lanes * 14) * gtaZoom;

            // Road Curbs / Shoulder glow
            cockpitCtx.beginPath();
            cockpitCtx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) {
                cockpitCtx.lineTo(pts[i].x, pts[i].y);
            }
            cockpitCtx.strokeStyle = "rgba(56, 189, 248, 0.16)";
            cockpitCtx.lineWidth = roadWidth + 5 * gtaZoom;
            cockpitCtx.lineCap = "round";
            cockpitCtx.lineJoin = "round";
            cockpitCtx.stroke();

            // Road Asphalt Surface
            cockpitCtx.beginPath();
            cockpitCtx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) {
                cockpitCtx.lineTo(pts[i].x, pts[i].y);
            }
            cockpitCtx.strokeStyle = "#131b28";
            cockpitCtx.lineWidth = roadWidth;
            cockpitCtx.lineCap = "round";
            cockpitCtx.lineJoin = "round";
            cockpitCtx.stroke();

            // Road Center Lane Dashes
            cockpitCtx.beginPath();
            cockpitCtx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) {
                cockpitCtx.lineTo(pts[i].x, pts[i].y);
            }
            cockpitCtx.strokeStyle = "rgba(255, 255, 255, 0.18)";
            cockpitCtx.lineWidth = 1.8 * gtaZoom;
            cockpitCtx.setLineDash([8 * gtaZoom, 10 * gtaZoom]);
            cockpitCtx.stroke();
            cockpitCtx.setLineDash([]);
        });
    }

    // 3. Render SUMO GPS Route Polyline (Glowing GTA Navigation Path)
    if (liveVehicleData) {
        // Draw previous route if rerouted (shows the avoided congested corridor in hazard red)
        if (isRerouted && liveVehicleData.previous_route_coordinates && liveVehicleData.previous_route_coordinates.length > 1) {
            const prevPts = liveVehicleData.previous_route_coordinates.map(pt => worldToScreen(pt.x, pt.y));
            cockpitCtx.beginPath();
            cockpitCtx.moveTo(prevPts[0].x, prevPts[0].y);
            for (let i = 1; i < prevPts.length; i++) {
                cockpitCtx.lineTo(prevPts[i].x, prevPts[i].y);
            }
            cockpitCtx.strokeStyle = "rgba(239, 68, 68, 0.4)";
            cockpitCtx.lineWidth = 5 * gtaZoom;
            cockpitCtx.setLineDash([10 * gtaZoom, 8 * gtaZoom]);
            cockpitCtx.lineCap = "round";
            cockpitCtx.stroke();
            cockpitCtx.setLineDash([]);
        }

        // Draw Active Route
        const routeCoords = liveVehicleData.route_coordinates;
        if (routeCoords && routeCoords.length > 1) {
            const routePts = routeCoords.map(pt => worldToScreen(pt.x, pt.y));

            // Outer Neon Glow
            cockpitCtx.beginPath();
            cockpitCtx.moveTo(routePts[0].x, routePts[0].y);
            for (let i = 1; i < routePts.length; i++) {
                cockpitCtx.lineTo(routePts[i].x, routePts[i].y);
            }
            cockpitCtx.strokeStyle = isRerouted ? "rgba(0, 242, 254, 0.35)" : "rgba(16, 185, 129, 0.3)";
            cockpitCtx.lineWidth = 9 * gtaZoom;
            cockpitCtx.lineCap = "round";
            cockpitCtx.lineJoin = "round";
            cockpitCtx.stroke();

            // Inner Vibrant Core Line
            cockpitCtx.beginPath();
            cockpitCtx.moveTo(routePts[0].x, routePts[0].y);
            for (let i = 1; i < routePts.length; i++) {
                cockpitCtx.lineTo(routePts[i].x, routePts[i].y);
            }
            cockpitCtx.strokeStyle = isRerouted ? "#00f2fe" : "#10b981";
            cockpitCtx.lineWidth = 4 * gtaZoom;
            cockpitCtx.stroke();

            // Traveling Chevrons / Pulsing Light Dot on Route
            const pulseT = (animTime * 1.5) % 1.0;
            const ptIdx = Math.min(routePts.length - 2, Math.floor(pulseT * (routePts.length - 1)));
            if (ptIdx >= 0 && routePts[ptIdx] && routePts[ptIdx + 1]) {
                const subT = (pulseT * (routePts.length - 1)) - ptIdx;
                const dotX = routePts[ptIdx].x + (routePts[ptIdx + 1].x - routePts[ptIdx].x) * subT;
                const dotY = routePts[ptIdx].y + (routePts[ptIdx + 1].y - routePts[ptIdx].y) * subT;

                cockpitCtx.beginPath();
                cockpitCtx.arc(dotX, dotY, 4 * gtaZoom, 0, Math.PI * 2);
                cockpitCtx.fillStyle = "#ffffff";
                cockpitCtx.shadowColor = isRerouted ? "#00f2fe" : "#10b981";
                cockpitCtx.shadowBlur = 10;
                cockpitCtx.fill();
                cockpitCtx.shadowBlur = 0;
            }
        }
    }

    // 4. Incident / Accident Hazard Beacon on Map
    if (liveVehicleData && liveVehicleData.incident && liveVehicleData.incident.active) {
        const inc = liveVehicleData.incident;
        const incPos = worldToScreen(inc.x || 380, inc.y || 212);

        // Flashing hazard rings
        const flashRate = (Math.sin(animTime * 6) + 1) / 2;
        cockpitCtx.beginPath();
        cockpitCtx.arc(incPos.x, incPos.y, (18 + 10 * flashRate) * gtaZoom, 0, Math.PI * 2);
        cockpitCtx.strokeStyle = `rgba(239, 68, 68, ${0.8 - flashRate * 0.5})`;
        cockpitCtx.lineWidth = 2.5 * gtaZoom;
        cockpitCtx.stroke();

        // Inner solid warning icon
        cockpitCtx.beginPath();
        cockpitCtx.arc(incPos.x, incPos.y, 8 * gtaZoom, 0, Math.PI * 2);
        cockpitCtx.fillStyle = "#ef4444";
        cockpitCtx.fill();

        // Hazard Tag
        cockpitCtx.font = `bold ${Math.max(9, 10 * gtaZoom)}px 'JetBrains Mono', monospace`;
        cockpitCtx.fillStyle = "#fca5a5";
        cockpitCtx.textAlign = "center";
        cockpitCtx.fillText(`⚠ COLLISION (${inc.road})`, incPos.x, incPos.y - 18 * gtaZoom);
    }

    // 5. Surrounding SUMO Vehicles
    if (liveVehicleData && liveVehicleData.surrounding_vehicles) {
        liveVehicleData.surrounding_vehicles.forEach(sc => {
            const scPos = (typeof sc.x === "number" && typeof sc.y === "number")
                ? worldToScreen(sc.x, sc.y)
                : { x: cx + (sc.rel_x || 0) * gtaZoom, y: cy - (sc.rel_y || 0) * gtaZoom };

            drawSurroundingGtaCar(scPos.x, scPos.y, sc.angle || 90, sc, gtaZoom);
        });
    }

    // 6. Ego Vehicle (Player's Micro Car) Pinned at (cx, cy)
    drawEgoGtaCar(cx, cy, carLerp.angle, currentSpeed, isRerouted, gtaZoom);

    // 7. Tactical HUD Overlays (Compass, Speed Watermark, Scale)
    drawGtaHud(w, h, currentSpeed, carLerp.angle, gtaZoom);
}

// Draw Ego Vehicle in GTA Mode with dual headlight beams and lidar reticle
function drawEgoGtaCar(x, y, angleDeg, speed, isRerouted, zoom) {
    cockpitCtx.save();
    cockpitCtx.translate(x, y);

    // SUMO angle: 0 North, 90 East, 180 South, 270 West
    // In canvas, 0 is right, 90 is down. When drawing car pointing UP:
    // angleDeg = 0 (North) -> canvas angle 0 (points UP)
    const rotRad = (angleDeg * Math.PI) / 180;
    cockpitCtx.rotate(rotRad);

    const carW = 16 * zoom;
    const carH = 34 * zoom;

    // 1. Dual Forward Headlight Light Cones
    const beamLength = 110 * zoom;
    const beamSpread = 32 * zoom;

    const gradBeam = cockpitCtx.createLinearGradient(0, -carH / 2, 0, -carH / 2 - beamLength);
    gradBeam.addColorStop(0, "rgba(255, 255, 220, 0.35)");
    gradBeam.addColorStop(0.5, "rgba(255, 255, 240, 0.15)");
    gradBeam.addColorStop(1, "rgba(255, 255, 255, 0)");

    cockpitCtx.beginPath();
    cockpitCtx.moveTo(-carW * 0.45, -carH / 2);
    cockpitCtx.lineTo(-beamSpread, -carH / 2 - beamLength);
    cockpitCtx.lineTo(beamSpread, -carH / 2 - beamLength);
    cockpitCtx.lineTo(carW * 0.45, -carH / 2);
    cockpitCtx.closePath();
    cockpitCtx.fillStyle = gradBeam;
    cockpitCtx.fill();

    // 2. Holographic Autonomous Range Rings
    cockpitCtx.beginPath();
    cockpitCtx.arc(0, 0, 36 * zoom, 0, Math.PI * 2);
    cockpitCtx.strokeStyle = isRerouted ? "rgba(0, 242, 254, 0.28)" : "rgba(16, 185, 129, 0.25)";
    cockpitCtx.lineWidth = 1.2;
    cockpitCtx.setLineDash([4 * zoom, 4 * zoom]);
    cockpitCtx.stroke();
    cockpitCtx.setLineDash([]);

    // 3. Ground Drop Shadow
    cockpitCtx.beginPath();
    cockpitCtx.ellipse(0, 3 * zoom, carW * 0.65, carH * 0.55, 0, 0, Math.PI * 2);
    cockpitCtx.fillStyle = "rgba(0, 0, 0, 0.6)";
    cockpitCtx.fill();

    // 4. Car Chassis Body
    cockpitCtx.beginPath();
    roundRectPath(cockpitCtx, -carW / 2, -carH / 2, carW, carH, 4 * zoom);
    cockpitCtx.fillStyle = isRerouted ? "#0284c7" : "#0f766e";
    cockpitCtx.fill();
    cockpitCtx.strokeStyle = isRerouted ? "#00f2fe" : "#10b981";
    cockpitCtx.lineWidth = 2 * zoom;
    cockpitCtx.stroke();

    // 5. Roof & Windshields
    cockpitCtx.beginPath();
    roundRectPath(cockpitCtx, -carW / 2 + 2.5 * zoom, -carH / 2 + 6 * zoom, carW - 5 * zoom, carH - 12 * zoom, 2 * zoom);
    cockpitCtx.fillStyle = "#070d18";
    cockpitCtx.fill();

    // Roof LiDAR Pod
    cockpitCtx.beginPath();
    cockpitCtx.arc(0, -1 * zoom, 2.8 * zoom, 0, Math.PI * 2);
    cockpitCtx.fillStyle = isRerouted ? "#00f2fe" : "#10b981";
    cockpitCtx.fill();

    // 6. Dual Front Headlights
    cockpitCtx.fillStyle = "#fffbeb";
    cockpitCtx.fillRect(-carW / 2 + 2 * zoom, -carH / 2, 3.5 * zoom, 2 * zoom);
    cockpitCtx.fillRect(carW / 2 - 5.5 * zoom, -carH / 2, 3.5 * zoom, 2 * zoom);

    // 7. Rear Brake Lights (brighter if stopped or slowing)
    cockpitCtx.fillStyle = speed < 3.0 ? "#ef4444" : "#dc2626";
    cockpitCtx.shadowColor = "#ef4444";
    cockpitCtx.shadowBlur = speed < 3.0 ? 8 : 4;
    cockpitCtx.fillRect(-carW / 2 + 2 * zoom, carH / 2 - 2 * zoom, 3.5 * zoom, 2 * zoom);
    cockpitCtx.fillRect(carW / 2 - 5.5 * zoom, carH / 2 - 2 * zoom, 3.5 * zoom, 2 * zoom);
    cockpitCtx.shadowBlur = 0;

    cockpitCtx.restore();

    // Overhead HUD Tag for Ego Vehicle
    cockpitCtx.save();
    cockpitCtx.translate(x, y - carH * 0.85);
    cockpitCtx.font = `bold ${Math.max(10, 11 * zoom)}px 'JetBrains Mono', monospace`;
    cockpitCtx.textAlign = "center";
    
    // Tag background pill
    const tagText = `${currentVehicleId.toUpperCase()} • ${Math.round(speed)} km/h`;
    const textW = cockpitCtx.measureText(tagText).width + 12;
    cockpitCtx.fillStyle = "rgba(7, 13, 24, 0.85)";
    cockpitCtx.strokeStyle = isRerouted ? "rgba(0, 242, 254, 0.7)" : "rgba(16, 185, 129, 0.7)";
    cockpitCtx.lineWidth = 1;
    roundRectPath(cockpitCtx, -textW / 2, -14, textW, 16, 4);
    cockpitCtx.fill();
    cockpitCtx.stroke();

    cockpitCtx.fillStyle = isRerouted ? "#00f2fe" : "#10b981";
    cockpitCtx.fillText(tagText, 0, -2);
    cockpitCtx.restore();
}

// Draw Surrounding Vehicle in GTA Mode
function drawSurroundingGtaCar(x, y, angleDeg, sc, zoom) {
    cockpitCtx.save();
    cockpitCtx.translate(x, y);

    const rotRad = (angleDeg * Math.PI) / 180;
    cockpitCtx.rotate(rotRad);

    const carW = 14 * zoom;
    const carH = 28 * zoom;

    // Body Color based on state
    let bodyColor = "#334155";
    let strokeColor = "#64748b";

    if (sc.is_accident) {
        bodyColor = "#7f1d1d";
        strokeColor = "#ef4444";
    } else if (sc.is_emergency) {
        const flash = (animTime * 8) % 2 > 1;
        bodyColor = flash ? "#1e3a8a" : "#7f1d1d";
        strokeColor = flash ? "#38bdf8" : "#ef4444";
    } else if (sc.is_rerouted) {
        bodyColor = "#0369a1";
        strokeColor = "#00f2fe";
    }

    // Chassis
    cockpitCtx.beginPath();
    roundRectPath(cockpitCtx, -carW / 2, -carH / 2, carW, carH, 3 * zoom);
    cockpitCtx.fillStyle = bodyColor;
    cockpitCtx.fill();
    cockpitCtx.strokeStyle = strokeColor;
    cockpitCtx.lineWidth = 1.5 * zoom;
    cockpitCtx.stroke();

    // Roof
    cockpitCtx.beginPath();
    roundRectPath(cockpitCtx, -carW / 2 + 2 * zoom, -carH / 2 + 5 * zoom, carW - 4 * zoom, carH - 10 * zoom, 2 * zoom);
    cockpitCtx.fillStyle = "#0c1322";
    cockpitCtx.fill();

    // Headlights
    cockpitCtx.fillStyle = "rgba(255, 255, 220, 0.7)";
    cockpitCtx.fillRect(-carW / 2 + 1.5 * zoom, -carH / 2, 2.5 * zoom, 1.5 * zoom);
    cockpitCtx.fillRect(carW / 2 - 4 * zoom, -carH / 2, 2.5 * zoom, 1.5 * zoom);

    // Taillights
    cockpitCtx.fillStyle = "#b91c1c";
    cockpitCtx.fillRect(-carW / 2 + 1.5 * zoom, carH / 2 - 1.5 * zoom, 2.5 * zoom, 1.5 * zoom);
    cockpitCtx.fillRect(carW / 2 - 4 * zoom, carH / 2 - 1.5 * zoom, 2.5 * zoom, 1.5 * zoom);

    cockpitCtx.restore();

    // Label above car
    cockpitCtx.save();
    cockpitCtx.translate(x, y - carH * 0.75);
    cockpitCtx.font = `${Math.max(8, 9 * zoom)}px 'JetBrains Mono', monospace`;
    cockpitCtx.textAlign = "center";
    cockpitCtx.fillStyle = sc.is_accident ? "#fca5a5" : "#94a3b8";
    cockpitCtx.fillText(`${sc.id} (${Math.round(sc.speed_kmh || 0)}k)`, 0, -2);
    cockpitCtx.restore();
}

// GTA HUD Overlays (Compass, Speed Watermark, Radar)
function drawGtaHud(w, h, speed, headingDeg, zoom) {
    // 1. Compass Widget (Top-Right of Canvas)
    const compassX = w - 45;
    const compassY = 45;
    const compassR = 22;

    cockpitCtx.save();
    cockpitCtx.translate(compassX, compassY);

    // Background circle
    cockpitCtx.beginPath();
    cockpitCtx.arc(0, 0, compassR, 0, Math.PI * 2);
    cockpitCtx.fillStyle = "rgba(7, 13, 24, 0.75)";
    cockpitCtx.strokeStyle = "rgba(56, 189, 248, 0.35)";
    cockpitCtx.lineWidth = 1.5;
    cockpitCtx.fill();
    cockpitCtx.stroke();

    // North Needle
    cockpitCtx.beginPath();
    cockpitCtx.moveTo(0, -compassR + 4);
    cockpitCtx.lineTo(-4, 0);
    cockpitCtx.lineTo(4, 0);
    cockpitCtx.closePath();
    cockpitCtx.fillStyle = "#ef4444";
    cockpitCtx.fill();

    // South Needle
    cockpitCtx.beginPath();
    cockpitCtx.moveTo(0, compassR - 4);
    cockpitCtx.lineTo(-4, 0);
    cockpitCtx.lineTo(4, 0);
    cockpitCtx.closePath();
    cockpitCtx.fillStyle = "#94a3b8";
    cockpitCtx.fill();

    // Heading 'N' mark
    cockpitCtx.font = "bold 9px 'JetBrains Mono', monospace";
    cockpitCtx.fillStyle = "#ffffff";
    cockpitCtx.textAlign = "center";
    cockpitCtx.fillText("N", 0, -compassR - 4);

    cockpitCtx.restore();

    // 2. Telemetry Overlay (Bottom-Left)
    cockpitCtx.save();
    cockpitCtx.font = "10px 'JetBrains Mono', monospace";
    cockpitCtx.fillStyle = "rgba(148, 163, 184, 0.8)";
    cockpitCtx.fillText(`ZOOM ${zoom.toFixed(1)}x • HEADING ${Math.round(headingDeg)}°`, 20, h - 20);
    cockpitCtx.fillText(`GPS X:${carLerp.x.toFixed(1)} Y:${carLerp.y.toFixed(1)}`, 20, h - 35);
    cockpitCtx.restore();
}

// ----------------------------------------------------------------------
// PERSPECTIVE 3D, FRONT & TOP CAMERA MODES (Preserved Fallbacks)
// ----------------------------------------------------------------------
function drawPerspectiveRoad(w, h, speed, isRerouted, currentLane) {
    const horizonY = h * 0.28;
    const roadTopW = w * 0.22;
    const roadBottomW = w * 0.85;

    cockpitCtx.beginPath();
    cockpitCtx.moveTo(w / 2 - roadTopW / 2, horizonY);
    cockpitCtx.lineTo(w / 2 + roadTopW / 2, horizonY);
    cockpitCtx.lineTo(w / 2 + roadBottomW / 2, h);
    cockpitCtx.lineTo(w / 2 - roadBottomW / 2, h);
    cockpitCtx.closePath();
    cockpitCtx.fillStyle = isRerouted ? "#111d2e" : "#131b26";
    cockpitCtx.fill();

    cockpitCtx.strokeStyle = isRerouted ? "rgba(0, 242, 254, 0.4)" : "rgba(56, 189, 248, 0.3)";
    cockpitCtx.lineWidth = 3;
    cockpitCtx.stroke();

    const numLanes = 3;
    for (let laneIdx = 1; laneIdx < numLanes; laneIdx++) {
        const factor = laneIdx / numLanes;
        const topX = (w / 2 - roadTopW / 2) + roadTopW * factor;
        const botX = (w / 2 - roadBottomW / 2) + roadBottomW * factor;

        cockpitCtx.save();
        cockpitCtx.beginPath();
        cockpitCtx.moveTo(topX, horizonY);
        cockpitCtx.lineTo(botX, h);
        cockpitCtx.strokeStyle = "rgba(255, 255, 255, 0.22)";
        cockpitCtx.lineWidth = 1.5;

        const dashOffset = (animTime * speed * 2) % 30;
        cockpitCtx.setLineDash([12, 14]);
        cockpitCtx.lineDashOffset = -dashOffset;
        cockpitCtx.stroke();
        cockpitCtx.restore();
    }
}

function drawFocusedCar3D(cx, cy, lane, isRerouted) {
    const carW = 38;
    const carH = 68;

    cockpitCtx.save();
    cockpitCtx.translate(cx, cy);

    cockpitCtx.beginPath();
    cockpitCtx.ellipse(0, 10, carW * 0.7, 12, 0, 0, Math.PI * 2);
    cockpitCtx.fillStyle = "rgba(0, 0, 0, 0.6)";
    cockpitCtx.fill();

    cockpitCtx.beginPath();
    roundRectPath(cockpitCtx, -carW / 2, -carH / 2, carW, carH, 8);
    cockpitCtx.fillStyle = isRerouted ? "#0284c7" : "#0f766e";
    cockpitCtx.fill();
    cockpitCtx.strokeStyle = isRerouted ? "#00f2fe" : "#10b981";
    cockpitCtx.lineWidth = 2;
    cockpitCtx.stroke();

    cockpitCtx.beginPath();
    roundRectPath(cockpitCtx, -carW / 2 + 4, -carH / 2 + 12, carW - 8, carH - 24, 4);
    cockpitCtx.fillStyle = "#060b14";
    cockpitCtx.fill();

    cockpitCtx.restore();
}

function drawSurroundingCars3D(w, h, currentSpeed) {
    const surroundings = liveVehicleData ? liveVehicleData.surrounding_vehicles : [];
    if (!surroundings) return;

    surroundings.forEach((sc) => {
        const relY = (sc.rel_x || 0) * 1.5;
        const laneOffset = ((sc.lane || 2) - 2) * 55;
        const screenY = (h * 0.72) - relY;
        const screenX = (w / 2) + laneOffset;

        if (screenY > h * 0.3 && screenY < h * 0.95) {
            cockpitCtx.save();
            cockpitCtx.translate(screenX, screenY);
            roundRectPath(cockpitCtx, -14, -24, 28, 48, 5);
            cockpitCtx.fillStyle = "#334155";
            cockpitCtx.fill();
            cockpitCtx.strokeStyle = "rgba(255, 255, 255, 0.4)";
            cockpitCtx.stroke();
            cockpitCtx.restore();
        }
    });
}

function drawTopDownRoad(w, h, speed, isRerouted, currentLane) {
    cockpitCtx.fillStyle = "#0c1524";
    cockpitCtx.fillRect(0, 0, w, h);

    const roadH = 140;
    const roadY = h / 2 - roadH / 2;

    cockpitCtx.fillStyle = "#162032";
    cockpitCtx.fillRect(0, roadY, w, roadH);

    const laneH = roadH / 3;
    for (let l = 1; l < 3; l++) {
        cockpitCtx.save();
        cockpitCtx.beginPath();
        cockpitCtx.moveTo(0, roadY + l * laneH);
        cockpitCtx.lineTo(w, roadY + l * laneH);
        cockpitCtx.strokeStyle = "rgba(255, 255, 255, 0.2)";
        cockpitCtx.lineWidth = 2;
        cockpitCtx.setLineDash([10, 10]);
        cockpitCtx.lineDashOffset = -(animTime * speed * 2) % 20;
        cockpitCtx.stroke();
        cockpitCtx.restore();
    }

    const targetY = roadY + (currentLane - 0.5) * laneH;
    drawFocusedCar3D(w * 0.4, targetY, currentLane, isRerouted);
}

function drawFrontViewRoad(w, h, speed, isRerouted) {
    drawPerspectiveRoad(w, h, speed, isRerouted, 2);
    cockpitCtx.fillStyle = "#060b14";
    cockpitCtx.beginPath();
    cockpitCtx.moveTo(0, h);
    cockpitCtx.lineTo(w * 0.2, h * 0.85);
    cockpitCtx.lineTo(w * 0.8, h * 0.85);
    cockpitCtx.lineTo(w, h);
    cockpitCtx.closePath();
    cockpitCtx.fill();
    cockpitCtx.strokeStyle = "rgba(0, 242, 254, 0.3)";
    cockpitCtx.stroke();
}

function roundRectPath(ctx, x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
}

// ----------------------------------------------------------------------
// MINI-MAP ENGINE
// ----------------------------------------------------------------------
function renderMiniMap() {
    miniMapCtx.clearRect(0, 0, miniMapCanvas.width, miniMapCanvas.height);

    const w = miniMapCanvas.width;
    const h = miniMapCanvas.height;

    // Grid
    miniMapCtx.strokeStyle = "rgba(56, 189, 248, 0.05)";
    for (let x = 0; x < w; x += 30) {
        miniMapCtx.beginPath(); miniMapCtx.moveTo(x, 0); miniMapCtx.lineTo(x, h); miniMapCtx.stroke();
    }
    for (let y = 0; y < h; y += 30) {
        miniMapCtx.beginPath(); miniMapCtx.moveTo(0, y); miniMapCtx.lineTo(w, y); miniMapCtx.stroke();
    }

    // Central Shortest Path
    miniMapCtx.beginPath();
    miniMapCtx.moveTo(25, h * 0.52);
    miniMapCtx.lineTo(w - 25, h * 0.52);
    miniMapCtx.strokeStyle = "rgba(245, 158, 11, 0.4)";
    miniMapCtx.lineWidth = 6;
    miniMapCtx.stroke();

    // North Tech Bypass
    miniMapCtx.beginPath();
    miniMapCtx.moveTo(25, h * 0.52);
    miniMapCtx.quadraticCurveTo(w * 0.5, h * 0.12, w - 25, h * 0.52);
    miniMapCtx.strokeStyle = "rgba(0, 242, 254, 0.7)";
    miniMapCtx.lineWidth = 6;
    miniMapCtx.stroke();

    // Vehicle Marker
    const v = liveVehicleData ? liveVehicleData.vehicle : null;
    const prog = v ? (v.route_progress_percent / 100) : 0.45;
    const isRerouted = v ? v.is_rerouted : false;

    let markerX = 25 + (w - 50) * prog;
    let markerY = isRerouted ? (h * 0.52 - Math.sin(prog * Math.PI) * (h * 0.38)) : (h * 0.52);

    // Pulse
    const pulse = (Math.sin(Date.now() / 200) + 1) / 2;
    miniMapCtx.beginPath();
    miniMapCtx.arc(markerX, markerY, 7 + 5 * pulse, 0, Math.PI * 2);
    miniMapCtx.strokeStyle = `rgba(0, 242, 254, ${0.9 - pulse * 0.5})`;
    miniMapCtx.lineWidth = 2;
    miniMapCtx.stroke();

    // Dot
    miniMapCtx.beginPath();
    miniMapCtx.arc(markerX, markerY, 4.5, 0, Math.PI * 2);
    miniMapCtx.fillStyle = isRerouted ? "#00f2fe" : "#10b981";
    miniMapCtx.fill();
    miniMapCtx.strokeStyle = "#fff";
    miniMapCtx.lineWidth = 1.5;
    miniMapCtx.stroke();
}
setInterval(renderMiniMap, 150);

// ----------------------------------------------------------------------
// CAMERA MODE BUTTONS & GTA ZOOM CONTROLS
// ----------------------------------------------------------------------
document.querySelectorAll(".cam-mode-btn").forEach(btn => {
    btn.addEventListener("click", () => {
        document.querySelectorAll(".cam-mode-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        cameraMode = btn.dataset.mode;
    });
});

const btnGtaZoomIn = document.getElementById("btnGtaZoomIn");
const btnGtaZoomOut = document.getElementById("btnGtaZoomOut");
const btnGtaCenter = document.getElementById("btnGtaCenter");

if (btnGtaZoomIn) {
    btnGtaZoomIn.addEventListener("click", () => {
        gtaZoom = Math.min(3.5, gtaZoom + 0.3);
    });
}
if (btnGtaZoomOut) {
    btnGtaZoomOut.addEventListener("click", () => {
        gtaZoom = Math.max(0.6, gtaZoom - 0.3);
    });
}
if (btnGtaCenter) {
    btnGtaCenter.addEventListener("click", () => {
        gtaZoom = 1.6;
    });
}

// ----------------------------------------------------------------------
// SYNCHRONIZED TOP SIMULATION & SCENARIO CONTROLS
// ----------------------------------------------------------------------
const btnStartSim = document.getElementById("btnStartSim");
const btnStopSim = document.getElementById("btnStopSim");
const btnResetAll = document.getElementById("btnResetAll");
const btnTriggerAccident = document.getElementById("btnTriggerAccident");
const btnApplyAI = document.getElementById("btnApplyAI");
const btnTriggerEmergency = document.getElementById("btnTriggerEmergency");

if (btnStartSim) {
    btnStartSim.addEventListener("click", async () => {
        try {
            btnStartSim.textContent = "Connecting...";
            const res = await fetch(`${API_URL}/simulation/start?gui=true&delay=50`, { method: "POST" });
            const d = await res.json();
            btnStartSim.textContent = "● RUNNING";
            btnStartSim.style.background = "rgba(16, 185, 129, 0.25)";
            showVehicleToast({
                id: "notif_sim_start",
                type: "bypass",
                severity: "SIMULATION SYNCHRONIZED",
                icon: "▶",
                title: "SUMO TRACI SIMULATION ACTIVE",
                message: "Micro vehicle intelligence connected to live fleet orchestration stream.",
                action: "Tracking active autonomous vehicles"
            });
            await loadVehicleList();
            pollVehicleState();
        } catch (e) {
            btnStartSim.textContent = "▶ Start Sim";
        }
    });
}

if (btnStopSim) {
    btnStopSim.addEventListener("click", async () => {
        try {
            await fetch(`${API_URL}/simulation/stop`, { method: "POST" });
            if (btnStartSim) {
                btnStartSim.textContent = "▶ Start Sim";
                btnStartSim.style.background = "";
            }
            showVehicleToast({
                id: "notif_sim_stop",
                type: "congestion",
                severity: "SIMULATION PAUSED",
                icon: "⏹",
                title: "SIMULATION STEP PAUSED",
                message: "Network state held in static telemetry lock.",
                action: "Resume anytime"
            });
        } catch (e) { }
    });
}

if (btnResetAll) {
    btnResetAll.addEventListener("click", async () => {
        try {
            await fetch(`${API_URL}/simulation/reset`, { method: "POST" });
            if (btnStartSim) {
                btnStartSim.textContent = "▶ Start Sim";
                btnStartSim.style.background = "";
            }
            seenNotificationKeys.clear();
            hasInitializedCarPos = false;
            showVehicleToast({
                id: "notif_sim_reset",
                type: "congestion",
                severity: "SYSTEM RESET",
                icon: "↺",
                title: "EQUILIBRIUM RESTORED",
                message: "Accidents cleared, traffic reset to nominal corridor routing.",
                action: "Ready for scenario injection"
            });
            await loadVehicleList();
            pollVehicleState();
        } catch (e) { }
    });
}

if (btnTriggerAccident) {
    btnTriggerAccident.addEventListener("click", async () => {
        try {
            await fetch(`${API_URL}/incident/accident`, { method: "POST" });
            pollVehicleState();
        } catch (e) { }
    });
}

if (btnApplyAI) {
    btnApplyAI.addEventListener("click", async () => {
        try {
            await fetch(`${API_URL}/decision/apply`, { method: "POST" });
            pollVehicleState();
        } catch (e) { }
    });
}

if (btnTriggerEmergency) {
    btnTriggerEmergency.addEventListener("click", async () => {
        try {
            await fetch(`${API_URL}/incident/emergency`, { method: "POST" });
            pollVehicleState();
        } catch (e) { }
    });
}

// ----------------------------------------------------------------------
// DETERMINISTIC DEMO SCENARIO RUNNER
// ----------------------------------------------------------------------
const btnStartDemo = document.getElementById("btnStartDemo");
const btnPauseDemo = document.getElementById("btnPauseDemo");
const btnResetDemo = document.getElementById("btnResetDemo");
const demoSteps = document.querySelectorAll("#demoStepper .demo-step");

function setDemoStep(step) {
    demoStep = step;
    demoSteps.forEach(el => {
        const s = parseInt(el.dataset.step);
        if (s === step) el.classList.add("active");
        else el.classList.remove("active");
    });
}

async function runDemoLifecycle() {
    if (!isDemoRunning) return;

    if (demoStep === 1) {
        setDemoStep(1);
        demoTimer = setTimeout(() => { demoStep = 2; runDemoLifecycle(); }, 3500);
    } else if (demoStep === 2) {
        setDemoStep(2);
        try { await fetch(`${API_URL}/incident/accident`, { method: "POST" }); } catch (e) { }
        demoTimer = setTimeout(() => { demoStep = 3; runDemoLifecycle(); }, 4000);
    } else if (demoStep === 3) {
        setDemoStep(3);
        demoTimer = setTimeout(() => { demoStep = 4; runDemoLifecycle(); }, 3500);
    } else if (demoStep === 4) {
        setDemoStep(4);
        demoTimer = setTimeout(() => { demoStep = 5; runDemoLifecycle(); }, 3500);
    } else if (demoStep === 5) {
        setDemoStep(5);
        demoTimer = setTimeout(() => { demoStep = 6; runDemoLifecycle(); }, 3500);
    } else if (demoStep === 6) {
        setDemoStep(6);
        try { await fetch(`${API_URL}/decision/apply`, { method: "POST" }); } catch (e) { }
        demoTimer = setTimeout(() => { demoStep = 7; runDemoLifecycle(); }, 4500);
    } else if (demoStep === 7) {
        setDemoStep(7);
        try { await fetch(`${API_URL}/incident/emergency`, { method: "POST" }); } catch (e) { }
        demoTimer = setTimeout(() => { demoStep = 8; runDemoLifecycle(); }, 4500);
    } else if (demoStep === 8) {
        setDemoStep(8);
        isDemoRunning = false;
        if (btnStartDemo) btnStartDemo.textContent = "▶ Replay Scenario";
    }
}

if (btnStartDemo) {
    btnStartDemo.addEventListener("click", () => {
        isDemoRunning = true;
        btnStartDemo.textContent = "▶ Running...";
        runDemoLifecycle();
    });
}

if (btnPauseDemo) {
    btnPauseDemo.addEventListener("click", () => {
        isDemoRunning = false;
        if (demoTimer) clearTimeout(demoTimer);
        btnStartDemo.textContent = "▶ Resume Scenario";
    });
}

if (btnResetDemo) {
    btnResetDemo.addEventListener("click", async () => {
        isDemoRunning = false;
        if (demoTimer) clearTimeout(demoTimer);
        setDemoStep(1);
        btnStartDemo.textContent = "▶ Run Vehicle Scenario";
        try {
            await fetch(`${API_URL}/simulation/reset`, { method: "POST" });
        } catch (e) { }
        pollVehicleState();
    });
}

// Timeline Category Filter Listeners
document.querySelectorAll(".filter-btn").forEach(btn => {
    btn.addEventListener("click", () => {
        document.querySelectorAll(".filter-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        const filter = btn.dataset.filter;
        const rows = document.querySelectorAll("#historyTableBody tr");
        rows.forEach(r => {
            if (filter === "ALL" || r.innerText.includes(filter)) {
                r.style.display = "";
            } else {
                r.style.display = "none";
            }
        });
    });
});

// Initialization
loadNetwork();
loadVehicleList();
pollVehicleState();
setInterval(pollVehicleState, 350);
setInterval(loadVehicleList, 4000);
requestAnimationFrame(renderCockpitFrame);

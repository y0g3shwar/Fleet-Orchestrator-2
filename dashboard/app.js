const API_URL = "http://127.0.0.1:8000";

const canvas = document.getElementById("trafficCanvas");
const ctx = canvas.getContext("2d");

let roads = [];
let networkLoaded = false;
let currentVehicles = [];
let currentIncident = null;
let currentPathCongestion = null;

// Network bounds (Complex Metropolitan Arterial Network: 50 to 780 x, 80 to 520 y)
let minX = 50, maxX = 780;
let minY = 80, maxY = 520;

// Camera state
let camera = {
    x: 0,
    y: 0,
    zoom: 1.0,
    isDragging: false,
    dragStart: { x: 0, y: 0 }
};

// Cached DOM Elements for high-performance zero-lag updates
const elStatStep = document.getElementById("statStep");
const elStatVehicles = document.getElementById("statVehicles");
const elStatStopped = document.getElementById("statStopped");
const elStatSpeed = document.getElementById("statSpeed");
const elStatCongestion = document.getElementById("statCongestion");
const elCongestionSub = document.getElementById("congestionSub");
const elStatInterventionRate = document.getElementById("statInterventionRate");
const elStatIntervened = document.getElementById("statIntervened");
const elStatUnchanged = document.getElementById("statUnchanged");
const elValPotentiallyAffected = document.getElementById("valPotentiallyAffected");
const elValActuallyCoordinated = document.getElementById("valActuallyCoordinated");
const elValUnchanged = document.getElementById("valUnchanged");
const elValInterventionRatio = document.getElementById("valInterventionRatio");
const elRateBadge = document.getElementById("rateBadge");
const elCounterfactualBody = document.getElementById("counterfactualBody");
const elDecisionRationale = document.getElementById("decisionRationale");
const elInfluenceBody = document.getElementById("influenceBody");
const elRippleStatus = document.getElementById("rippleStatus");
const elCascadeNodes = document.querySelectorAll(".cascade-node");
const elIncidentNotice = document.getElementById("incidentNotice");
const elNoticeText = document.getElementById("noticeText");
const elConnStatus = document.getElementById("connStatus");
const elSimStatus = document.getElementById("simStatus");
const elMlMae = document.getElementById("mlMae");
const elMlRmse = document.getElementById("mlRmse");
const elMlR2 = document.getElementById("mlR2");
const elCompDelay = document.getElementById("compDelay");
const elCompSpeed = document.getElementById("compSpeed");
const elCompQueue = document.getElementById("compQueue");

// Path congestion elements
const elP1Speed = document.getElementById("p1Speed");
const elP1Queue = document.getElementById("p1Queue");
const elP1Status = document.getElementById("p1Status");
const elP2Speed = document.getElementById("p2Speed");
const elP2Queue = document.getElementById("p2Queue");
const elP2Status = document.getElementById("p2Status");
const elPathShortest = document.querySelector(".path-shortest");

// Selected Vehicle & Floating Micro HUD Elements
let selectedVehicleId = "V032";
let microWindowOpen = true;

const elMicroCockpitWindow = document.getElementById("microCockpitWindow");
const elMicroBody = document.getElementById("microBody");
const elMicroVehId = document.getElementById("microVehId");
const elMicroVehStatus = document.getElementById("microVehStatus");
const elMicroOpenFull = document.getElementById("microOpenFull");
const elMicroMinimizeBtn = document.getElementById("microMinimizeBtn");
const elMicroCloseBtn = document.getElementById("microCloseBtn");
const elMicroLaunchBtn = document.getElementById("microLaunchBtn");
const elBtnToggleMicroWindow = document.getElementById("btnToggleMicroWindow");
const navFullCockpitLink = document.getElementById("navFullCockpitLink");

const elHudSpeed = document.getElementById("hudSpeed");
const elHudLane = document.getElementById("hudLane");
const elHudInfluence = document.getElementById("hudInfluence");
const elMicroRoad = document.getElementById("microRoad");
const elMicroDelta = document.getElementById("microDelta");
const elMicroCongestion = document.getElementById("microCongestion");
const elMicroIntervention = document.getElementById("microIntervention");
const elMicroActionBadge = document.getElementById("microActionBadge");
const elMicroActionTitle = document.getElementById("microActionTitle");
const elMicroActionDesc = document.getElementById("microActionDesc");
const elMicroPrevRoute = document.getElementById("microPrevRoute");
const elMicroActiveRoute = document.getElementById("microActiveRoute");

const microHudCanvas = document.getElementById("microHudCanvas");
const microHudCtx = microHudCanvas ? microHudCanvas.getContext("2d") : null;
let hudRoadOffset = 0;

function formatDisplayId(id) {
    if (!id) return "V032";
    if (id.startsWith("veh_")) {
        const num = id.replace("veh_", "");
        return `V${num.padStart(3, "0")}`;
    }
    return id.toUpperCase();
}

function matchesVehId(id1, id2) {
    if (!id1 || !id2) return false;
    const s1 = id1.toLowerCase();
    const s2 = id2.toLowerCase();
    if (s1 === s2) return true;
    const n1 = s1.replace(/^(veh_|v)/, "");
    const n2 = s2.replace(/^(veh_|v)/, "");
    return n1.padStart(3, "0") === n2.padStart(3, "0");
}

function resizeCanvas() {
    const rect = canvas.parentElement.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = rect.height;
}
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

// Load road network from backend
async function loadNetwork() {
    try {
        const response = await fetch(`${API_URL}/network`);
        const data = await response.json();
        roads = data.roads || [];

        minX = Infinity; maxX = -Infinity;
        minY = Infinity; maxY = -Infinity;

        for (const road of roads) {
            for (const pt of road.shape) {
                minX = Math.min(minX, pt.x);
                maxX = Math.max(maxX, pt.x);
                minY = Math.min(minY, pt.y);
                maxY = Math.max(maxY, pt.y);
            }
        }

        if (maxX - minX < 10) { minX = 50; maxX = 780; minY = 80; maxY = 520; }

        networkLoaded = true;
        console.log(`Complex city network loaded: ${roads.length} arterials. Bounds: [${minX}, ${minY}] to [${maxX}, ${maxY}]`);
        resetCamera();
    } catch (error) {
        console.error("Network loading failed:", error);
    }
}

function resetCamera() {
    camera.zoom = 1.0;
    camera.x = 0;
    camera.y = 0;
}

// Convert SUMO meter coords to canvas screen coordinates
function toScreen(point) {
    const padding = 55;
    const rangeX = Math.max(maxX - minX, 1);
    const rangeY = Math.max(maxY - minY, 1);

    const baseScale = Math.min(
        (canvas.width - padding * 2) / rangeX,
        (canvas.height - padding * 2) / rangeY
    );

    const offsetX = (canvas.width - rangeX * baseScale) / 2;
    const offsetY = (canvas.height - rangeY * baseScale) / 2;

    const normX = (point.x - minX) * baseScale + offsetX;
    const normY = canvas.height - ((point.y - minY) * baseScale + offsetY);

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;

    const screenX = (normX - cx) * camera.zoom + cx + camera.x;
    const screenY = (normY - cy) * camera.zoom + cy + camera.y;

    return { x: screenX, y: screenY };
}

// Render Road Network
function drawRoads() {
    const isIncident = (currentIncident && currentIncident.active);
    const incidentRoad = currentIncident ? currentIncident.road : null;

    // 1. Draw all arterial roads
    for (const road of roads) {
        if (!road.shape || road.shape.length < 2) continue;

        const isAccRoad = (isIncident && road.id === incidentRoad);
        const isCentralSpine = road.id.startsWith("CENTRAL");
        const isNorthBypass = road.id.startsWith("N_BYPASS");
        const isSouthBoulevard = road.id.startsWith("S_BOULEVARD");

        const first = toScreen(road.shape[0]);

        ctx.beginPath();
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < road.shape.length; i++) {
            const pt = toScreen(road.shape[i]);
            ctx.lineTo(pt.x, pt.y);
        }
        ctx.lineCap = "round";

        // Outer pavement width (wider for 3-lane Central Spine)
        const lanes = road.lanes || 2;
        const roadWidth = (lanes === 3 ? 15 : 12) * camera.zoom;
        ctx.lineWidth = roadWidth;

        if (isAccRoad) {
            ctx.strokeStyle = "rgba(239, 68, 68, 0.9)"; // Red collision road
        } else if (isCentralSpine && isIncident) {
            ctx.strokeStyle = "rgba(245, 158, 11, 0.75)"; // Congested amber
        } else if (isNorthBypass) {
            ctx.strokeStyle = "rgba(14, 165, 233, 0.45)"; // Cyan bypass
        } else if (isSouthBoulevard) {
            ctx.strokeStyle = "rgba(59, 130, 246, 0.35)"; // Blue boulevard
        } else {
            ctx.strokeStyle = "rgba(30, 41, 59, 0.85)"; // Standard dark asphalt
        }
        ctx.stroke();

        // Inner road surface with center dashed divider
        ctx.lineWidth = Math.max(1, 1.8 * camera.zoom);
        ctx.strokeStyle = isAccRoad ? "rgba(254, 202, 202, 0.85)" : "rgba(100, 116, 139, 0.45)";
        ctx.setLineDash([5 * camera.zoom, 6 * camera.zoom]);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    // 2. Draw junction nodes
    const junctionPoints = [
        { x: 50, y: 300, name: "W_ENTRY" },
        { x: 220, y: 300, name: "W_JUNCT" },
        { x: 380, y: 300, name: "CBD_WEST" },
        { x: 460, y: 300, name: "CBD_EAST" },
        { x: 620, y: 300, name: "E_JUNCT" },
        { x: 780, y: 300, name: "E_TERM" },
        { x: 220, y: 480, name: "N_WEST" },
        { x: 420, y: 520, name: "N_MID" },
        { x: 620, y: 480, name: "N_EAST" },
        { x: 220, y: 120, name: "S_WEST" },
        { x: 420, y: 80, name: "S_MID" },
        { x: 620, y: 120, name: "S_EAST" },
        { x: 50, y: 480, name: "NW_PORT" },
        { x: 780, y: 480, name: "NE_TECH" },
        { x: 50, y: 120, name: "SW_CAMPUS" },
        { x: 780, y: 120, name: "SE_LOGISTICS" }
    ];

    for (const jp of junctionPoints) {
        const pt = toScreen(jp);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 6 * camera.zoom, 0, Math.PI * 2);
        ctx.fillStyle = "#1e293b";
        ctx.fill();
        ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
    }

    // 3. Draw Landmark Labels on corridors
    drawCorridorLabels();
}

function drawCorridorLabels() {
    ctx.save();
    ctx.font = `bold ${Math.max(10, 11 * camera.zoom)}px 'JetBrains Mono', monospace`;

    const isIncident = (currentIncident && currentIncident.active);

    // Central Shortest Path Label
    const ptCentral = toScreen({ x: 420, y: 300 });
    ctx.fillStyle = isIncident ? "#f87171" : "#f59e0b";
    ctx.fillText("CENTRAL ARTERIAL SPINE (SHORTEST PATH - 730m)", ptCentral.x - 140, ptCentral.y - 12);

    // North Bypass Label
    const ptNorth = toScreen({ x: 420, y: 520 });
    ctx.fillStyle = "#00f2fe";
    ctx.fillText("NORTH TECH BYPASS (CONGESTION-FREE - 980m)", ptNorth.x - 130, ptNorth.y - 14);

    // South Boulevard Label
    const ptSouth = toScreen({ x: 420, y: 80 });
    ctx.fillStyle = "#94a3b8";
    ctx.fillText("SOUTH HARBOR PARKWAY (980m)", ptSouth.x - 85, ptSouth.y + 22);

    // Origin / Destination Landmarks
    const ptOrigin = toScreen({ x: 50, y: 300 });
    ctx.fillStyle = "#38bdf8";
    ctx.fillText("WEST ENTRY", ptOrigin.x - 30, ptOrigin.y + 24);

    const ptDest = toScreen({ x: 780, y: 300 });
    ctx.fillStyle = "#10b981";
    ctx.fillText("EAST TERMINAL", ptDest.x - 45, ptDest.y + 24);

    // Tech Hub & Port Labels
    const ptTech = toScreen({ x: 780, y: 480 });
    ctx.fillStyle = "rgba(148, 163, 184, 0.6)";
    ctx.font = `${Math.max(9, 9.5 * camera.zoom)}px 'JetBrains Mono', monospace`;
    ctx.fillText("TECH DISTRICT", ptTech.x - 35, ptTech.y + 18);

    const ptPort = toScreen({ x: 50, y: 480 });
    ctx.fillText("PORT TERMINAL", ptPort.x - 20, ptPort.y + 18);

    ctx.restore();
}

// Render Vehicles with Sleek Visuals
function drawVehicles() {
    const now = Date.now();

    for (const v of currentVehicles) {
        const pt = toScreen({ x: v.x, y: v.y });

        // Skip offscreen
        if (pt.x < -30 || pt.x > canvas.width + 30 || pt.y < -30 || pt.y > canvas.height + 30) {
            continue;
        }

        const isAccident = v.is_accident || (currentIncident && currentIncident.active && v.id === currentIncident.vehicle_id);
        const isEmergency = v.is_emergency;
        const isRerouted = v.is_rerouted;

        let radius = 5.5 * camera.zoom;
        let color = "#00f2fe"; // Connected Autonomous vehicle (Cyan)

        if (isAccident) {
            radius = 10 * camera.zoom;
            color = "#ef4444"; // Collision (Pulsing Red)

            // Animated collision shockwave ring
            const pulse = (Math.sin(now / 140) + 1) / 2;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, radius + 8 * pulse, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(239, 68, 68, ${0.85 - pulse * 0.5})`;
            ctx.lineWidth = 2.5;
            ctx.stroke();

            // Collision badge
            ctx.fillStyle = "#ef4444";
            ctx.font = `bold 11px 'JetBrains Mono', monospace`;
            ctx.fillText(`🚨 ACCIDENT: ${currentIncident ? currentIncident.road : v.road}`, pt.x + 14, pt.y - 10);

        } else if (isEmergency) {
            radius = 8.5 * camera.zoom;
            color = (now % 350 < 175) ? "#ec4899" : "#ffffff"; // Flashing siren

            ctx.beginPath();
            ctx.arc(pt.x, pt.y, radius + 6, 0, Math.PI * 2);
            ctx.strokeStyle = "rgba(236, 72, 153, 0.75)";
            ctx.lineWidth = 2;
            ctx.stroke();

            ctx.fillStyle = "#ec4899";
            ctx.font = `bold 11px 'JetBrains Mono', monospace`;
            ctx.fillText("🚑 AMBULANCE", pt.x + 14, pt.y - 8);

        } else if (isRerouted) {
            radius = 6.5 * camera.zoom;
            color = "#f59e0b"; // Rerouted fleet car (Amber)

            ctx.fillStyle = "#fbbf24";
            ctx.font = `9px 'JetBrains Mono', monospace`;
            ctx.fillText("BYPASS", pt.x + 10, pt.y - 6);
        }

        // Vehicle body circle with crisp border
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(3.5, radius), 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();

        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Speed tag if zoomed in
        if (camera.zoom > 1.2 && !isAccident) {
            ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
            ctx.font = "9px 'JetBrains Mono', monospace";
            ctx.fillText(`${v.speed}m/s`, pt.x + 9, pt.y + 4);
        }

        // Active Targeted Vehicle HUD Reticle
        const isSelected = (v.id === selectedVehicleId || matchesVehId(v.id, selectedVehicleId));
        if (isSelected) {
            const pulse = (Math.sin(now / 150) + 1) / 2;
            const rSize = Math.max(radius, 6) + 7 + pulse * 2.5;

            ctx.save();
            ctx.strokeStyle = "#00f2fe";
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, rSize, 0, Math.PI * 2);
            ctx.stroke();

            // 4 HUD Corner Brackets
            const b = rSize + 2;
            const l = 5;
            ctx.strokeStyle = "rgba(255, 255, 255, 0.95)";
            ctx.lineWidth = 1.5;
            // Top-left
            ctx.beginPath(); ctx.moveTo(pt.x - b, pt.y - b + l); ctx.lineTo(pt.x - b, pt.y - b); ctx.lineTo(pt.x - b + l, pt.y - b); ctx.stroke();
            // Top-right
            ctx.beginPath(); ctx.moveTo(pt.x + b - l, pt.y - b); ctx.lineTo(pt.x + b, pt.y - b); ctx.lineTo(pt.x + b, pt.y - b + l); ctx.stroke();
            // Bottom-left
            ctx.beginPath(); ctx.moveTo(pt.x - b, pt.y + b - l); ctx.lineTo(pt.x - b, pt.y + b); ctx.lineTo(pt.x - b + l, pt.y + b); ctx.stroke();
            // Bottom-right
            ctx.beginPath(); ctx.moveTo(pt.x + b - l, pt.y + b); ctx.lineTo(pt.x + b, pt.y + b); ctx.lineTo(pt.x + b, pt.y + b - l); ctx.stroke();

            ctx.fillStyle = "#00f2fe";
            ctx.font = "bold 9px 'JetBrains Mono', monospace";
            ctx.fillText(`⌖ ${formatDisplayId(v.id)}`, pt.x + b + 5, pt.y - 3);
            ctx.restore();
        }
    }
}

// 60FPS Smooth Rendering Loop
function renderFrame() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!networkLoaded) {
        ctx.fillStyle = "#38bdf8";
        ctx.font = "14px 'Plus Jakarta Sans', sans-serif";
        ctx.fillText("Initializing Metropolitan Arterial Topology...", 24, 36);
        requestAnimationFrame(renderFrame);
        return;
    }

    drawRoads();
    drawVehicles();
    renderMicroHud();

    requestAnimationFrame(renderFrame);
}
requestAnimationFrame(renderFrame);

// Pan, Zoom and Vehicle Selection Event Handlers
let dragDistance = 0;

canvas.addEventListener("mousedown", (e) => {
    camera.isDragging = true;
    dragDistance = 0;
    camera.dragStart = {
        x: e.clientX - camera.x,
        y: e.clientY - camera.y,
        clientX: e.clientX,
        clientY: e.clientY
    };
});

window.addEventListener("mousemove", (e) => {
    if (camera.isDragging) {
        const dx = e.clientX - camera.dragStart.clientX;
        const dy = e.clientY - camera.dragStart.clientY;
        dragDistance = Math.hypot(dx, dy);
        camera.x = e.clientX - camera.dragStart.x;
        camera.y = e.clientY - camera.dragStart.y;
    } else {
        // Hover detection on canvas to show pointer cursor over vehicles
        const rect = canvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;
        if (mouseX >= 0 && mouseX <= canvas.width && mouseY >= 0 && mouseY <= canvas.height) {
            let hoveringVehicle = false;
            for (const v of currentVehicles) {
                const pt = toScreen({ x: v.x, y: v.y });
                if (Math.hypot(pt.x - mouseX, pt.y - mouseY) < 18) {
                    hoveringVehicle = true;
                    break;
                }
            }
            canvas.style.cursor = hoveringVehicle ? "pointer" : "crosshair";
        }
    }
});

window.addEventListener("mouseup", (e) => {
    if (camera.isDragging && dragDistance < 6 && e.target === canvas) {
        handleCanvasClick(e);
    }
    camera.isDragging = false;
});

function handleCanvasClick(e) {
    const rect = canvas.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    let nearest = null;
    let minDist = 26;

    for (const v of currentVehicles) {
        const pt = toScreen({ x: v.x, y: v.y });
        const dist = Math.hypot(pt.x - clickX, pt.y - clickY);
        if (dist < minDist) {
            minDist = dist;
            nearest = v;
        }
    }

    if (nearest) {
        selectVehicle(nearest.id);
    }
}

canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 0.85;
    camera.zoom = Math.max(0.5, Math.min(4.0, camera.zoom * factor));
});

document.getElementById("btnZoomIn").addEventListener("click", () => {
    camera.zoom = Math.min(4.0, camera.zoom * 1.25);
});
document.getElementById("btnZoomOut").addEventListener("click", () => {
    camera.zoom = Math.max(0.5, camera.zoom * 0.8);
});
document.getElementById("btnResetView").addEventListener("click", resetCamera);

// Fast Polling Loop (350ms) to update telemetry
async function pollFleetState() {
    try {
        const res = await fetch(`${API_URL}/fleet/state`);
        const data = await res.json();

        currentVehicles = data.vehicles || [];
        currentIncident = data.incident || null;
        currentPathCongestion = data.path_congestion || null;

        // 1. Top Metrics
        elStatStep.textContent = data.step;
        elStatVehicles.textContent = data.vehicle_count;
        elStatStopped.textContent = data.traffic.stopped_vehicles;
        elStatSpeed.innerHTML = `${data.traffic.average_speed} <span class="unit">m/s</span>`;

        elStatCongestion.textContent = data.traffic.congestion_level.toUpperCase();
        if (data.traffic.congestion_level === "Heavy Congestion") {
            elStatCongestion.className = "metric-value font-mono text-red";
            elCongestionSub.textContent = "Bottleneck delay detected on shortest path";
        } else if (data.traffic.congestion_level === "Moderate") {
            elStatCongestion.className = "metric-value font-mono text-amber";
            elCongestionSub.textContent = "Partial flow deceleration";
        } else {
            elStatCongestion.className = "metric-value font-mono text-green";
            elCongestionSub.textContent = "Free-flow equilibrium";
        }

        // 2. Path Congestion Comparison Banner
        if (currentPathCongestion) {
            const p1 = currentPathCongestion.path_1_shortest;
            const p2 = currentPathCongestion.path_2_alternative;

            elP1Speed.textContent = `${p1.avg_speed} m/s`;
            elP1Queue.textContent = `${p1.stopped_vehicles} stopped`;
            elP1Status.textContent = p1.status;

            if (p1.status.includes("CONGESTED")) {
                elPathShortest.classList.add("congested");
                elP1Status.className = "text-red";
            } else {
                elPathShortest.classList.remove("congested");
                elP1Status.className = "text-green";
            }

            elP2Speed.textContent = `${p2.avg_speed} m/s`;
            elP2Queue.textContent = `${p2.vehicle_count} active`;
            elP2Status.textContent = p2.status;
        }

        // 3. Minimum Intervention Card
        const inf = data.influence || {};
        elStatInterventionRate.textContent = `${inf.intervention_rate_percent || 0.0}%`;
        elStatIntervened.textContent = inf.intervened_count || 0;
        elStatUnchanged.textContent = inf.unchanged_count || 0;

        elValPotentiallyAffected.textContent = inf.potentially_affected_count || 0;
        elValActuallyCoordinated.textContent = inf.intervened_count || 0;
        elValUnchanged.textContent = inf.unchanged_count || 0;
        elValInterventionRatio.textContent = `${inf.intervention_rate_percent || 0.0}%`;

        if ((inf.intervened_count || 0) > 0) {
            elRateBadge.textContent = "SELECTIVE AI COORDINATION";
            elRateBadge.className = "rate-badge text-cyan";
        } else {
            elRateBadge.textContent = "100% PASSIVE UNTOUCHED";
            elRateBadge.className = "rate-badge";
        }

        // 4. Counterfactual Decision Table
        const cf = data.counterfactual || {};
        if (cf.candidates && cf.candidates.length > 0) {
            elCounterfactualBody.innerHTML = cf.candidates.map(c => {
                const isWinner = (c.action === cf.selected_action);
                return `
                    <tr class="${isWinner ? 'winner-row' : ''}">
                        <td><span class="action-tag ${isWinner ? 'winner' : ''}">${c.action}</span></td>
                        <td class="font-mono ${isWinner ? 'text-green' : ''}">${c.cost}</td>
                        <td><span class="${isWinner ? 'badge-winner' : 'badge-standby'}">${isWinner ? 'OPTIMAL' : 'Evaluated'}</span></td>
                    </tr>
                `;
            }).join("");
        }
        if (cf.explanation) {
            elDecisionRationale.innerHTML = `Optimal Decision: <strong>${cf.selected_action}</strong> &bull; ${cf.explanation}`;
        }

        // 5. Vehicle Influence Rankings
        if (inf.rankings && inf.rankings.length > 0) {
            elInfluenceBody.innerHTML = inf.rankings.slice(0, 5).map(r => {
                const isSelected = matchesVehId(r.vehicle_id, selectedVehicleId);
                return `
                    <tr class="influence-row ${isSelected ? 'selected-row' : ''}" data-veh-id="${r.vehicle_id}" style="cursor: pointer;" title="Inspect ${r.vehicle_id} in Micro Cockpit">
                        <td class="font-mono">${r.vehicle_id}</td>
                        <td class="font-mono text-cyan">${r.influence}</td>
                        <td class="font-mono">${r.speed} m/s</td>
                        <td><span class="action-tag ${r.recommended_action.includes('COORDINATE') ? 'winner' : ''}">${r.recommended_action}</span></td>
                    </tr>
                `;
            }).join("");
        } else {
            elInfluenceBody.innerHTML = `<tr><td colspan="4" class="empty-state">No active fleet vehicles yet.</td></tr>`;
        }

        // Update Micro Cockpit HUD
        updateMicroCockpit();

        // 6. Ripple Cascade Flow
        const ripple = data.ripple || {};
        if (ripple.active) {
            elRippleStatus.textContent = "Active Shortest Path Bottleneck";
            elRippleStatus.style.color = "#ef4444";
            elRippleStatus.style.borderColor = "rgba(239, 68, 68, 0.4)";
            elCascadeNodes.forEach((node, idx) => {
                if (idx < 4) node.classList.add("active");
                else node.classList.remove("active");
            });
        } else {
            elRippleStatus.textContent = "Network Equilibrium Maintained";
            elRippleStatus.style.color = "#10b981";
            elRippleStatus.style.borderColor = "rgba(16, 185, 129, 0.3)";
            elCascadeNodes.forEach((node, idx) => {
                if (idx === 0) node.classList.add("active");
                else node.classList.remove("active");
            });
        }

        // 7. Incident Notice Overlay
        if (currentIncident && currentIncident.active) {
            elIncidentNotice.classList.remove("hidden");
            elNoticeText.textContent = currentIncident.description || "Incident detected on Shortest Path. AI rerouting vehicles to North Bypass.";
        } else {
            elIncidentNotice.classList.add("hidden");
        }

        // 8. ML Model Performance Metrics
        const ml = data.model_performance || {};
        if (ml.mae) elMlMae.textContent = ml.mae;
        if (ml.rmse) elMlRmse.textContent = ml.rmse;
        if (ml.r2_score) elMlR2.textContent = ml.r2_score;

        const comp = data.comparison || {};
        if (comp.estimated_delay_reduction_percent) {
            elCompDelay.textContent = `-${comp.estimated_delay_reduction_percent}%`;
        }
        if (comp.speed_improvement_percent) {
            elCompSpeed.textContent = `+${comp.speed_improvement_percent}%`;
        }
        if (comp.queue_reduction_percent) {
            elCompQueue.textContent = `-${comp.queue_reduction_percent}%`;
        }

        elConnStatus.textContent = data.running ? "SIMULATION RUNNING" : "BACKEND ONLINE";
        elSimStatus.textContent = data.running ? "TraCI Step Processing" : "Simulation Standby";

    } catch (err) {
        elConnStatus.textContent = "BACKEND DISCONNECTED";
        console.error("Poll error:", err);
    }
}

// Scenario Control Button Handlers (80ms step delay for calm presentation pacing)
document.getElementById("btnStartSim").addEventListener("click", async () => {
    try {
        await fetch(`${API_URL}/simulation/start?gui=true&delay=80`, { method: "POST" });
    } catch (e) { alert("Failed to start simulation: " + e); }
});

document.getElementById("btnStopSim").addEventListener("click", async () => {
    try {
        await fetch(`${API_URL}/simulation/stop`, { method: "POST" });
    } catch (e) { alert("Failed to stop simulation: " + e); }
});

document.getElementById("btnResetAll").addEventListener("click", async () => {
    try {
        await fetch(`${API_URL}/simulation/reset`, { method: "POST" });
    } catch (e) { alert("Failed to reset: " + e); }
});

document.getElementById("btnAccident").addEventListener("click", async () => {
    try {
        const res = await fetch(`${API_URL}/incident/accident`, { method: "POST" });
        const data = await res.json();
        console.log("Accident triggered:", data);
    } catch (e) { alert("Failed to trigger accident: " + e); }
});

document.getElementById("btnApplyAI").addEventListener("click", async () => {
    try {
        const res = await fetch(`${API_URL}/decision/apply`, { method: "POST" });
        const data = await res.json();
        console.log("AI Minimum Intervention applied:", data);
    } catch (e) { alert("Failed to apply decision: " + e); }
});

document.getElementById("btnEmergency").addEventListener("click", async () => {
    try {
        const res = await fetch(`${API_URL}/incident/emergency`, { method: "POST" });
        const data = await res.json();
        console.log("Emergency ambulance activated:", data);
    } catch (e) { alert("Failed to trigger emergency: " + e); }
});

// ==========================================================================
// MICRO VEHICLE INTELLIGENCE HUD CONTROLS & RENDERING
// ==========================================================================

function selectVehicle(vehId) {
    if (!vehId) return;
    selectedVehicleId = vehId;
    const disp = formatDisplayId(vehId);

    // If window is closed, reopen it
    if (elMicroCockpitWindow) {
        elMicroCockpitWindow.classList.remove("hidden");
        microWindowOpen = true;
    }

    // Update navigation links
    if (elMicroOpenFull) elMicroOpenFull.href = `vehicle.html?id=${disp}`;
    if (elMicroLaunchBtn) {
        elMicroLaunchBtn.href = `vehicle.html?id=${disp}`;
        elMicroLaunchBtn.innerHTML = `Launch ${disp} Mission Control &rarr;`;
    }
    if (navFullCockpitLink) {
        navFullCockpitLink.href = `vehicle.html?id=${disp}`;
        navFullCockpitLink.innerHTML = `<span class="icon">↗</span> Full Cockpit (${disp})`;
    }

    updateMicroCockpit();
}

function updateMicroCockpit() {
    if (!elMicroCockpitWindow || elMicroCockpitWindow.classList.contains("hidden")) return;

    const disp = formatDisplayId(selectedVehicleId);
    if (elMicroVehId) elMicroVehId.textContent = disp;

    // Find in currentVehicles
    const v = currentVehicles.find(x => x.id === selectedVehicleId || matchesVehId(x.id, selectedVehicleId));

    if (v) {
        const isAcc = v.is_accident || (currentIncident && currentIncident.active && v.id === currentIncident.vehicle_id);
        const isEmerg = v.is_emergency;
        const isRer = v.is_rerouted;

        if (elMicroVehStatus) {
            if (isAcc) {
                elMicroVehStatus.textContent = "COLLISION";
                elMicroVehStatus.className = "micro-status-pill pill-incident";
            } else if (isEmerg) {
                elMicroVehStatus.textContent = "AMBULANCE";
                elMicroVehStatus.className = "micro-status-pill pill-emergency";
            } else if (isRer) {
                elMicroVehStatus.textContent = "REROUTED";
                elMicroVehStatus.className = "micro-status-pill pill-reroute";
            } else {
                elMicroVehStatus.textContent = "ON ROUTE";
                elMicroVehStatus.className = "micro-status-pill pill-route";
            }
        }

        const spd = (v.speed !== undefined ? v.speed : 11.4);
        if (elHudSpeed) elHudSpeed.textContent = (typeof spd === 'number' ? spd.toFixed(1) : spd);
        if (elHudLane) elHudLane.textContent = `LANE ${v.lane_index !== undefined ? v.lane_index : 0}`;
        if (elHudInfluence) elHudInfluence.textContent = (v.influence !== undefined ? Number(v.influence).toFixed(2) : "0.88");

        if (elMicroRoad) elMicroRoad.textContent = v.road || "CENTRAL_1";
        if (elMicroDelta) {
            elMicroDelta.textContent = isRer ? "-140s (-29%)" : "0s (Nominal)";
            elMicroDelta.className = isRer ? "m-val font-mono text-green" : "m-val font-mono text-cyan";
        }

        const isBottleneck = (currentPathCongestion && currentPathCongestion.path_1_shortest.status.includes("CONGESTED"));
        if (elMicroCongestion) {
            elMicroCongestion.textContent = isBottleneck ? "BOTTLENECK" : "OPTIMAL";
            elMicroCongestion.className = isBottleneck ? "m-val font-mono text-red" : "m-val font-mono text-green";
        }

        if (elMicroIntervention) {
            elMicroIntervention.textContent = isRer ? "COORDINATED" : "PASSIVE";
            elMicroIntervention.className = isRer ? "m-val font-mono text-amber" : "m-val font-mono text-cyan";
        }

        if (elMicroActionBadge) {
            elMicroActionBadge.textContent = isRer ? "HIGH INFLUENCE" : "MIN INTERVENTION";
        }
        if (elMicroActionTitle) {
            elMicroActionTitle.textContent = isRer ? "DIVERT_TO_NORTH_BYPASS" : "MAINTAIN_PACE";
        }
        if (elMicroActionDesc) {
            elMicroActionDesc.textContent = isRer 
                ? "Proactive diversion before central bottleneck. Conserves 140s travel time and avoids queue spillover."
                : "Vehicle operating within free-flow parameters. Zero intervention required to maintain equilibrium.";
        }

        if (elMicroPrevRoute) {
            elMicroPrevRoute.textContent = (v.previous_routes && v.previous_routes.length > 0)
                ? v.previous_routes.join(" \u2192 ")
                : "CENTRAL_0 \u2192 CENTRAL_1 \u2192 CENTRAL_2";
        }
        if (elMicroActiveRoute) {
            elMicroActiveRoute.textContent = isRer
                ? "W_CONN \u2192 N_BYPASS_0 \u2192 N_BYPASS_1 \u2192 E_CONN"
                : (v.road ? `${v.road} \u2192 CENTRAL_EXIT` : "CENTRAL_0 \u2192 CENTRAL_1 \u2192 CENTRAL_2");
        }
    } else {
        // Prototype Baseline Standby data when vehicle is in queue/standby
        if (elMicroVehStatus) {
            elMicroVehStatus.textContent = "ON ROUTE";
            elMicroVehStatus.className = "micro-status-pill pill-route";
        }
        if (elHudSpeed) elHudSpeed.textContent = "11.4";
        if (elHudLane) elHudLane.textContent = "LANE 0";
        if (elHudInfluence) elHudInfluence.textContent = "0.88";
        if (elMicroRoad) elMicroRoad.textContent = "CENTRAL_1";
        if (elMicroDelta) {
            elMicroDelta.textContent = "-140s (-29%)";
            elMicroDelta.className = "m-val font-mono text-green";
        }
        if (elMicroCongestion) {
            elMicroCongestion.textContent = "OPTIMAL";
            elMicroCongestion.className = "m-val font-mono text-green";
        }
        if (elMicroIntervention) {
            elMicroIntervention.textContent = "COORDINATED";
            elMicroIntervention.className = "m-val font-mono text-amber";
        }
        if (elMicroActionBadge) elMicroActionBadge.textContent = "MIN INTERVENTION";
        if (elMicroActionTitle) elMicroActionTitle.textContent = "DIVERT_TO_NORTH_BYPASS";
        if (elMicroActionDesc) {
            elMicroActionDesc.textContent = "Proactive diversion before central bottleneck. Conserves 140s travel time and avoids queue spillover.";
        }
        if (elMicroPrevRoute) elMicroPrevRoute.textContent = "CENTRAL_0 \u2192 CENTRAL_1 \u2192 CENTRAL_2";
        if (elMicroActiveRoute) elMicroActiveRoute.textContent = "W_CONN \u2192 N_BYPASS_0 \u2192 N_BYPASS_1 \u2192 E_CONN";
    }
}

function renderMicroHud() {
    if (!microHudCtx || !microHudCanvas) return;
    const w = microHudCanvas.width;
    const h = microHudCanvas.height;

    microHudCtx.clearRect(0, 0, w, h);

    // Deep space gradient
    const grad = microHudCtx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#030712");
    grad.addColorStop(1, "#0b1528");
    microHudCtx.fillStyle = grad;
    microHudCtx.fillRect(0, 0, w, h);

    const v = currentVehicles.find(x => x.id === selectedVehicleId || matchesVehId(x.id, selectedVehicleId)) || { speed: 11.4, is_rerouted: false };
    const speed = (typeof v.speed === 'number' ? v.speed : 11.4);
    hudRoadOffset = (hudRoadOffset + Math.max(0.5, speed) * 0.08) % 24;

    const horizonY = 16;
    const vpX = w / 2;

    // Perspective road trapezoid
    microHudCtx.beginPath();
    microHudCtx.moveTo(vpX - 22, horizonY);
    microHudCtx.lineTo(vpX + 22, horizonY);
    microHudCtx.lineTo(w - 28, h);
    microHudCtx.lineTo(28, h);
    microHudCtx.closePath();
    microHudCtx.fillStyle = "rgba(15, 23, 42, 0.85)";
    microHudCtx.fill();
    microHudCtx.strokeStyle = v.is_rerouted ? "rgba(245, 158, 11, 0.55)" : "rgba(56, 189, 248, 0.4)";
    microHudCtx.lineWidth = 1.5;
    microHudCtx.stroke();

    // Moving horizontal cross lines (perspective road speed lines)
    for (let d = hudRoadOffset; d < h - horizonY; d += 20) {
        const y = horizonY + d;
        const ratio = (y - horizonY) / (h - horizonY);
        const halfWidth = 22 + ratio * (w / 2 - 50);

        microHudCtx.beginPath();
        microHudCtx.moveTo(vpX - halfWidth, y);
        microHudCtx.lineTo(vpX + halfWidth, y);
        microHudCtx.strokeStyle = `rgba(56, 189, 248, ${0.1 + ratio * 0.25})`;
        microHudCtx.lineWidth = 1;
        microHudCtx.stroke();
    }

    // Dashed center lane divider
    microHudCtx.beginPath();
    microHudCtx.setLineDash([8, 8]);
    microHudCtx.lineDashOffset = -hudRoadOffset * 1.5;
    microHudCtx.moveTo(vpX, horizonY);
    microHudCtx.lineTo(vpX, h);
    microHudCtx.strokeStyle = v.is_rerouted ? "rgba(245, 158, 11, 0.8)" : "rgba(0, 242, 254, 0.75)";
    microHudCtx.lineWidth = 1.5;
    microHudCtx.stroke();
    microHudCtx.setLineDash([]);

    // Forward LiDAR cone
    const coneGrad = microHudCtx.createLinearGradient(vpX, h - 20, vpX, horizonY + 8);
    coneGrad.addColorStop(0, v.is_rerouted ? "rgba(245, 158, 11, 0.22)" : "rgba(0, 242, 254, 0.22)");
    coneGrad.addColorStop(1, "rgba(0, 242, 254, 0.0)");
    microHudCtx.beginPath();
    microHudCtx.moveTo(vpX - 12, h - 25);
    microHudCtx.lineTo(vpX + 12, h - 25);
    microHudCtx.lineTo(vpX + 44, horizonY + 12);
    microHudCtx.lineTo(vpX - 44, horizonY + 12);
    microHudCtx.closePath();
    microHudCtx.fillStyle = coneGrad;
    microHudCtx.fill();

    // Ego vehicle top silhouette
    const vehX = vpX;
    const vehY = h - 22;
    microHudCtx.save();
    microHudCtx.fillStyle = v.is_rerouted ? "#f59e0b" : "#00f2fe";
    microHudCtx.shadowColor = v.is_rerouted ? "#f59e0b" : "#00f2fe";
    microHudCtx.shadowBlur = 10;
    // Car chassis
    microHudCtx.beginPath();
    if (microHudCtx.roundRect) {
        microHudCtx.roundRect(vehX - 10, vehY - 14, 20, 28, 4);
    } else {
        microHudCtx.rect(vehX - 10, vehY - 14, 20, 28);
    }
    microHudCtx.fill();
    // Windshield
    microHudCtx.fillStyle = "#0f172a";
    microHudCtx.shadowBlur = 0;
    microHudCtx.beginPath();
    if (microHudCtx.roundRect) {
        microHudCtx.roundRect(vehX - 7, vehY - 9, 14, 8, 2);
    } else {
        microHudCtx.rect(vehX - 7, vehY - 9, 14, 8);
    }
    microHudCtx.fill();
    // Headlights
    microHudCtx.fillStyle = "#ffffff";
    microHudCtx.shadowColor = "#ffffff";
    microHudCtx.shadowBlur = 8;
    microHudCtx.fillRect(vehX - 8, vehY - 14, 3, 2);
    microHudCtx.fillRect(vehX + 5, vehY - 14, 3, 2);
    // Tail lights
    microHudCtx.fillStyle = "#ef4444";
    microHudCtx.shadowColor = "#ef4444";
    microHudCtx.shadowBlur = 6;
    microHudCtx.fillRect(vehX - 8, vehY + 12, 3, 2);
    microHudCtx.fillRect(vehX + 5, vehY + 12, 3, 2);
    microHudCtx.restore();
}

// Window control events
if (elMicroCloseBtn) {
    elMicroCloseBtn.addEventListener("click", () => {
        if (elMicroCockpitWindow) elMicroCockpitWindow.classList.add("hidden");
        microWindowOpen = false;
    });
}
if (elMicroMinimizeBtn) {
    elMicroMinimizeBtn.addEventListener("click", () => {
        if (elMicroCockpitWindow) {
            elMicroCockpitWindow.classList.toggle("minimized");
        }
    });
}
if (elBtnToggleMicroWindow) {
    elBtnToggleMicroWindow.addEventListener("click", () => {
        if (elMicroCockpitWindow) {
            elMicroCockpitWindow.classList.toggle("hidden");
            microWindowOpen = !elMicroCockpitWindow.classList.contains("hidden");
            if (microWindowOpen) updateMicroCockpit();
        }
    });
}
if (elInfluenceBody) {
    elInfluenceBody.addEventListener("click", (e) => {
        const row = e.target.closest("tr.influence-row");
        if (row && row.dataset.vehId) {
            selectVehicle(row.dataset.vehId);
        }
    });
}

// Initialize
loadNetwork();
setInterval(pollFleetState, 350);
pollFleetState();

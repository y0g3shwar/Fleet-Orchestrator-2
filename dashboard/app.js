const canvas = document.getElementById("map");
const ctx = canvas.getContext("2d");

const API_URL = "http://127.0.0.1:8000";

function drawVehicles(vehicles) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (vehicles.length === 0) {
        ctx.fillStyle = "white";
        ctx.fillText("Waiting for vehicles...", 20, 30);
        return;
    }

    const xs = vehicles.map(v => v.x);
    const ys = vehicles.map(v => v.y);

    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    const rangeX = Math.max(maxX - minX, 1);
    const rangeY = Math.max(maxY - minY, 1);

    for (const vehicle of vehicles) {
        const screenX = ((vehicle.x - minX) / rangeX) * 800 + 50;
        const screenY = 500 - ((vehicle.y - minY) / rangeY) * 450;

        ctx.beginPath();
        ctx.arc(screenX, screenY, 5, 0, Math.PI * 2);

        ctx.fillStyle = "#35d07f";
        ctx.fill();

        ctx.fillStyle = "white";
        ctx.font = "10px Arial";
        ctx.fillText(vehicle.id, screenX + 7, screenY);
    }
}

async function updateDashboard() {
    try {
        const response = await fetch(`${API_URL}/fleet/state`);
        const data = await response.json();

        document.getElementById("step").textContent = data.step;
        document.getElementById("vehicleCount").textContent =
            data.vehicle_count;

        document.getElementById("status").textContent = "Connected";

        drawVehicles(data.vehicles);
    } catch (error) {
        document.getElementById("status").textContent =
            "Backend offline";
    }
}

setInterval(updateDashboard, 500);
updateDashboard();

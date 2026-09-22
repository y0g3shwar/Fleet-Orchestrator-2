
import traci
import threading
import time

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="Fleet Orchestrator")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

SUMO_CONFIG = r"C:\Fleet-Orchestrator\sumo\random.sumocfg"

simulation_data = {
    "step": 0,
    "vehicles": [],
    "vehicle_count": 0,
}

data_lock = threading.Lock()
simulation_running = False


def run_simulation():
    global simulation_running

    traci.start([
        "sumo-gui",
        "-c", SUMO_CONFIG,
        "--delay", "100"
    ])

    simulation_running = True

    try:
        for step in range(500):
            traci.simulationStep()

            vehicles = []

            for vehicle_id in traci.vehicle.getIDList():
                x, y = traci.vehicle.getPosition(vehicle_id)

                vehicles.append({
                    "id": vehicle_id,
                    "x": x,
                    "y": y,
                    "speed": round(
                        traci.vehicle.getSpeed(vehicle_id), 2
                    ),
                    "road": traci.vehicle.getRoadID(vehicle_id),
                })

            with data_lock:
                simulation_data["step"] = step
                simulation_data["vehicles"] = vehicles
                simulation_data["vehicle_count"] = len(vehicles)

            time.sleep(0.05)

    finally:
        simulation_running = False
        traci.close()


@app.get("/fleet/state")
def get_fleet_state():
    with data_lock:
        return simulation_data.copy()


@app.get("/simulation/status")
def get_simulation_status():
    return {
        "running": simulation_running
    }


@app.post("/simulation/start")
def start_simulation():
    global simulation_running

    if simulation_running:
        return {"message": "Simulation already running"}

    thread = threading.Thread(
        target=run_simulation,
        daemon=True
    )

    thread.start()

    return {"message": "Simulation started"}
import os
import sys

# Ensure project root is in python path
ROOT_DIR = r"C:\Fleet-Orchestrator"
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from fastapi import FastAPI, Query, Request
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from backend.fleet_manager import FleetManager

app = FastAPI(
    title="Fleet Orchestrator API",
    description="Network-level real-time fleet intelligence and coordination platform",
    version="2.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

fleet_manager = FleetManager()


@app.get("/network")
def get_network():
    net = fleet_manager.get_network()
    roads = net.get("roads", []) if isinstance(net, dict) else net
    junctions = net.get("junctions", []) if isinstance(net, dict) else []
    bounds = net.get("bounds", {"minX": 0, "minY": 0, "maxX": 730, "maxY": 440}) if isinstance(net, dict) else {}
    return {
        "status": "success",
        "roads": roads,
        "junctions": junctions,
        "bounds": bounds,
        "count": len(roads),
        "location": "Metropolitan Arterial Network"
    }


@app.get("/fleet/state")
def get_fleet_state():
    state = fleet_manager.get_unified_state()
    # Backward compatibility with v1 prototype dashboard
    state["accident"] = state["incident"]
    return state


@app.get("/fleet/traffic")
def get_fleet_traffic():
    state = fleet_manager.get_unified_state()
    return {
        "traffic": state["traffic"],
        "comparison": state["comparison"]
    }


@app.get("/fleet/predictions")
def get_fleet_predictions():
    state = fleet_manager.get_unified_state()
    return {
        "prediction": state["prediction"],
        "model_performance": state["model_performance"]
    }


@app.get("/fleet/decisions")
def get_fleet_decisions():
    state = fleet_manager.get_unified_state()
    return {
        "counterfactual": state["counterfactual"],
        "influence": state["influence"],
        "ripple": state["ripple"]
    }


@app.post("/simulation/start")
def start_simulation(gui: bool = Query(True), delay: int = Query(50)):
    return fleet_manager.start_simulation(use_gui=gui, step_delay=delay)


@app.post("/simulation/stop")
def stop_simulation():
    return fleet_manager.stop_simulation()


@app.post("/simulation/reset")
def reset_simulation():
    return fleet_manager.reset()


@app.get("/simulation/status")
def get_simulation_status():
    state = fleet_manager.get_unified_state()
    return {
        "running": state["running"],
        "step": state["step"],
        "vehicle_count": state["vehicle_count"]
    }


@app.post("/incident/accident")
def trigger_accident():
    return fleet_manager.trigger_accident()


@app.post("/incident/lane-closure")
def trigger_lane_closure():
    return fleet_manager.trigger_lane_closure()


@app.post("/incident/emergency")
def trigger_emergency():
    return fleet_manager.trigger_emergency()


@app.post("/decision/apply")
def apply_decision():
    return fleet_manager.apply_ai_decision()


@app.get("/emergency/vehicles")
def get_emergency_vehicles():
    state = fleet_manager.get_unified_state()
    return state["emergency"]


@app.get("/metrics/live")
def get_live_metrics():
    state = fleet_manager.get_unified_state()
    return {
        "step": state["step"],
        "traffic": state["traffic"],
        "influence": state["influence"],
        "counterfactual": state["counterfactual"]
    }


@app.get("/metrics/comparison")
def get_comparison_metrics():
    state = fleet_manager.get_unified_state()
    return state["comparison"]


@app.get("/model/performance")
def get_model_performance():
    state = fleet_manager.get_unified_state()
    return state["model_performance"]


DASHBOARD_DIR = os.path.join(ROOT_DIR, "dashboard")


@app.get("/vehicles")
def list_vehicles():
    return {
        "status": "success",
        "vehicles": fleet_manager.get_vehicles_list()
    }


@app.get("/vehicles/{vehicle_id}")
def get_vehicle_detail(vehicle_id: str, request: Request, format: str = Query(None)):
    accept = request.headers.get("accept", "")
    if "text/html" in accept and format != "json":
        html_path = os.path.join(DASHBOARD_DIR, "vehicle.html")
        if os.path.exists(html_path):
            return FileResponse(html_path)
    return fleet_manager.get_vehicle_detail(vehicle_id)


@app.get("/vehicles/{vehicle_id}/state")
def get_vehicle_state(vehicle_id: str):
    return fleet_manager.get_vehicle_detail(vehicle_id)


@app.get("/carla/status")
def get_carla_status():
    return {
        "status": "offline",
        "connected": False,
        "message": "CARLA server offline. Active fallback: Simulation 2D/3D Cockpit Engine.",
        "supported_views": ["FOLLOW", "FRONT", "TOP", "3D"]
    }


@app.get("/sumo/status")
def get_sumo_status():
    state = fleet_manager.controller.get_state()
    return {
        "status": "connected" if state["running"] else "standby",
        "running": state["running"],
        "step": state["step"],
        "vehicle_count": state["vehicle_count"]
    }


if os.path.exists(DASHBOARD_DIR):
    from fastapi.staticfiles import StaticFiles
    app.mount("/dashboard", StaticFiles(directory=DASHBOARD_DIR), name="dashboard")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("backend.main:app", host="127.0.0.1", port=8000, reload=True)



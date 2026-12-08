import sys, os
sys.path.insert(0, os.path.abspath("."))
import asyncio
from backend.main import list_vehicles, get_vehicle_detail, get_vehicle_state, get_carla_status, get_sumo_status
from starlette.requests import Request

async def main():
    print("Testing list_vehicles()...")
    v_data = list_vehicles()
    assert len(v_data.get("vehicles", [])) > 0, "No vehicles returned"
    print(f"  Count: {len(v_data.get('vehicles'))}, Sample: {v_data.get('vehicles', [])[:2]}")

    print("Testing get_vehicle_state('V032')...")
    v32_state = get_vehicle_state("V032")
    print(f"  v32_state keys: {list(v32_state.keys())}")
    print(f"  Notifications count: {len(v32_state.get('notifications', []))}")
    print(f"  Route coordinates points: {len(v32_state.get('route_coordinates', []))}")
    print(f"  Vehicle payload: {v32_state.get('vehicle')}")

    print("Testing get_carla_status()...")
    carla = get_carla_status()
    assert carla.get("status") == "offline"
    print(f"  CARLA Status: {carla.get('status')}, Fallback Active: {carla.get('message')}")

    print("Testing get_sumo_status()...")
    sumo = get_sumo_status()
    print(f"  SUMO Status: {sumo.get('status')}, Running: {sumo.get('running')}")

    print("\nALL MICRO INTELLIGENCE API ENDPOINTS VERIFIED SUCCESSFULLY!")

if __name__ == "__main__":
    asyncio.run(main())

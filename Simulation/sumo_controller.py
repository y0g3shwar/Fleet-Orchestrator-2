import os
import time
import threading
import sumolib
import traci

SUMO_CONFIG = r"C:\Fleet-Orchestrator\sumo\config\complex_city.sumocfg"
SUMO_NET = r"C:\Fleet-Orchestrator\sumo\network\complex_city.net.xml"

# Friendly landmark mappings for complex city arterials
LANDMARK_NAMES = {
    "CENTRAL_ENTRY": "West Grand Entry Expressway",
    "CENTRAL_ENTRY_R": "Westbound Return Entry",
    "CENTRAL_MID_W": "Central Spine (West - Shortest Path)",
    "CENTRAL_MID_WR": "Central Spine Westbound",
    "CENTRAL_CBD": "CBD Core Hub (Shortest Path)",
    "CENTRAL_CBDR": "CBD Core Westbound",
    "CENTRAL_MID_E": "Central Spine (East - Shortest Path)",
    "CENTRAL_MID_ER": "Central Spine East-to-West",
    "CENTRAL_EXIT": "East Grand Terminal Exit",
    "CENTRAL_EXIT_R": "East Terminal Entry",
    
    "N_BYPASS_1": "North Bypass Ramp 1",
    "N_BYPASS_1R": "North Bypass Ramp 1 Return",
    "N_BYPASS_2": "North Tech Bypass (West - Free Flow)",
    "N_BYPASS_2R": "North Tech Bypass Return",
    "N_BYPASS_3": "North Tech Bypass (East - Free Flow)",
    "N_BYPASS_3R": "North Tech Bypass Return B",
    "N_BYPASS_4": "North Bypass Reconnection Ramp",
    "N_BYPASS_4R": "North Bypass Ramp Return",

    "S_BOULEVARD_1": "South Harbor Link 1",
    "S_BOULEVARD_1R": "South Harbor Link 1 Return",
    "S_BOULEVARD_2": "South Harbor Parkway (Section A)",
    "S_BOULEVARD_2R": "South Harbor Parkway Return",
    "S_BOULEVARD_3": "South Harbor Parkway (Section B)",
    "S_BOULEVARD_3R": "South Harbor Parkway Return B",
    "S_BOULEVARD_4": "South Harbor Reconnection Link",
    "S_BOULEVARD_4R": "South Harbor Link Return",

    "CBD_NORTH_LINK": "CBD North Cross Avenue",
    "CBD_NORTH_LINK_R": "CBD North Crossbound",
    "CBD_SOUTH_LINK": "CBD South Cross Avenue",
    "CBD_SOUTH_LINK_R": "CBD South Crossbound",

    "OUTER_NW": "Northwest Port Arterial",
    "OUTER_NE": "Northeast Tech Boulevard",
    "OUTER_SW": "Southwest Campus Link",
    "OUTER_SE": "Southeast Logistics Hub Corridor"
}


class SumoController:
    def __init__(self, config_path=SUMO_CONFIG, net_path=SUMO_NET):
        self.config_path = config_path
        self.net_path = net_path
        self.running = False
        self.lock = threading.Lock()
        
        self.current_step = 0
        self.vehicles = []
        self.vehicle_count = 0
        self.traffic_stats = {
            "total_vehicles": 0,
            "stopped_vehicles": 0,
            "average_speed": 0.0,
            "congestion_level": "Normal"
        }
        
        # Edge, road, and junction geometry cache
        self.roads = []
        self.junctions = []
        self.bounds = {"minX": 0.0, "minY": 0.0, "maxX": 730.0, "maxY": 440.0}
        self._load_network_data()

        self.accident_vehicle_id = None
        self.accident_road_id = None
        self.emergency_vehicle_id = None
        self.rerouted_vehicles = set()
        self.previous_routes = {}

    def _load_network_data(self):
        if not os.path.exists(self.net_path):
            print(f"[SumoController] Network file not found: {self.net_path}")
            return
            
        try:
            net = sumolib.net.readNet(self.net_path)
            bbox = net.getBBoxXY()
            self.bounds = {
                "minX": round(bbox[0][0], 1),
                "minY": round(bbox[0][1], 1),
                "maxX": round(bbox[1][0], 1),
                "maxY": round(bbox[1][1], 1)
            }

            self.roads = []
            for edge in net.getEdges():
                shape = edge.getShape()
                if len(shape) < 2:
                    continue
                edge_id = edge.getID()
                friendly_name = LANDMARK_NAMES.get(edge_id, f"Corridor {edge_id}")

                self.roads.append({
                    "id": edge_id,
                    "name": friendly_name,
                    "lanes": edge.getLaneNumber(),
                    "speed_limit": edge.getSpeed(),
                    "length": round(edge.getLength(), 1),
                    "shape": [{"x": round(p[0], 2), "y": round(p[1], 2)} for p in shape]
                })

            self.junctions = []
            for n in net.getNodes():
                if not n.getID().startswith(":"):
                    self.junctions.append({
                        "id": n.getID(),
                        "x": round(n.getCoord()[0], 2),
                        "y": round(n.getCoord()[1], 2),
                        "type": n.getType()
                    })

        except Exception as e:
            print(f"[SumoController] Error reading network: {e}")

    def get_network(self):
        return {
            "roads": self.roads,
            "junctions": self.junctions,
            "bounds": self.bounds
        }

    def get_route_shapes(self, route_edges):
        if not route_edges or not self.roads:
            return []
        road_map = {r["id"]: r["shape"] for r in self.roads if "id" in r and "shape" in r}
        coords = []
        for edge_id in route_edges:
            if edge_id in road_map:
                for pt in road_map[edge_id]:
                    # Deduplicate adjacent identical points
                    if not coords or coords[-1]["x"] != pt["x"] or coords[-1]["y"] != pt["y"]:
                        coords.append(pt)
        return coords

    def start_simulation(self, use_gui=True, step_delay=80):
        if self.running:
            return {"status": "already_running"}

        self.running = True
        self.rerouted_vehicles = set()
        self.accident_vehicle_id = None
        self.accident_road_id = None
        self.emergency_vehicle_id = None

        thread = threading.Thread(
            target=self._run_loop,
            args=(use_gui, step_delay),
            daemon=True
        )
        thread.start()
        return {"status": "started"}

    def stop_simulation(self):
        self.running = False
        try:
            traci.close()
        except Exception:
            pass
        return {"status": "stopped"}

    def _run_loop(self, use_gui, step_delay):
        print(f"[SumoController] Starting SUMO (GUI={use_gui}, delay={step_delay}ms)...", flush=True)
        binary = "sumo-gui" if use_gui else "sumo"
        cmd = [
            binary,
            "-c", self.config_path,
            "--delay", str(step_delay),
            "--ignore-route-errors", "true",
            "--no-warnings", "true",
            "--start", "true"
        ]

        try:
            traci.start(cmd)
            print("[SumoController] TraCI connected successfully.", flush=True)

            step = 0
            while self.running and step < 3600:
                traci.simulationStep()
                step += 1
                self.current_step = step

                # Harvest live vehicle data
                vehicle_ids = traci.vehicle.getIDList()
                active_vehicles = []

                for v_id in vehicle_ids:
                    try:
                        x, y = traci.vehicle.getPosition(v_id)
                        speed = traci.vehicle.getSpeed(v_id)
                        road_id = traci.vehicle.getRoadID(v_id)
                        v_type = traci.vehicle.getTypeID(v_id)
                        route = traci.vehicle.getRoute(v_id)

                        route_index = 0
                        dist_traveled = 0.0
                        lane_index = 0
                        angle = 90.0
                        accel = 0.0
                        try:
                            lane_index = traci.vehicle.getLaneIndex(v_id)
                            angle = traci.vehicle.getAngle(v_id)
                            accel = traci.vehicle.getAcceleration(v_id)
                            route_index = traci.vehicle.getRouteIndex(v_id)
                            dist_traveled = round(traci.vehicle.getDistance(v_id), 1)
                        except Exception:
                            pass

                        # Enforce accident stop if this is the accident vehicle
                        if v_id == self.accident_vehicle_id:
                            traci.vehicle.setSpeedMode(v_id, 0)
                            traci.vehicle.setSpeed(v_id, 0)
                            speed = 0.0

                        is_ambulance = (v_id == self.emergency_vehicle_id) or ("ambulance" in v_type)
                        is_rerouted = v_id in self.rerouted_vehicles

                        active_vehicles.append({
                            "id": v_id,
                            "x": round(x, 2),
                            "y": round(y, 2),
                            "speed": round(speed, 2),
                            "speed_kmh": round(speed * 3.6, 1),
                            "lane": lane_index,
                            "angle": round(angle, 1),
                            "acceleration": round(accel, 2),
                            "road": road_id,
                            "type": "emergency" if is_ambulance else ("rerouted" if is_rerouted else "passenger"),
                            "is_accident": (v_id == self.accident_vehicle_id),
                            "is_emergency": is_ambulance,
                            "is_rerouted": is_rerouted,
                            "route": route,
                            "route_index": route_index,
                            "distance_traveled": dist_traveled,
                            "previous_route": self.previous_routes.get(v_id, [])
                        })
                    except traci.TraCIException:
                        continue

                # Compute traffic aggregations
                v_count = len(active_vehicles)
                stopped_count = sum(1 for v in active_vehicles if v["speed"] < 0.2)
                avg_speed = (sum(v["speed"] for v in active_vehicles) / v_count) if v_count > 0 else 0.0

                if avg_speed > 8.0:
                    congestion = "Normal"
                elif avg_speed >= 3.5:
                    congestion = "Moderate"
                else:
                    congestion = "Heavy Congestion"

                with self.lock:
                    self.vehicles = active_vehicles
                    self.vehicle_count = v_count
                    self.traffic_stats = {
                        "total_vehicles": v_count,
                        "stopped_vehicles": stopped_count,
                        "average_speed": round(avg_speed, 2),
                        "congestion_level": congestion
                    }

                time.sleep(step_delay / 1000.0)

        except Exception as e:
            print(f"[SumoController] Simulation loop ended: {e}", flush=True)
        finally:
            self.running = False
            try:
                traci.close()
            except Exception:
                pass
            print("[SumoController] Simulation closed.", flush=True)

    def inject_accident(self, target_vehicle_id=None):
        """
        Triggers accident: stops target vehicle on Central Shortest Path at speed 0.
        Road remains open (NO setDisallowed).
        """
        if not self.running:
            return {"status": "error", "message": "Simulation is not running"}

        with self.lock:
            vehicles = list(self.vehicles)

        if not vehicles:
            return {"status": "error", "message": "No active vehicles in simulation"}

        candidate = None
        # Target a vehicle situated on the Central Spine
        if target_vehicle_id:
            candidate = next((v for v in vehicles if v["id"] == target_vehicle_id), None)

        if not candidate:
            for v in vehicles:
                if v["road"] in ["CENTRAL_MID_W", "CENTRAL_CBD", "CENTRAL_MID_E", "CENTRAL_ENTRY"]:
                    candidate = v
                    break

        if not candidate:
            for v in vehicles:
                if v["road"] and not v["road"].startswith(":"):
                    candidate = v
                    break

        if not candidate:
            candidate = vehicles[0]

        v_id = candidate["id"]
        road_id = candidate["road"]
        self.accident_vehicle_id = v_id
        self.accident_road_id = road_id
        landmark = LANDMARK_NAMES.get(road_id, f"Corridor {road_id}")

        # Stop vehicle in TraCI (Road is NOT blocked; vehicles queue naturally)
        try:
            traci.vehicle.setSpeedMode(v_id, 0)
            traci.vehicle.setSpeed(v_id, 0)
            if road_id and not road_id.startswith(":"):
                traci.edge.adaptTraveltime(road_id, 999.0)
        except Exception as e:
            print(f"[SumoController] Accident injection warning: {e}")

        return {
            "status": "accident_created",
            "vehicle_id": v_id,
            "road": road_id,
            "landmark": landmark,
            "x": candidate["x"],
            "y": candidate["y"]
        }

    def inject_emergency_ambulance(self):
        """
        Elevates or spawns emergency ambulance vehicle with high priority and flashing siren.
        """
        if not self.running:
            return {"status": "error", "message": "Simulation is not running"}

        with self.lock:
            vehicles = list(self.vehicles)

        if not vehicles:
            return {"status": "error", "message": "No vehicles present"}

        # Select trailing vehicle to act as emergency ambulance
        target = vehicles[-1]
        amb_id = target["id"]
        self.emergency_vehicle_id = amb_id

        try:
            traci.vehicle.setColor(amb_id, (236, 72, 153, 255))
            traci.vehicle.setSpeedMode(amb_id, 31)
            traci.vehicle.setSpeed(amb_id, 14.0)
        except Exception as e:
            print(f"[SumoController] Emergency ambulance injection warning: {e}")

        landmark = LANDMARK_NAMES.get(target["road"], f"Corridor {target['road']}")
        return {
            "status": "emergency_activated",
            "ambulance_id": amb_id,
            "road": target["road"],
            "landmark": landmark,
            "x": target["x"],
            "y": target["y"]
        }

    def apply_reroute_decision(self, vehicle_ids):
        """
        Diverts ONLY designated high-influence vehicles to the North Bypass.
        """
        if not self.running:
            return {"status": "error", "message": "Simulation is not running"}

        rerouted = []
        for v_id in vehicle_ids:
            try:
                try:
                    self.previous_routes[v_id] = list(traci.vehicle.getRoute(v_id))
                except Exception:
                    pass
                current_road = traci.vehicle.getRoadID(v_id)
                # If approaching or entering Central Spine, route through North Bypass
                if current_road in ["CENTRAL_ENTRY", "W_ENTRY", "W_JUNCT"]:
                    try:
                        traci.vehicle.setRoute(v_id, ["CENTRAL_ENTRY", "N_BYPASS_1", "N_BYPASS_2", "N_BYPASS_3", "N_BYPASS_4", "CENTRAL_EXIT"])
                    except Exception:
                        traci.vehicle.rerouteTraveltime(v_id)
                elif current_road == "CENTRAL_MID_W":
                    try:
                        traci.vehicle.setRoute(v_id, ["CENTRAL_MID_W", "CBD_NORTH_LINK", "N_BYPASS_3", "N_BYPASS_4", "CENTRAL_EXIT"])
                    except Exception:
                        traci.vehicle.rerouteTraveltime(v_id)
                else:
                    traci.vehicle.setRoutingMode(v_id, 1)
                    traci.vehicle.rerouteTraveltime(v_id)

                self.rerouted_vehicles.add(v_id)
                rerouted.append(v_id)
            except Exception as e:
                print(f"[SumoController] Error rerouting {v_id}: {e}")

        return {
            "status": "rerouted",
            "intervened_count": len(rerouted),
            "vehicle_ids": rerouted
        }

    def reset_incidents(self):
        """
        Restores vehicles, clears road delay penalties, resets incidents.
        """
        if self.running and self.accident_vehicle_id:
            try:
                traci.vehicle.setSpeed(self.accident_vehicle_id, -1)
                traci.vehicle.setSpeedMode(self.accident_vehicle_id, 31)
            except Exception:
                pass

        if self.accident_road_id and self.running:
            try:
                traci.edge.adaptTraveltime(self.accident_road_id, -1)
            except Exception:
                pass

        self.accident_vehicle_id = None
        self.accident_road_id = None
        self.emergency_vehicle_id = None
        self.rerouted_vehicles.clear()

        return {"status": "incidents_cleared"}

    def get_state(self):
        with self.lock:
            return {
                "step": self.current_step,
                "running": self.running,
                "vehicles": list(self.vehicles),
                "vehicle_count": self.vehicle_count,
                "traffic": dict(self.traffic_stats)
            }

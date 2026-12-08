import math


class EmergencyEngine:
    def __init__(self):
        self.emergency_vehicle_id = None
        self.corridor_edges = []
        self.active = False

    def activate_corridor(self, ambulance_id, current_road, planned_route):
        self.emergency_vehicle_id = ambulance_id
        self.corridor_edges = planned_route if planned_route else [current_road]
        self.active = True

    def deactivate_corridor(self):
        self.emergency_vehicle_id = None
        self.corridor_edges = []
        self.active = False

    def identify_blockers(self, vehicles, ambulance_x, ambulance_y, ambulance_road, lookahead_distance=300.0):
        """
        Scans vehicles along the corridor ahead of the ambulance.
        Returns the minimal set of blocking vehicles that need coordination.
        """
        if not self.active or ambulance_x is None:
            return {
                "active": False,
                "blockers_count": 0,
                "blocker_ids": [],
                "corridor_status": "Inactive",
                "coordination_details": []
            }

        blockers = []
        corridor_vehicles = []

        for v in vehicles:
            v_id = v.get("id")
            if v_id == self.emergency_vehicle_id:
                continue

            vx = v.get("x", 0.0)
            vy = v.get("y", 0.0)
            v_road = v.get("road", "")
            
            # Check if on same road or next immediate corridor road
            on_corridor = (v_road == ambulance_road) or (v_road in self.corridor_edges[:3])
            dist = math.hypot(vx - ambulance_x, vy - ambulance_y)

            if on_corridor and dist <= lookahead_distance:
                corridor_vehicles.append(v)
                # Blocker if moving slower or stopped
                if v.get("speed", 0.0) < 14.0 or dist < 120.0:
                    blockers.append({
                        "vehicle_id": v_id,
                        "road": v_road,
                        "distance_ahead": round(dist, 1),
                        "speed": round(v.get("speed", 0.0), 2),
                        "directive": "LANE_CLEAR_YIELD"
                    })

        # Select only the top 3-5 immediate blockers (minimum intervention)
        blockers.sort(key=lambda b: b["distance_ahead"])
        selected_blockers = blockers[:5]
        blocker_ids = [b["vehicle_id"] for b in selected_blockers]

        return {
            "active": True,
            "corridor_status": "Green Corridor Active",
            "ambulance_id": self.emergency_vehicle_id,
            "corridor_road": ambulance_road,
            "potential_interfering_count": len(corridor_vehicles),
            "coordinated_blockers_count": len(selected_blockers),
            "unaffected_vehicles_count": max(0, len(vehicles) - len(selected_blockers)),
            "blocker_ids": blocker_ids,
            "blockers": selected_blockers
        }


class IncidentManager:
    def __init__(self):
        self.active = False
        self.incident_type = "NONE"  # ACCIDENT, EMERGENCY, NONE
        self.vehicle_id = None
        self.road_id = None
        self.landmark = None
        self.x = None
        self.y = None
        self.severity = 0.0  # 0.0 to 1.0
        self.step_created = 0
        self.description = "Normal network operations."

    def trigger_accident(self, vehicle_id, road_id, landmark, x, y, step):
        self.active = True
        self.incident_type = "ACCIDENT"
        self.vehicle_id = vehicle_id
        self.road_id = road_id
        self.landmark = landmark
        self.x = x
        self.y = y
        self.severity = 0.85
        self.step_created = step
        self.description = f"Accident on Road {road_id} ({landmark}). Fleet rerouting to congestion-free next shortest path."

    def trigger_emergency(self, ambulance_id, road_id, landmark, x, y, step):
        self.active = True
        self.incident_type = "EMERGENCY"
        self.vehicle_id = ambulance_id
        self.road_id = road_id
        self.landmark = landmark
        self.x = x
        self.y = y
        self.severity = 0.90
        self.step_created = step
        self.description = f"Emergency vehicle {ambulance_id} dispatched along {landmark}. Dynamic corridor active."

    def reset(self):
        self.active = False
        self.incident_type = "NONE"
        self.vehicle_id = None
        self.road_id = None
        self.landmark = None
        self.x = None
        self.y = None
        self.severity = 0.0
        self.step_created = 0
        self.description = "Normal network operations."

    def to_dict(self):
        return {
            "active": self.active,
            "type": self.incident_type,
            "vehicle_id": self.vehicle_id,
            "road": self.road_id,
            "landmark": self.landmark,
            "x": round(self.x, 2) if self.x is not None else None,
            "y": round(self.y, 2) if self.y is not None else None,
            "severity": self.severity,
            "step_created": self.step_created,
            "description": self.description
        }

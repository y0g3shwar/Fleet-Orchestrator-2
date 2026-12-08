import math


class InfluenceEngine:
    def __init__(self):
        # Weights for influence formula
        self.w_proximity = 0.40
        self.w_route_overlap = 0.35
        self.w_downstream = 0.15
        self.w_speed = 0.10

    def compute_vehicle_influence(self, vehicles, incident_road, incident_x=None, incident_y=None, max_interventions=6):
        """
        Calculates influence score for every vehicle and categorizes them:
        - High influence (candidates for intervention)
        - Unchanged (vehicles intentionally left on original route)
        """
        if not vehicles:
            return {
                "potentially_affected_count": 0,
                "intervened_count": 0,
                "unchanged_count": 0,
                "intervention_rate_percent": 0.0,
                "rankings": [],
                "high_influence_ids": []
            }

        ranked_vehicles = []
        potentially_affected = []

        for v in vehicles:
            v_id = v.get("id")
            vx = v.get("x", 0.0)
            vy = v.get("y", 0.0)
            v_road = v.get("road", "")
            speed = v.get("speed", 0.0)
            route = v.get("route", [])

            # Compute spatial distance to incident if coords available
            dist = 9999.0
            if incident_x is not None and incident_y is not None:
                dist = math.hypot(vx - incident_x, vy - incident_y)

            # Route overlap factor
            has_overlap = (incident_road and incident_road in route) or (v_road == incident_road)
            overlap_score = 1.0 if has_overlap else (0.4 if dist < 300 else 0.0)

            # Proximity score (higher when closer)
            proximity_score = 1.0 / (1.0 + (dist / 120.0))

            # Downstream impact (vehicles on same edge or within 250m)
            downstream_count = sum(
                1 for other in vehicles 
                if other.get("road") == v_road and other.get("id") != v_id
            )
            downstream_score = min(1.0, downstream_count / 8.0)

            # Speed factor
            speed_score = min(1.0, speed / 15.0)

            # Combined influence formula
            influence = (
                self.w_proximity * proximity_score +
                self.w_route_overlap * overlap_score +
                self.w_downstream * downstream_score +
                self.w_speed * speed_score
            )
            influence = round(min(1.0, max(0.05, influence)), 3)

            is_affected = (dist < 450) or has_overlap
            if is_affected:
                potentially_affected.append(v_id)

            ranked_vehicles.append({
                "vehicle_id": v_id,
                "influence": influence,
                "distance_to_bottleneck": round(dist, 1) if dist < 9000 else None,
                "road": v_road,
                "speed": round(speed, 2),
                "is_affected": is_affected,
                "recommended_action": "STANDBY"
            })

        # Sort vehicles by influence descending
        ranked_vehicles.sort(key=lambda x: x["influence"], reverse=True)

        # Select the minimum intervention subset:
        # Only top vehicles that are actually affected and have high influence
        candidate_interventions = [
            v for v in ranked_vehicles 
            if v["is_affected"] and v["influence"] >= 0.45
        ][:max_interventions]

        high_influence_ids = set(v["vehicle_id"] for v in candidate_interventions)

        for v in ranked_vehicles:
            if v["vehicle_id"] in high_influence_ids:
                v["recommended_action"] = "COORDINATE_REROUTE"
            else:
                v["recommended_action"] = "DO_NOTHING_MAINTAIN"

        total_affected = max(len(potentially_affected), len(high_influence_ids))
        intervened = len(high_influence_ids)
        unchanged = max(0, total_affected - intervened)
        rate = round((intervened / total_affected * 100.0), 1) if total_affected > 0 else 0.0

        return {
            "potentially_affected_count": total_affected,
            "intervened_count": intervened,
            "unchanged_count": unchanged,
            "intervention_rate_percent": rate,
            "rankings": ranked_vehicles[:10],  # Return top 10 for dashboard display
            "high_influence_ids": list(high_influence_ids)
        }


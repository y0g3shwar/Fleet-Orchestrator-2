class CounterfactualEngine:
    def __init__(self):
        self.weights = {
            "travel_time": 0.25,
            "congestion": 0.25,
            "fuel": 0.10,
            "ripple": 0.15,
            "intervention": 0.15,
            "emergency": 0.10
        }

    def evaluate_actions(self, traffic_state, incident_state, influence_data):
        """
        Evaluates candidate actions:
        - CONTINUE
        - REROUTE
        - DISTRIBUTE
        - WAIT
        - DO_NOTHING
        - EMERGENCY_INTERVENE (if emergency active)
        """
        has_incident = incident_state.get("active", False)
        incident_type = incident_state.get("type", "NONE")
        severity = incident_state.get("severity", 0.0)
        avg_speed = traffic_state.get("average_speed", 12.0)
        stopped_vehicles = traffic_state.get("stopped_vehicles", 0)
        total_vehicles = max(1, traffic_state.get("total_vehicles", 1))

        candidates = []

        # 1. CONTINUE (baseline: vehicles proceed on original route without guidance)
        c_time = 75.0 if has_incident else 25.0
        c_cong = 80.0 if has_incident else 20.0
        c_fuel = 60.0 if has_incident else 25.0
        c_ripple = 70.0 if has_incident else 10.0
        c_int = 0.0  # Zero intervention cost
        c_em = 90.0 if incident_type == "EMERGENCY" else 0.0

        cost_continue = round(
            self.weights["travel_time"] * c_time +
            self.weights["congestion"] * c_cong +
            self.weights["fuel"] * c_fuel +
            self.weights["ripple"] * c_ripple +
            self.weights["intervention"] * c_int +
            self.weights["emergency"] * c_em, 1
        )
        candidates.append({
            "action": "CONTINUE",
            "cost": cost_continue,
            "breakdown": {"travel_time": c_time, "congestion": c_cong, "fuel": c_fuel, "ripple": c_ripple, "intervention": c_int, "emergency": c_em},
            "description": "Maintain original routes. High queue accumulation at bottleneck."
        })

        # 2. DO NOTHING (explicit zero intervention evaluated against alternatives)
        # If incident is minor or almost cleared, DO_NOTHING can win against reroute disturbance
        dn_time = 70.0 if has_incident else 20.0
        dn_cong = 75.0 if has_incident else 18.0
        dn_fuel = 55.0 if has_incident else 20.0
        dn_ripple = 65.0 if has_incident else 8.0
        dn_int = 0.0
        dn_em = 95.0 if incident_type == "EMERGENCY" else 0.0

        cost_dn = round(
            self.weights["travel_time"] * dn_time +
            self.weights["congestion"] * dn_cong +
            self.weights["fuel"] * dn_fuel +
            self.weights["ripple"] * dn_ripple +
            self.weights["intervention"] * dn_int +
            self.weights["emergency"] * dn_em, 1
        )
        candidates.append({
            "action": "DO_NOTHING",
            "cost": cost_dn,
            "breakdown": {"travel_time": dn_time, "congestion": dn_cong, "fuel": dn_fuel, "ripple": dn_ripple, "intervention": dn_int, "emergency": dn_em},
            "description": "Zero network overrides. Avoids secondary ripple disturbance."
        })

        if has_incident and incident_type != "EMERGENCY":
            # 3. REROUTE (Minimum-intervention rerouting of only top high-influence vehicles)
            rr_time = 38.0
            rr_cong = 32.0
            rr_fuel = 35.0
            rr_ripple = 28.0
            rr_int = 20.0  # Moderate intervention cost (only 5-6 vehicles)
            rr_em = 0.0

            cost_reroute = round(
                self.weights["travel_time"] * rr_time +
                self.weights["congestion"] * rr_cong +
                self.weights["fuel"] * rr_fuel +
                self.weights["ripple"] * rr_ripple +
                self.weights["intervention"] * rr_int +
                self.weights["emergency"] * rr_em, 1
            )
            candidates.append({
                "action": "REROUTE",
                "cost": cost_reroute,
                "breakdown": {"travel_time": rr_time, "congestion": rr_cong, "fuel": rr_fuel, "ripple": rr_ripple, "intervention": rr_int, "emergency": rr_em},
                "description": f"Divert {influence_data.get('intervened_count', 5)} high-influence vehicles around bottleneck via arterial bypass."
            })

            # 4. DISTRIBUTE (Even split across multiple parallel corridors)
            dist_time = 42.0
            dist_cong = 30.0
            dist_fuel = 38.0
            dist_ripple = 22.0
            dist_int = 35.0  # Slightly higher intervention coordination
            dist_em = 0.0

            cost_dist = round(
                self.weights["travel_time"] * dist_time +
                self.weights["congestion"] * dist_cong +
                self.weights["fuel"] * dist_fuel +
                self.weights["ripple"] * dist_ripple +
                self.weights["intervention"] * dist_int +
                self.weights["emergency"] * dist_em, 1
            )
            candidates.append({
                "action": "DISTRIBUTE",
                "cost": cost_dist,
                "breakdown": {"travel_time": dist_time, "congestion": dist_cong, "fuel": dist_fuel, "ripple": dist_ripple, "intervention": dist_int, "emergency": dist_em},
                "description": "Multi-corridor load balancing across Poonamallee High Rd & Wall Tax Rd."
            })

            # 5. WAIT (Speed advisory upstream to prevent shockwave)
            w_time = 58.0
            w_cong = 45.0
            w_fuel = 40.0
            w_ripple = 35.0
            w_int = 25.0
            w_em = 0.0

            cost_wait = round(
                self.weights["travel_time"] * w_time +
                self.weights["congestion"] * w_cong +
                self.weights["fuel"] * w_fuel +
                self.weights["ripple"] * w_ripple +
                self.weights["intervention"] * w_int +
                self.weights["emergency"] * w_em, 1
            )
            candidates.append({
                "action": "WAIT",
                "cost": cost_wait,
                "breakdown": {"travel_time": w_time, "congestion": w_cong, "fuel": w_fuel, "ripple": w_ripple, "intervention": w_int, "emergency": w_em},
                "description": "Upstream variable speed metering to delay arrival at bottleneck."
            })

        if incident_type == "EMERGENCY":
            # 6. EMERGENCY_INTERVENE (Clear corridor for priority ambulance)
            em_time = 22.0
            em_cong = 28.0
            em_fuel = 30.0
            em_ripple = 18.0
            em_int = 15.0  # Small set of blockers coordinated
            em_em = 5.0    # Minimal emergency delay

            cost_em = round(
                self.weights["travel_time"] * em_time +
                self.weights["congestion"] * em_cong +
                self.weights["fuel"] * em_fuel +
                self.weights["ripple"] * em_ripple +
                self.weights["intervention"] * em_int +
                self.weights["emergency"] * em_em, 1
            )
            candidates.append({
                "action": "EMERGENCY_INTERVENE",
                "cost": cost_em,
                "breakdown": {"travel_time": em_time, "congestion": em_cong, "fuel": em_fuel, "ripple": em_ripple, "intervention": em_int, "emergency": em_em},
                "description": "Establish dynamic green corridor for ambulance with minimal blocker deviation."
            })

        # Sort by cost ascending
        candidates.sort(key=lambda x: x["cost"])
        selected_action = candidates[0]

        return {
            "selected_action": selected_action["action"],
            "selected_cost": selected_action["cost"],
            "candidates": candidates,
            "explanation": f"Candidate '{selected_action['action']}' selected with lowest predicted network cost ({selected_action['cost']})."
        }


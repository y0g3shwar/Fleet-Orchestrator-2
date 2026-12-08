import networkx as nx


class RippleEngine:
    def __init__(self, net_data=None):
        self.graph = nx.DiGraph()
        if net_data:
            self.build_graph(net_data)

    def build_graph(self, net_data):
        """
        Builds a directed graph from the road edges to model flow propagation.
        """
        if isinstance(net_data, dict):
            net_data = net_data.get("roads", [])
        for road in net_data:
            road_id = road["id"]
            if road_id.startswith(":"):
                continue
            shape = road.get("shape", [])
            length = road.get("length", 100.0)
            lanes = road.get("lanes", 1)
            self.graph.add_node(road_id, length=length, lanes=lanes)

    def predict_ripple_chain(self, incident_road, incident_type="ACCIDENT", severity=0.85):
        """
        Generates a 5-step ripple effect cascade showing network-wide propagation.
        """
        if not incident_road:
            return {
                "active": False,
                "chain": [],
                "summary": "No active ripple propagation."
            }

        # Identify upstream feeders (incoming edges)
        upstream_roads = []
        if incident_road in self.graph:
            upstream_roads = list(self.graph.predecessors(incident_road))
        
        upstream_name = upstream_roads[0] if upstream_roads else "Upstream Corridor"
        
        chain = [
            {
                "step": 1,
                "stage": "PRIMARY BOTTLENECK",
                "component": incident_road,
                "effect": "Capacity reduction (-80% to -100%)",
                "severity": "CRITICAL",
                "time_horizon": "T + 0 min",
                "detail": f"Obstruction on {incident_road} restricts lane throughput."
            },
            {
                "step": 2,
                "stage": "UPSTREAM QUEUE ACCUMULATION",
                "component": upstream_name,
                "effect": "Vehicles decelerating, shockwave propagating backward",
                "severity": "HIGH",
                "time_horizon": "T + 2 min",
                "detail": "Approaching vehicles encounter stopped queue, queue tail moves upstream."
            },
            {
                "step": 3,
                "stage": "JUNCTION SPILLOVER",
                "component": f"Junction near {incident_road}",
                "effect": "Crossing movements blocked by gridlock",
                "severity": "HIGH",
                "time_horizon": "T + 4 min",
                "detail": "Upstream intersection blocked by queued vehicles, preventing cross-traffic flow."
            },
            {
                "step": 4,
                "stage": "ALTERNATIVE ROUTE OVERLOAD",
                "component": "Parallel Chennai Arterials (EVR / Wall Tax)",
                "effect": "Secondary congestion surge (+45% density)",
                "severity": "MEDIUM",
                "time_horizon": "T + 6 min",
                "detail": "Uncoordinated rerouting saturates parallel bypass roads, degrading regional throughput."
            },
            {
                "step": 5,
                "stage": "NETWORK-WIDE RECOVERY / COORDINATION",
                "component": "Fleet Intelligence Layer",
                "effect": "Minimum-intervention metering prevents cascade",
                "severity": "CONTROLLED",
                "time_horizon": "T + 8 min",
                "detail": "Fleet Orchestrator diverts only critical high-influence vehicles, preserving regional equilibrium."
            }
        ]

        return {
            "active": True,
            "incident_road": incident_road,
            "incident_type": incident_type,
            "chain": chain,
            "summary": f"Incident on {incident_road} triggers potential 4-stage cascade if uncoordinated."
        }


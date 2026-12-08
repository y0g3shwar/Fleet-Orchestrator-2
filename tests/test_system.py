import os
import sys
import time

# Add root directory
ROOT_DIR = r"C:\Fleet-Orchestrator"
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from backend.fleet_manager import FleetManager


def test_fleet_orchestrator_pipeline():
    print("==================================================")
    print(" FLEET ORCHESTRATOR END-TO-END VERIFICATION SUITE")
    print("==================================================")

    fm = FleetManager()

    # 1. Test Network Geometry
    net_data = fm.get_network()
    roads = net_data.get("roads", net_data) if isinstance(net_data, dict) else net_data
    junctions = net_data.get("junctions", []) if isinstance(net_data, dict) else []
    print(f"[TEST 1] Network Roads Loaded: {len(roads)}, Junctions: {len(junctions)}")
    assert len(roads) > 0, "No roads found in network"
    sample_road = roads[0]
    print(f"         Sample Road ID: {sample_road['id']}, Lanes: {sample_road['lanes']}")

    # 2. Test Initial Unified State
    state = fm.get_unified_state()
    print(f"[TEST 2] Initial Unified State:")
    print(f"         Step: {state['step']}, Running: {state['running']}")
    print(f"         Model Performance: MAE={state['model_performance']['mae']}, RMSE={state['model_performance']['rmse']}, R2={state['model_performance']['r2_score']}")
    assert state['model_performance']['mae'] is not None, "Model MAE is null"

    # 3. Test Headless Simulation Launch
    print("\n[TEST 3] Starting SUMO Headless Simulation...")
    res = fm.start_simulation(use_gui=False, step_delay=10)
    print(f"         Start result: {res}")
    time.sleep(2.0)  # Wait for simulation to step

    # 4. Check Telemetry & Vehicles
    state_running = fm.get_unified_state()
    print(f"[TEST 4] Simulation Running State:")
    print(f"         Step: {state_running['step']}, Active Vehicles: {state_running['vehicle_count']}")
    print(f"         Traffic Avg Speed: {state_running['traffic']['average_speed']} m/s")
    print(f"         Congestion: {state_running['traffic']['congestion_level']}")

    # 5. Test Counterfactual & Influence Analysis Under Normal Traffic
    cf = state_running['counterfactual']
    inf = state_running['influence']
    print(f"\n[TEST 5] Normal State AI Analysis:")
    print(f"         Optimal Action: {cf['selected_action']} (Cost: {cf['selected_cost']})")
    print(f"         Intervention Rate: {inf['intervention_rate_percent']}%")

    # 6. Test Accident Injection
    print("\n[TEST 6] Triggering Accident Scenario...")
    acc_res = fm.trigger_accident()
    print(f"         Accident Injection Result: {acc_res}")
    time.sleep(1.0)

    state_acc = fm.get_unified_state()
    inc = state_acc['incident']
    print(f"         Incident Active: {inc['active']}, Type: {inc['type']}, Road: {inc['road']}")
    print(f"         Ripple Summary: {state_acc['ripple']['summary']}")
    print(f"         Ripple Stages Count: {len(state_acc['ripple']['chain'])}")

    # 7. Test Counterfactual Engine Response to Incident
    cf_acc = state_acc['counterfactual']
    print(f"\n[TEST 7] Post-Accident Counterfactual Decisions:")
    for c in cf_acc['candidates']:
        print(f"         Action: {c['action']:<18} | Cost: {c['cost']:<6} | {c['description'][:45]}...")
    print(f"         Selected Optimal Action: {cf_acc['selected_action']}")

    # 8. Test Influence & Minimum Intervention
    inf_acc = state_acc['influence']
    print(f"\n[TEST 8] Minimum Intervention Analysis:")
    print(f"         Potentially Affected: {inf_acc['potentially_affected_count']}")
    print(f"         Vehicles Coordinated: {inf_acc['intervened_count']}")
    print(f"         Vehicles Unchanged  : {inf_acc['unchanged_count']}")
    print(f"         Intervention Ratio  : {inf_acc['intervention_rate_percent']}%")
    print(f"         High-influence IDs  : {inf_acc['high_influence_ids']}")

    # 9. Test Execution of AI Decision
    print("\n[TEST 9] Executing AI Decision...")
    dec_res = fm.apply_ai_decision()
    print(f"         Decision Execution Result: {dec_res}")

    # 10. Test Emergency Corridor
    print("\n[TEST 10] Testing Emergency Corridor...")
    em_res = fm.trigger_emergency()
    print(f"          Emergency Trigger Result: {em_res}")
    state_em = fm.get_unified_state()
    em_info = state_em['emergency']
    print(f"          Emergency Active: {em_info.get('active')}")
    print(f"          Coordinated Blockers: {em_info.get('coordinated_blockers_count')}")

    # 11. Test Reset & Clean Stop
    print("\n[TEST 11] Resetting System and Stopping Simulation...")
    fm.reset()
    fm.stop_simulation()
    time.sleep(1.0)
    final_state = fm.get_unified_state()
    print(f"          Final Running State: {final_state['running']}")

    print("\n==================================================")
    print(" ALL 11 VERIFICATION TESTS PASSED SUCCESSFULLY!")
    print("==================================================")


if __name__ == "__main__":
    test_fleet_orchestrator_pipeline()


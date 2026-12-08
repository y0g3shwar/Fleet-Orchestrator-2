import os
import time
import json
import numpy as np
import pandas as pd
import traci
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
import joblib

SUMO_CONFIG = r"C:\Fleet-Orchestrator\sumo\config\complex_city.sumocfg"
DATA_DIR = r"C:\Fleet-Orchestrator\data\generated"
MODEL_DIR = r"C:\Fleet-Orchestrator\ml\models"

os.makedirs(DATA_DIR, exist_ok=True)
os.makedirs(MODEL_DIR, exist_ok=True)


def collect_telemetry_run(sim_id, steps=250, inject_incident_at=None):
    """
    Runs a headless SUMO run on Chennai network and collects edge-level observations.
    """
    observations = []
    traci.start(["sumo", "-c", SUMO_CONFIG, "--no-step-log", "true", "--ignore-route-errors", "true"])
    
    incident_edge = None
    
    try:
        edges = [e for e in traci.edge.getIDList() if not e.startswith(":")]
        
        # Pick a high-traffic edge for potential incident injection
        for step in range(steps):
            traci.simulationStep()
            
            if inject_incident_at and step == inject_incident_at:
                # Find an edge with vehicles
                occupied_edges = [e for e in edges if traci.edge.getLastStepVehicleNumber(e) > 0]
                if occupied_edges:
                    incident_edge = occupied_edges[0]
                    v_list = traci.edge.getLastStepVehicleIDs(incident_edge)
                    if v_list:
                        try:
                            traci.vehicle.setSpeedMode(v_list[0], 0)
                            traci.vehicle.setSpeed(v_list[0], 0)
                        except Exception:
                            pass
            
            # Sample edge metrics every 5 steps
            if step % 5 == 0:
                for edge_id in edges[:25]:  # sample representative arterial edges
                    v_count = traci.edge.getLastStepVehicleNumber(edge_id)
                    avg_speed = traci.edge.getLastStepMeanSpeed(edge_id)
                    occupancy = traci.edge.getLastStepOccupancy(edge_id)
                    lane_count = traci.edge.getLaneNumber(edge_id)
                    capacity = lane_count * 15.0  # nominal capacity
                    queue_length = traci.edge.getLastStepHaltingNumber(edge_id)
                    load = min(1.0, (v_count / max(1.0, capacity)))
                    has_incident = 1 if (edge_id == incident_edge) else 0
                    
                    observations.append({
                        "simulation_id": sim_id,
                        "step": step,
                        "edge_id": edge_id,
                        "vehicle_count": v_count,
                        "average_speed": round(avg_speed, 2),
                        "queue_length": queue_length,
                        "occupancy": round(occupancy, 4),
                        "lane_count": lane_count,
                        "capacity": capacity,
                        "current_load": round(load, 3),
                        "has_incident": has_incident
                    })
    finally:
        try:
            traci.close()
        except Exception:
            pass
            
    df = pd.DataFrame(observations)
    if df.empty:
        return df
        
    # Calculate future traffic load (future load after 3 observations = 15 simulation steps)
    df["future_traffic_load"] = df.groupby("edge_id")["current_load"].shift(-3)
    # Fill remaining forward looking values with slight trend
    df["future_traffic_load"] = df["future_traffic_load"].fillna(df["current_load"])
    return df


def generate_dataset_and_train():
    print("=== FLEET ORCHESTRATOR ML TRAINING PIPELINE ===")
    print("Step 1: Simulating multiple SUMO scenarios for training telemetry...")
    
    all_dfs = []
    # Run 4 diverse simulation scenarios (normal, minor incident, peak load, incident at step 60)
    scenarios = [
        (1, 200, None),
        (2, 200, 50),
        (3, 220, 80),
        (4, 200, 110)
    ]
    
    for sim_id, steps, inc_step in scenarios:
        print(f"  -> Running Simulation Scenario {sim_id} (steps={steps}, incident_at={inc_step})...")
        df_run = collect_telemetry_run(sim_id, steps=steps, inject_incident_at=inc_step)
        all_dfs.append(df_run)
        
    dataset = pd.concat(all_dfs, ignore_index=True)
    dataset_path = os.path.join(DATA_DIR, "traffic_dataset.csv")
    dataset.to_csv(dataset_path, index=False)
    print(f"Dataset generated: {len(dataset)} records saved to {dataset_path}")
    
    feature_cols = [
        "vehicle_count", "average_speed", "queue_length", 
        "occupancy", "lane_count", "capacity", "current_load", "has_incident"
    ]
    target_col = "future_traffic_load"
    
    # Split by simulation run to avoid data leakage (as required by master spec)
    # Train on sim 1, 2 (70%), Val on sim 3 (15%), Test on sim 4 (15%)
    train_df = dataset[dataset["simulation_id"].isin([1, 2])]
    test_df = dataset[dataset["simulation_id"].isin([3, 4])]
    
    X_train = train_df[feature_cols]
    y_train = train_df[target_col]
    X_test = test_df[feature_cols]
    y_test = test_df[target_col]
    
    print(f"Training set: {len(X_train)} samples, Test set: {len(X_test)} samples")
    
    # Train Random Forest Regressor
    print("Training RandomForestRegressor...")
    model = RandomForestRegressor(n_estimators=60, max_depth=10, random_state=42, n_jobs=-1)
    model.fit(X_train, y_train)
    
    # Evaluate
    y_pred = model.predict(X_test)
    mae = float(mean_absolute_error(y_test, y_pred))
    mse = float(mean_squared_error(y_test, y_pred))
    rmse = float(np.sqrt(mse))
    r2 = float(r2_score(y_test, y_pred))
    
    metrics = {
        "model_type": "RandomForestRegressor",
        "n_estimators": 60,
        "max_depth": 10,
        "train_samples": len(X_train),
        "test_samples": len(X_test),
        "mae": round(mae, 4),
        "rmse": round(rmse, 4),
        "r2_score": round(r2, 4),
        "trained_at": time.strftime("%Y-%m-%d %H:%M:%S")
    }
    
    print("=== MODEL EVALUATION RESULTS ===")
    print(f"  MAE  : {metrics['mae']:.4f}")
    print(f"  RMSE : {metrics['rmse']:.4f}")
    print(f"  R²   : {metrics['r2_score']:.4f}")
    
    # Save model and metrics
    model_path = os.path.join(MODEL_DIR, "traffic_predictor.joblib")
    metrics_path = os.path.join(MODEL_DIR, "metrics.json")
    
    joblib.dump(model, model_path)
    with open(metrics_path, "w", encoding="utf-8") as f:
        json.dump(metrics, f, indent=2)
        
    print(f"Model saved to {model_path}")
    print(f"Metrics saved to {metrics_path}")
    return metrics


if __name__ == "__main__":
    generate_dataset_and_train()

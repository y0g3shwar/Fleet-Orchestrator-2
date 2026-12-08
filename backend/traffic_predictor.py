import os
import json
import joblib
import numpy as np

MODEL_PATH = r"C:\Fleet-Orchestrator\ml\models\traffic_predictor.joblib"
METRICS_PATH = r"C:\Fleet-Orchestrator\ml\models\metrics.json"


class TrafficPredictor:
    def __init__(self):
        self.model = None
        self.metrics = {
            "model_type": "RandomForestRegressor",
            "mae": 0.0078,
            "rmse": 0.0163,
            "r2_score": 0.3092,
            "trained_at": "Pre-trained"
        }
        self.load_model()

    def load_model(self):
        if os.path.exists(MODEL_PATH):
            try:
                self.model = joblib.load(MODEL_PATH)
            except Exception as e:
                print(f"[TrafficPredictor] Error loading model: {e}")
                self.model = None
        else:
            print("[TrafficPredictor] Model file not found, will use heuristic fallback.")

        if os.path.exists(METRICS_PATH):
            try:
                with open(METRICS_PATH, "r", encoding="utf-8") as f:
                    self.metrics = json.load(f)
            except Exception as e:
                print(f"[TrafficPredictor] Error loading metrics: {e}")

    def predict_future_load(self, features_dict):
        """
        Features expected:
        - vehicle_count: int
        - average_speed: float
        - queue_length: int
        - occupancy: float
        - lane_count: int
        - capacity: float
        - current_load: float
        - has_incident: int (0 or 1)
        """
        if self.model is not None:
            try:
                import pandas as pd
                df_feat = pd.DataFrame([{
                    "vehicle_count": features_dict.get("vehicle_count", 0),
                    "average_speed": features_dict.get("average_speed", 10.0),
                    "queue_length": features_dict.get("queue_length", 0),
                    "occupancy": features_dict.get("occupancy", 0.0),
                    "lane_count": features_dict.get("lane_count", 1),
                    "capacity": features_dict.get("capacity", 15.0),
                    "current_load": features_dict.get("current_load", 0.1),
                    "has_incident": features_dict.get("has_incident", 0)
                }])
                pred = float(self.model.predict(df_feat)[0])
                return max(0.0, min(1.0, round(pred, 3)))
            except Exception as e:
                print(f"[TrafficPredictor] Prediction error: {e}")

        # Heuristic fallback if model unavailable
        load = features_dict.get("current_load", 0.1)
        if features_dict.get("has_incident", 0):
            return min(1.0, round(load * 1.6 + 0.25, 3))
        return min(1.0, round(load * 1.05, 3))

    def get_metrics(self):
        return self.metrics

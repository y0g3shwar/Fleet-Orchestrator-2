import os
import sys

# Ensure root directory is on python path
ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from backend.main import app, fleet_manager

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("Simulation.app:app", host="127.0.0.1", port=8000, reload=True)
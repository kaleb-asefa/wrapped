import os
import tempfile

# Set before any test module imports the app, so no test can open the real (possibly locked) DB.
os.environ.setdefault("WRAPPED_DATA_DIR", tempfile.mkdtemp(prefix="wrapped_test_"))
os.environ["WRAPPED_ENRICH_ENABLED"] = "false"

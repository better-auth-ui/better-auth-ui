"""Run the Node fixture test using this interpreter for SMTP transport."""
import os
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
sys.exit(subprocess.run(
    ["node", "--test", str(root / "tests/magic-link-smtp.test.ts")],
    env={**os.environ, "EFFECTCN_SMTP_PYTHON": sys.executable},
).returncode)

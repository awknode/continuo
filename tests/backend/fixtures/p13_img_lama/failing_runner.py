"""A LaMa runner that crashes like a broken engine install (exit 3, message on stderr)."""
import sys

sys.stdin.read()
sys.stderr.write("Traceback (most recent call last):\nRuntimeError: CUDA error: no kernel image is available\n")
sys.exit(3)

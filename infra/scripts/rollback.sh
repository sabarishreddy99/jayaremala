#!/usr/bin/env bash
# Roll back to the previous Docker image, with the same zero-downtime swap as a
# deploy: the previous image starts in the idle blue/green slot, must pass its
# health check, and only then takes traffic.
# Usage: bash /home/ubuntu/itsjaya/infra/scripts/rollback.sh
set -euo pipefail

ROLLBACK=1 exec bash "$(dirname "${BASH_SOURCE[0]}")/deploy.sh"

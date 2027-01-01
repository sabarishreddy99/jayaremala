#!/usr/bin/env bash
# Roll back to :previous, the image that served before the live one, with the
# same zero-downtime swap as a deploy: it starts in the idle blue/green slot,
# must pass /ready, and only then takes traffic. deploy.sh holds the box's
# deploy lock for the whole run, so a rollback never overlaps a CI deploy.
# Usage: bash /home/ubuntu/itsjaya/infra/scripts/rollback.sh
set -euo pipefail

ROLLBACK=1 exec bash "$(dirname "${BASH_SOURCE[0]}")/deploy.sh"

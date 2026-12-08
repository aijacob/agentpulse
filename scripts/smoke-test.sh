#!/usr/bin/env bash
# Smoke test for a running AgentPulse instance.
# Usage: AGENTPULSE_API_KEY=ap_live_... scripts/smoke-test.sh [http://localhost:3000]
set -euo pipefail

BASE="${1:-${AGENTPULSE_ENDPOINT:-http://localhost:3000}}"
KEY="${AGENTPULSE_API_KEY:?Set AGENTPULSE_API_KEY to a project API key}"
NOW_MS=$(($(date +%s) * 1000))
TRACE="smoke-$(date +%s)"

echo "Health:"
curl -fsS "$BASE/api/health"; echo

echo "Native ingestion:"
curl -fsS -X POST "$BASE/api/v1/ingest" \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d "{\"sdk\":{\"name\":\"smoke-test\"},\"batch\":[
    {\"type\":\"trace\",\"body\":{\"id\":\"$TRACE\",\"name\":\"smoke test\",\"agent\":{\"name\":\"smoke-test\"},\"startedAt\":$NOW_MS,\"endedAt\":$((NOW_MS + 800)),\"status\":\"success\"}},
    {\"type\":\"span\",\"body\":{\"id\":\"$TRACE-llm\",\"traceId\":\"$TRACE\",\"name\":\"model call\",\"type\":\"llm\",\"model\":\"smoke-model\",\"startedAt\":$((NOW_MS + 100)),\"endedAt\":$((NOW_MS + 700)),\"usage\":{\"promptTokens\":10,\"completionTokens\":5}}}
  ]}"; echo

echo "Rejects bad keys:"
BAD_KEY="ap_live_invalid"  # deliberately not a real key
code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/v1/ingest" -H "Authorization: Bearer $BAD_KEY" -H "Content-Type: application/json" -d '{"batch":[{}]}')
[ "$code" = "401" ] && echo "401 as expected" || { echo "expected 401, got $code"; exit 1; }

echo "Smoke test passed. Look for trace $TRACE in the dashboard."

#!/usr/bin/env bash
# Validate with Compose's own parser. No Docker daemon, real deploy.conf or .env required.
set -euo pipefail
cd "$(dirname "$0")/.."
source docker/deploy-common.sh
for script in deploy.sh deploy-backend.sh deploy-frontend.sh docker/deploy-common.sh; do
    bash -n "$script"
done

mkdir -p node_modules/.cache/voice-qa
file="node_modules/.cache/voice-qa/compose-test.env"
unset ADMIN_PASSWORD CORS_ORIGIN TRUSTED_PROXY_IP NGINX_PORT
PUBLIC_IP_BACKEND=192.0.2.1
DOMAIN_FRONTEND=chat.example.org
TRUSTED_PROXY_IP=127.0.0.1
ADMIN_PASSWORD=short
if vc_write_backend_env "$file" 2>/dev/null; then exit 1; fi
ADMIN_PASSWORD='synthetic admin $SECRET # "abc" \ and ${NOT_SET}'
CORS_ORIGIN='*'
if vc_write_backend_env "$file" 2>/dev/null; then exit 1; fi
CORS_ORIGIN='https://chat.example.org,https://demo.example.org'
for value in "$ADMIN_PASSWORD" 'synthetic $$ \\ # test \n \$HOME \' "test 'single' password 测试"; do
    ADMIN_PASSWORD="$value"
    vc_write_backend_env "$file"
    # Compose re-escapes $ in exported YAML/JSON. Check the interpolation
    # value before export, then verify the service mapping as well.
    docker compose --env-file "$file" -f docker/docker-compose.yml config --environment |
        grep -Fqx "ADMIN_PASSWORD=$value"
    docker compose --env-file "$file" -f docker/docker-compose.yml config --format json |
        EXPECTED="$value" node --input-type=module -e '
            import assert from "node:assert/strict";
            import { readFileSync } from "node:fs";
            const config = JSON.parse(readFileSync(0, "utf8"));
            const service = config.services.backend;
            assert.ok(config.volumes["admin-keys"]);
            assert.ok(service.volumes.some(v => v.source === "admin-keys" && v.target === "/app/.admin-private"));
            const env = service.environment;
            assert.ok([process.env.EXPECTED, process.env.EXPECTED.replaceAll("$", x => x + x)].includes(env.ADMIN_PASSWORD));
            assert.equal(env.CORS_ORIGIN, "https://chat.example.org,https://demo.example.org");
            assert.equal(env.TRUSTED_PROXY_IP, "127.0.0.1");'
done
docker compose --env-file "$file" -f docker/frontend-compose.yml config --quiet
echo "PASS: deployment syntax, Compose interpolation, trusted proxy and origin settings"

# Run all three entry points on copies of the scripts with no live services.
# Override every system-changing command and fail on any new firewall rule.
stage=$(mktemp -d "$PWD/node_modules/.cache/voice-qa/mock-deploy.XXXXXXXX")
mkdir -p "$stage/docker/nginx" "$stage/frontend"
cp deploy.sh deploy-backend.sh deploy-frontend.sh "$stage/"
cp docker/deploy-common.sh "$stage/docker/"
cp docker/nginx/default.conf.template "$stage/docker/nginx/"
cat > "$stage/deploy.conf" <<'EOF'
DOMAIN_BACKEND=api.example.org
PUBLIC_IP_BACKEND=192.0.2.1
DOMAIN_FRONTEND=chat.example.org
ADMIN_PASSWORD='synthetic value $SECRET # here'
MONGO_PORT=27017
NGINX_PORT=8181
BACKEND_PORT=3101
EOF
(
    cd "$stage"
    # Run copies as sourced scripts in a fresh shell. $0 gives the path
    # used by each script to find the fixture configuration.
    mock_deploy() {
        bash -c '
            docker() { printf "%s\n" "$*" >> docker.log; }
            curl() { printf "%s\n" "$*" >> http.log; test -z "${SIMULATE_FAILURE:-}"; }
            sleep() { :; }
            ufw() { exit 23; }
            iptables() { exit 23; }
            source "$0"
        ' "$1" "${@:2}" >/dev/null
    }
    mock_deploy ./deploy.sh
    grep -q 'host.docker.internal:3101' docker/nginx/default.conf
    grep -q '^VITE_SOCKET_URL=https://api.example.org' frontend/.env.production
    grep -q '^NGINX_PORT=8181' docker/.env
    grep -q '127.0.0.1:3101/health' http.log
    grep -q '127.0.0.1:8181/' http.log
    cp docker/.env backend-original
    mock_deploy ./deploy-frontend.sh
    cmp backend-original docker/.env
    mock_deploy ./deploy-backend.sh --clean
    grep -q 'build --no-cache backend$' docker.log
    grep -q 'up -d mongo backend$' docker.log
    if grep -q ' down' docker.log; then exit 1; fi
    if SIMULATE_FAILURE=1 mock_deploy ./deploy.sh 2>/dev/null; then
        echo "Expected a non-zero status for a failed health check" >&2
        exit 1
    fi
)
echo "PASS: isolated deployment workflows, preserved settings and failed health check"

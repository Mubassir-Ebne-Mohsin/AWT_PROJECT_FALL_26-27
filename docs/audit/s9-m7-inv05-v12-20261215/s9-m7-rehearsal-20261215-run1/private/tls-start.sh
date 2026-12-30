#!/bin/sh
set -eu
cat /caddy/caddy/certificates/local/pg-tls.internal/pg-tls.internal.crt /caddy/caddy/pki/authorities/local/intermediate.crt > /tmp/server.crt
cp /caddy/caddy/certificates/local/pg-tls.internal/pg-tls.internal.key /tmp/server.key
chown postgres:postgres /tmp/server.crt /tmp/server.key
chmod 600 /tmp/server.key
exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/tmp/server.crt -c ssl_key_file=/tmp/server.key

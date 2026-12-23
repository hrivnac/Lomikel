#!/bin/sh
set +x
set -eu
: "${FINK_ES_USER:?Set FINK_ES_USER}" "${FINK_ES_PASSWORD:?Set FINK_ES_PASSWORD}"
case $FINK_ES_USER in *:*) exit 2 ;; esac
# Keep the Basic header off the process command line, including curl's argv.
put_role() {
  token=$(printf '%s:%s' "$FINK_ES_USER" "$FINK_ES_PASSWORD" | base64 -w 0)
  printf 'Authorization: Basic %s\n' "$token" |
    curl -q --noproxy '*' --fail --silent --show-error --header @- --request PUT "$@"
}
put_role \
  --header 'Content-Type: application/json' \
  'http://127.0.0.1:24499/_security/role/general_read_only' \
  --data '{
    "cluster": [],
    "indices": [
      {
        "names": ["*"],
        "privileges": ["read", "view_index_metadata"]
      }
    ]
  }'
put_role \
  --header 'Content-Type: application/json' \
  'http://127.0.0.1:24499/_security/role/trusted_full_access' \
  --data '{
    "cluster": ["all"],
    "indices": [
      {
        "names": ["*"],
        "privileges": ["all"],
        "allow_restricted_indices": false
      }
    ]
  }'

#!/usr/bin/bash -l
set -eo pipefail
NOW=`date +"%Y%m%d%H%M%s"`
LOG=/tmp/fillES-radec-${NOW}.log
LOCK=/tmp/fillES-radec.lock
# The lock holds the PID of the running job (monitors read it); it is removed
# on any exit. A lock left by a job that is no longer running is replaced.
if [[ -e ${LOCK} ]]; then
  OLD_PID=$(head -n 1 "${LOCK}" 2>/dev/null | tr -cd '0-9')
  if [[ -n "${OLD_PID}" && -d /proc/${OLD_PID} ]]; then
    echo "Already filling ES-radec with ${LOCK} (PID ${OLD_PID})"
    exit
    fi
  STALE="Removed stale ${LOCK} (PID ${OLD_PID:-unknown} was not running)"
  /bin/rm -f "${LOCK}"
  fi
if ! ( set -o noclobber; echo $$ > "${LOCK}" ) 2>/dev/null; then
  echo "Already filling ES-radec with ${LOCK}"
  exit
  fi
trap '[[ "$(head -n 1 "${LOCK}" 2>/dev/null)" == "$$" ]] && /bin/rm -f "${LOCK}"' EXIT

exec > >(tee -a "${LOG}") 2>&1 || exit 1
[[ -z "${STALE:-}" ]] || echo "${STALE}"
cd ~/Lomikel/ant
source ./setup.sh
java --add-opens=java.base/java.lang=ALL-UNNAMED -jar ~/Lomikel/lib/Lomikel-All-${version}.exe.jar -b -s ~/Lomikel/src/work/CC/fillES-radec.groovy -o "delay=1"
java --add-opens=java.base/java.lang=ALL-UNNAMED -jar ~/Lomikel/lib/Lomikel-All-${version}.exe.jar -b -s ~/Lomikel/src/work/CC/fillES-radec.groovy -o "delay=2"

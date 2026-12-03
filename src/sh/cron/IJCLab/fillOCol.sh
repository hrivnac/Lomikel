#!/usr/bin/bash -l
set -eo pipefail
NOW=`date +"%Y%m%d%H%M%s"`
LOG=/tmp/fillOCol-${NOW}.log
LOCK=/tmp/fillOCol.lock
# The lock holds the PID of the running job (monitors read it); it is removed
# on any exit. A lock left by a job that is no longer running is replaced.
if [[ -e ${LOCK} ]]; then
  OLD_PID=$(head -n 1 "${LOCK}" 2>/dev/null | tr -cd '0-9')
  if [[ -n "${OLD_PID}" && -d /proc/${OLD_PID} ]]; then
    echo "Already filling OCol with ${LOCK} (PID ${OLD_PID})"
    exit
    fi
  STALE="Removed stale ${LOCK} (PID ${OLD_PID:-unknown} was not running)"
  /bin/rm -f "${LOCK}"
  fi
if ! ( set -o noclobber; echo $$ > "${LOCK}" ) 2>/dev/null; then
  echo "Already filling OCol with ${LOCK}"
  exit
  fi
trap '[[ "$(head -n 1 "${LOCK}" 2>/dev/null)" == "$$" ]] && /bin/rm -f "${LOCK}"' EXIT

exec > >(tee -a "${LOG}") 2>&1 || exit 1
[[ -z "${STALE:-}" ]] || echo "${STALE}"
cd ~/Lomikel/ant || exit 1
source ./setup.sh || exit 1
java -jar ~/Lomikel/lib/Lomikel-Janus-${version}.exe.jar -b -s ~/Lomikel/src/work/IJCLab/fillOCol.groovy

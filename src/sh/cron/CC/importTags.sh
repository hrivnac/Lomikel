#!/usr/bin/bash -l
set -eo pipefail
TAGS_LIST=~/Lomikel/src/sh/cron/CC/LSSTTags.lst
if [[ ! -s "${TAGS_LIST}" ]]; then
  echo "Missing or empty LSST tag table list: ${TAGS_LIST}" >&2
  exit 1
  fi
NOW=`date +"%Y%m%d%H%M%s"`
LOG=/tmp/importTags-${NOW}.log
LOCK=/tmp/importTags.lock
# The lock holds the PID of the running job (monitors read it); it is removed
# on any exit. A lock left by a job that is no longer running is replaced.
if [[ -e ${LOCK} ]]; then
  OLD_PID=$(head -n 1 "${LOCK}" 2>/dev/null | tr -cd '0-9')
  if [[ -n "${OLD_PID}" && -d /proc/${OLD_PID} ]]; then
    echo "Already importing Tags with ${LOCK} (PID ${OLD_PID})"
    exit
    fi
  STALE="Removed stale ${LOCK} (PID ${OLD_PID:-unknown} was not running)"
  /bin/rm -f "${LOCK}"
  fi
if ! ( set -o noclobber; echo $$ > "${LOCK}" ) 2>/dev/null; then
  echo "Already importing Tags with ${LOCK}"
  exit
  fi
trap '[[ "$(head -n 1 "${LOCK}" 2>/dev/null)" == "$$" ]] && /bin/rm -f "${LOCK}"' EXIT

exec > >(tee -a "${LOG}") 2>&1 || exit 1
[[ -z "${STALE:-}" ]] || echo "${STALE}"
cd ~/Lomikel/ant
source ./setup.sh
mapfile -t TAGS < "${TAGS_LIST}"
if ((${#TAGS[@]} == 0)); then
  echo "Empty LSST tag table list: ${TAGS_LIST}" >&2
  exit 1
  fi
declare -A SEEN=()
for T in "${TAGS[@]}"; do
  if [[ ! "${T}" =~ ^rubin\.tag_[a-z0-9_]+$ ]]; then
    echo "Invalid LSST tag table entry in ${TAGS_LIST}" >&2
    exit 1
    fi
  if [[ -n ${SEEN[$T]+x} ]]; then
    echo "Repeated LSST tag table entry in ${TAGS_LIST}" >&2
    exit 1
    fi
  SEEN[$T]=1
  done
for T in "${TAGS[@]}"; do
  java -jar ~/Lomikel/lib/Lomikel-Janus-${version}.exe.jar -b -s ~/Lomikel/src/work/CC/importTags.groovy -o "cls='${T}',delay=1"
  java -jar ~/Lomikel/lib/Lomikel-Janus-${version}.exe.jar -b -s ~/Lomikel/src/work/CC/importTags.groovy -o "cls='${T}',delay=2"
  done
java -jar ~/Lomikel/lib/Lomikel-Janus-${version}.exe.jar -b -s ~/Lomikel/src/work/CC/processTags.groovy
java -jar ~/Lomikel/lib/Lomikel-Janus-${version}.exe.jar -b -s ~/Lomikel/src/work/CC/cleanTags.groovy

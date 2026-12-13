#!/usr/bin/env bash
# Deploy the presentation/ tree from wireguard-to-tailscale main to
# labs.zahranm.dev/wireguard/deck. Runs from a systemd timer as dev.
set -Eeuo pipefail

REPO=/home/dev/hosted_projects/wireguard-to-tailscale
REMOTE=https://github.com/SulthanZahran1/wireguard-to-tailscale
BRANCH=main
SITE=/home/dev/hosted_projects/labs-site/site/wireguard
RELEASES="$SITE/.deck-releases"
TARGET="$SITE/deck"
STATE=/home/dev/.cache/wireguard-deck-deploy.sha
mkdir -p "$RELEASES" /home/dev/.cache

log() { printf '[%s] %s\n' "$(date -Is)" "$*"; }

if [[ ! -d "$REPO/.git" ]]; then
  log "cloning $REMOTE"
  git clone --depth 1 --branch "$BRANCH" "$REMOTE" "$REPO"
else
  git -C "$REPO" fetch --depth 1 origin "$BRANCH"
fi

sha=$(git -C "$REPO" rev-parse "origin/$BRANCH")
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { log "bad sha: $sha"; exit 1; }

if [[ -f "$STATE" && "$(tr -d '[:space:]' < "$STATE")" == "$sha" ]] \
   && [[ -L "$TARGET" ]] \
   && [[ "$(readlink "$TARGET")" == ".deck-releases/${sha:0:12}" ]] \
   && [[ -f "$RELEASES/${sha:0:12}/.hosted-commit" ]] \
   && [[ "$(tr -d '[:space:]' < "$RELEASES/${sha:0:12}/.hosted-commit")" == "$sha" ]]; then
  exit 0
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git -C "$REPO" archive "$sha" presentation | tar -x -C "$work"
[[ -f "$work/presentation/index.html" ]] || { log "archive missing presentation/index.html"; exit 1; }
[[ -f "$work/presentation/deep-dive.html" ]] || { log "archive missing presentation/deep-dive.html"; exit 1; }

release="$RELEASES/${sha:0:12}"
rm -rf "$release"
mkdir -p "$release"
cp -a "$work/presentation/." "$release/"
printf '%s\n' "$sha" > "$release/.hosted-commit"

if [[ -d "$TARGET" && ! -L "$TARGET" ]]; then
  mv "$TARGET" "$RELEASES/legacy-$(date +%Y%m%dT%H%M%S)"
fi

tmp="$SITE/.deck.swap"
rm -f "$tmp"
ln -s ".deck-releases/${sha:0:12}" "$tmp"
mv -Tf "$tmp" "$TARGET"

find "$RELEASES" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %p\n' 2>/dev/null \
  | sort -rn | tail -n +6 | cut -d' ' -f2- | xargs -r rm -rf

code=$(curl -fsS -o /dev/null -w '%{http_code}' --max-time 20 https://labs.zahranm.dev/wireguard/deck/ || true)
[[ "$code" == 200 ]] || { log "deployed but probe HTTP $code"; exit 1; }
printf '%s\n' "$sha" > "$STATE"
log "deployed ${sha:0:12} ($code)"

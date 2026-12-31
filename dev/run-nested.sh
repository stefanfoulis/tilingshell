#!/usr/bin/env bash
# Runs the built extension (dist/) in a second GNOME Shell with virtual screens.
#
#   dev/run-nested.sh            headless: no window, controlled with dev/nested.py
#   dev/run-nested.sh --devkit   one window per virtual screen, on the current desktop
#                                (move windows with Ctrl+Alt+I/J/K/L)
#
# The sandbox keeps the real session out of reach: the filesystem is read-only,
# /home and /run are empty (no real dconf, session bus or system bus), and there
# is no network. Only the state directory is writable; it is recreated on every
# start. --devkit additionally gets the Wayland socket it needs for its window.
#
# Settings start from dev/settings.ini. SETTINGS=<file> uses another keyfile.
set -euo pipefail

UUID="tilingshell@ferrarodomenico.com"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="${1:---headless}"
STATE="${XDG_RUNTIME_DIR:?}/tilingshell-nested${MODE}"
# Same sizes as the real desk; `dev/nested.py desk` puts them into position.
SCREENS="1920x1080 2560x1080 2560x1080 1080x1920 1920x1080"
# The devkit opens one window per screen. Half size, so that they all fit:
# a window that is too large for its real screen shrinks the virtual one.
[ "$MODE" = --devkit ] && SCREENS="960x540 1280x540 1280x540 540x960 960x540"

[ -f "$REPO/dist/extension.js" ] || { echo "Build first: npm run build" >&2; exit 1; }

exec 9>"$STATE.lock"
flock -n 9 || { echo "Already running: $STATE" >&2; exit 1; }
rm -rf "$STATE"
mkdir -p "$STATE"/{home,run}
chmod 700 "$STATE/run"

args=(
    --ro-bind / / --dev /dev --proc /proc
    --dev-bind-try /dev/dri /dev/dri
    --tmpfs /tmp --tmpfs /run --tmpfs /home
    --bind "$STATE" /tmp/state
    --ro-bind "$REPO/dist" "/tmp/state/home/.local/share/gnome-shell/extensions/$UUID"
    --ro-bind "$REPO/dev/test-control" "/tmp/state/home/.local/share/gnome-shell/extensions/test-control@tilingshell.dev"
    --ro-bind "$REPO/dev" /tmp/dev
    --ro-bind "${SETTINGS:-$REPO/dev/settings.ini}" /tmp/settings.ini
    --unshare-pid --unshare-net --unshare-ipc --die-with-parent --new-session
    --clearenv
    --setenv PATH /usr/bin --setenv LANG "${LANG:-C.UTF-8}"
    --setenv HOME /tmp/state/home --setenv XDG_RUNTIME_DIR /tmp/state/run
    --setenv XDG_SESSION_TYPE wayland --setenv XDG_CURRENT_DESKTOP GNOME
    --setenv SHELL_MODE "$MODE" --setenv SCREENS "$SCREENS"
    --chdir /tmp
)
if [ "$MODE" = --devkit ]; then
    args+=(
        --ro-bind "$XDG_RUNTIME_DIR/${WAYLAND_DISPLAY:-wayland-0}" /tmp/host-wayland
        --setenv WAYLAND_DISPLAY /tmp/host-wayland
    )
fi

# Not exec: the lock on fd 9 is held until the sandbox ends.
bwrap "${args[@]}" /tmp/dev/session.sh

#!/usr/bin/env bash
# Runs inside the sandbox of dev/run-nested.sh; refuses to run anywhere else.
set -euo pipefail
[ "$HOME" = /tmp/state/home ] || { echo "Use dev/run-nested.sh" >&2; exit 1; }

export DBUS_SESSION_BUS_ADDRESS="unix:path=/tmp/state/bus"
dbus-daemon --session --address="$DBUS_SESSION_BUS_ADDRESS" --nofork --nopidfile 2>/tmp/state/dbus.log &
# GNOME Shell does not start without a system bus. This one has no system
# services behind it: no logind, NetworkManager or UPower to act on.
export DBUS_SYSTEM_BUS_ADDRESS="unix:path=/tmp/state/system-bus"
dbus-daemon --session --address="$DBUS_SYSTEM_BUS_ADDRESS" --nofork --nopidfile 2>/tmp/state/system-dbus.log &
until [ -S /tmp/state/bus ] && [ -S /tmp/state/system-bus ]; do sleep 0.1; done

pipewire >/tmp/state/pipewire.log 2>&1 &
wireplumber >/tmp/state/wireplumber.log 2>&1 &

dconf load / < /tmp/settings.ini

shell_args=("$SHELL_MODE" --no-x11 --wayland-display nested-0)
if [ "$SHELL_MODE" = --devkit ]; then
    devkit_args=""
    for screen in $SCREENS; do devkit_args+=" --add-monitor --monitor-size $screen"; done
    # The devkit always opens a first screen by itself.
    shell_args+=(--devkit-args "${devkit_args# --add-monitor }")
    # The screens appear one by one, first with a provisional size: retry until
    # all of them are there and can be arranged.
    (for _ in {1..30}; do sleep 1; python3 /tmp/dev/nested.py --devkit desk && break; done) >/tmp/state/desk.log 2>&1 &
else
    for screen in $SCREENS; do shell_args+=(--virtual-monitor "$screen"); done
fi
exec gnome-shell "${shell_args[@]}" >/tmp/state/shell.log 2>&1

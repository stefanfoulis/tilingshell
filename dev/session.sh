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
    python3 /tmp/dev/nested.py --devkit keep-desk >/tmp/state/desk.log 2>&1 &
    # Two windows to move around, opened once the screens are arranged.
    (until grep -q ^arranged /tmp/state/desk.log; do sleep 0.5; done
     python3 /tmp/dev/nested.py --devkit eval 'Main.overview.hide(); 1'
     export WAYLAND_DISPLAY=nested-0
     gnome-text-editor --new-window & kitty) >/tmp/state/apps.log 2>&1 &
    # The desktop around the devkit catches its own shortcuts first, so windows
    # also move with Ctrl+Alt+I/J/K/L in here.
    for key in up:i left:j down:k right:l; do
        dconf write "/org/gnome/shell/extensions/tilingshell/move-window-${key%:*}" \
            "['<Super><Shift>${key#*:}', '<Control><Alt>${key#*:}']"
    done
    # A screen whose devkit window is hidden is not redrawn, and an animation on
    # it never ends: newly opened windows would stay invisible.
    dconf write /org/gnome/desktop/interface/enable-animations false
else
    for screen in $SCREENS; do shell_args+=(--virtual-monitor "$screen"); done
fi
exec gnome-shell "${shell_args[@]}" >/tmp/state/shell.log 2>&1

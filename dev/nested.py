#!/usr/bin/python3
"""Controls the shell started by dev/run-nested.sh.

nested.py [--devkit] eval '<js>'          run JavaScript in the shell, print the JSON result
nested.py [--devkit] shot out.png         screenshot of all screens
nested.py [--devkit] desk [CONNECTOR...]  arrange the screens like the real desk,
                                          with the named connectors switched off
nested.py [--devkit] screens              list the screens

It only ever connects to the nested shell's own bus, never to the session bus.
"""

import json
import os
import shutil
import sys

import gi

gi.require_version("Gio", "2.0")
from gi.repository import Gio, GLib

# Positions for the SCREENS of run-nested.sh, by (width, height); equal sizes are
# used up in connector order. The devkit's screens are half as large.
DESK = [
    ((1920, 1080), (0, 0)),
    ((2560, 1080), (1920, 0)),
    ((2560, 1080), (1920, 1080)),
    ((1080, 1920), (4480, 0)),
    ((1920, 1080), (0, 1080)),
]

DISPLAY = ("org.gnome.Mutter.DisplayConfig", "/org/gnome/Mutter/DisplayConfig", "org.gnome.Mutter.DisplayConfig")
SHELL = ("org.gnome.Shell", "/org/gnome/Shell", "org.gnome.Shell")
SHOT = ("org.gnome.Shell.Screenshot", "/org/gnome/Shell/Screenshot", "org.gnome.Shell.Screenshot")

args = sys.argv[1:]
mode = "--headless"
if args[:1] == ["--devkit"]:
    mode = args.pop(0)
if not args:
    sys.exit(__doc__)
inside_sandbox = os.environ["HOME"] == "/tmp/state/home"
state = "/tmp/state" if inside_sandbox else f"{os.environ['XDG_RUNTIME_DIR']}/tilingshell-nested{mode}"
bus = Gio.DBusConnection.new_for_address_sync(
    f"unix:path={state}/bus",
    Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION,
    None,
    None,
)


def call(target, method, params=None):
    return bus.call_sync(*target, method, params, None, Gio.DBusCallFlags.NONE, 20000, None).unpack()


def screens():
    serial, monitors, logical, _ = call(DISPLAY, "GetCurrentState")
    return serial, monitors, logical


def arrange(off):
    serial, monitors, _ = screens()
    scale = 2 if mode == "--devkit" else 1
    slots = [((w // scale, h // scale), (x // scale, y // scale)) for (w, h), (x, y) in DESK]
    primary = slots[1][1]
    if len(monitors) != len(slots):
        sys.exit(f"{len(monitors)} of {len(slots)} screens connected")
    config = []
    for spec, modes, _ in sorted(monitors, key=lambda m: m[0][0]):
        mode_id, width, height = next(m[:3] for m in modes if m[6].get("is-current") or m[6].get("is-preferred"))
        slot = next((s for s in slots if s[0] == (width, height)), None)
        if slot is None:
            sys.exit(f"{spec[0]} has an unexpected size: {width}x{height}")
        slots.remove(slot)
        if spec[0] in off:
            continue
        x, y = slot[1]
        config.append((x, y, 1.0, 0, (x, y) == primary, [(spec[0], mode_id, {})]))
    if not any(c[4] for c in config):
        config[0] = (*config[0][:4], True, config[0][5])
    call(DISPLAY, "ApplyMonitorsConfig", GLib.Variant("(uua(iiduba(ssa{sv}))a{sv})", (serial, 1, config, {})))


command, *rest = args
if command == "eval":
    ok, result = call(SHELL, "Eval", GLib.Variant("(s)", (rest[0],)))
    print(json.dumps(json.loads(result), indent=1) if ok and result else result)
    sys.exit(not ok)
elif command == "shot":
    ok, _ = call(SHOT, "Screenshot", GLib.Variant("(bbs)", (True, False, "/tmp/state/shot.png")))
    shutil.move(f"{state}/shot.png", rest[0])
    sys.exit(not ok)
elif command == "desk":
    arrange(rest)
elif command == "screens":
    _, monitors, logical = screens()
    for x, y, scale, transform, primary, specs, _ in logical:
        print(x, y, scale, transform, "primary" if primary else "-", *specs[0])
else:
    sys.exit(__doc__)

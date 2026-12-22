#!/usr/bin/env bash
# Builds this fork and installs it over the EGO-installed extension, so
# Stefan's tweaks (see the `tweaks` branch) replace the stock build.
#
# Bumps the installed metadata.json "version" above any EGO release so
# GNOME Shell's update check never thinks extensions.gnome.org has a newer
# version and silently overwrites this build.
set -euo pipefail

UUID="tilingshell@ferrarodomenico.com"
LOCAL_VERSION=9077

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
INSTALL_DIR="$HOME/.local/share/gnome-shell/extensions/$UUID"
BACKUP_DIR="$HOME/.local/share/gnome-shell/extensions-backup/${UUID}-18.0-ego"

cd "$REPO_DIR"
npm run build

# Keep one copy of the original EGO build, outside the extensions dir so
# GNOME never loads it. Only taken once: on later runs INSTALL_DIR already
# holds our own build, not the EGO one.
if [ -d "$INSTALL_DIR" ] && [ ! -d "$BACKUP_DIR" ]; then
    mkdir -p "$(dirname "$BACKUP_DIR")"
    cp -a "$INSTALL_DIR" "$BACKUP_DIR"
fi

rm -rf "$INSTALL_DIR"
mkdir -p "$INSTALL_DIR"
cp -a dist/. "$INSTALL_DIR/"

# `npm run build` already compiles resources/schemas into dist/schemas, but
# recompile in place in case the installed copy is ever edited by hand.
glib-compile-schemas "$INSTALL_DIR/schemas" --targetdir="$INSTALL_DIR/schemas"

sed -i "s/\"version\": [0-9]\+/\"version\": $LOCAL_VERSION/" "$INSTALL_DIR/metadata.json"

echo "Installed $UUID version $LOCAL_VERSION to $INSTALL_DIR"
echo "EGO backup (if any was taken): $BACKUP_DIR"

import { Adw, Gio, Gtk } from './gi/prefs';
import { gettext as _ } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import Layout from './components/layout/Layout';
import Settings from './settings/settings';
import { getActiveLayout, getAllowedLayouts } from './settings/screenLayouts';
import { buildScreenKeys, buildScreenMap, Screen } from './utils/screenMap';
import SignalHandling from './utils/signalHandling';

const DISPLAY_CONFIG = 'org.gnome.Mutter.DisplayConfig';
const DISPLAY_CONFIG_PATH = '/org/gnome/Mutter/DisplayConfig';
const LAYOUT_MODE_LOGICAL = 1;

const MAP_MAX_WIDTH = 540;
const MAP_MAX_HEIGHT = 220;
const MAP_BOX_BORDER = 2; // must match the border width of .screen-map button
const LAYOUT_WIDTH = 96;
const LAYOUT_HEIGHT = 54;
const TILES_GAP = 2;

type MonitorId = [
    connector: string,
    vendor: string,
    product: string,
    serial: string,
];
// what org.gnome.Mutter.DisplayConfig.GetCurrentState returns
type DisplayState = [
    serial: number,
    monitors: [
        id: MonitorId,
        modes: [
            id: string,
            width: number,
            height: number,
            refreshRate: number,
            preferredScale: number,
            supportedScales: number[],
            properties: { 'is-current'?: boolean },
        ][],
        properties: { 'display-name': string },
    ][],
    logicalMonitors: [
        x: number,
        y: number,
        scale: number,
        transform: number,
        isPrimary: boolean,
        monitors: MonitorId[],
        properties: object,
    ][],
    properties: { 'layout-mode': number },
];

/** The same screens as `getScreens()` of the extension. */
function readScreens(): Screen[] {
    const [, monitors, logicalMonitors, properties] = Gio.DBus.session
        .call_sync(
            DISPLAY_CONFIG,
            DISPLAY_CONFIG_PATH,
            DISPLAY_CONFIG,
            'GetCurrentState',
            null,
            null,
            Gio.DBusCallFlags.NONE,
            -1,
            null,
        )
        .recursiveUnpack() as DisplayState;
    const keys = buildScreenKeys(
        monitors.map(([[connector, vendor, product, serial]]) => ({
            connector,
            vendor,
            product,
            serial,
        })),
    );

    return logicalMonitors.map(([x, y, scale, transform, , ids], index) => {
        const [connector] = ids[0];
        const [, modes, { 'display-name': name }] = monitors.find(
            ([id]) => id[0] === connector,
        )!;
        const [, modeWidth, modeHeight] = modes.find(
            (mode) => mode[6]['is-current'],
        )!;
        const pixelsPerUnit =
            properties['layout-mode'] === LAYOUT_MODE_LOGICAL ? scale : 1;
        const width = Math.round(modeWidth / pixelsPerUnit);
        const height = Math.round(modeHeight / pixelsPerUnit);
        // the odd transforms are the ones rotated by 90 and 270 degrees
        const isRotated = transform % 2 === 1;
        return {
            index,
            key: keys.get(connector)!,
            connector,
            name,
            x,
            y,
            width: isRotated ? height : width,
            height: isRotated ? width : height,
        };
    });
}

function buildLayoutPreview(
    layout: Layout,
    width: number,
    height: number,
): Gtk.Fixed {
    const preview = new Gtk.Fixed({
        widthRequest: width,
        heightRequest: height,
        halign: Gtk.Align.CENTER,
        valign: Gtk.Align.CENTER,
        cssClasses: ['layout-preview'],
    });
    layout.tiles.forEach((tile) => {
        const x = Math.round(tile.x * width);
        const y = Math.round(tile.y * height);
        const right = Math.round((tile.x + tile.width) * width);
        const bottom = Math.round((tile.y + tile.height) * height);
        const box = new Gtk.Box({
            widthRequest: right - x - (right < width ? TILES_GAP : 0),
            heightRequest: bottom - y - (bottom < height ? TILES_GAP : 0),
            cssClasses: ['tile'],
        });
        preview.put(box, x, y);
    });
    return preview;
}

/** The section to choose which layouts are offered on each screen. */
export default class ScreenLayoutsPrefs {
    private readonly _signals: SignalHandling;
    private readonly _monitorsChangedId: number;

    private _screens: Screen[];
    private _layouts: Layout[];
    private _selected: Screen;

    private _map: Adw.Bin;
    private _title: Gtk.Label;
    private _layoutsBox: Gtk.FlowBox;
    private _checks: Gtk.CheckButton[];
    private _rememberedGroup: Adw.PreferencesGroup;
    private _rememberedRows: Adw.ActionRow[];

    constructor(page: Adw.PreferencesPage) {
        this._screens = readScreens();
        [this._selected] = this._screens;
        this._layouts = Settings.get_layouts_json();
        this._checks = [];
        this._rememberedRows = [];

        const group = new Adw.PreferencesGroup({
            title: _('Screens'),
            description: _('Choose which layouts are offered on each screen'),
        });
        page.add(group);
        this._map = new Adw.Bin({
            halign: Gtk.Align.CENTER,
            cssClasses: ['screen-map'],
        });
        group.add(this._map);
        this._title = new Gtk.Label({
            marginTop: 12,
            marginBottom: 12,
            cssClasses: ['heading'],
        });
        group.add(this._title);
        this._layoutsBox = new Gtk.FlowBox({
            selectionMode: Gtk.SelectionMode.NONE,
            halign: Gtk.Align.CENTER,
            maxChildrenPerLine: 4,
            columnSpacing: 12,
            rowSpacing: 12,
        });
        group.add(this._layoutsBox);

        this._rememberedGroup = new Adw.PreferencesGroup({
            description: _('Remembered screens that are not in use'),
        });
        page.add(this._rememberedGroup);

        this._draw();

        this._signals = new SignalHandling();
        this._signals.connect(
            Settings,
            Settings.KEY_SETTING_LAYOUTS_JSON,
            () => {
                this._layouts = Settings.get_layouts_json();
                this._draw();
            },
        );
        this._signals.connect(Settings, Settings.KEY_SCREEN_LAYOUTS, () =>
            this._drawMap(),
        );
        this._signals.connect(
            Settings,
            Settings.KEY_SCREEN_ALLOWED_LAYOUTS,
            () => {
                this._drawMap();
                this._updateChecks();
                this._drawRemembered();
            },
        );
        this._monitorsChangedId = Gio.DBus.session.signal_subscribe(
            DISPLAY_CONFIG,
            DISPLAY_CONFIG,
            'MonitorsChanged',
            DISPLAY_CONFIG_PATH,
            null,
            Gio.DBusSignalFlags.NONE,
            () => {
                const screens = readScreens();
                // there are no screens at all while they are asleep
                if (screens.length === 0) return;
                this._screens = screens;
                this._draw();
            },
        );
    }

    public destroy() {
        this._signals.disconnect();
        Gio.DBus.session.signal_unsubscribe(this._monitorsChangedId);
    }

    private _draw() {
        this._selected =
            this._screens.find((s) => s.key === this._selected.key) ??
            this._screens[0];
        this._drawMap();
        this._drawLayouts();
        this._drawRemembered();
    }

    private _drawMap() {
        const { width, height, boxes } = buildScreenMap(
            this._screens,
            MAP_MAX_WIDTH,
            MAP_MAX_HEIGHT,
        );
        const map = new Gtk.Fixed({
            widthRequest: width,
            heightRequest: height,
        });
        let firstButton: Gtk.ToggleButton | null = null;
        this._screens.forEach((screen, i) => {
            const box = boxes[i];
            const content = new Gtk.Overlay({
                child: buildLayoutPreview(
                    getActiveLayout(screen.key, this._layouts),
                    box.width - 2 * MAP_BOX_BORDER,
                    box.height - 2 * MAP_BOX_BORDER,
                ),
            });
            content.add_overlay(
                new Gtk.Label({
                    label: `${screen.index + 1}`,
                    halign: Gtk.Align.CENTER,
                    valign: Gtk.Align.CENTER,
                    cssClasses: ['number'],
                }),
            );
            const button = new Gtk.ToggleButton({
                child: content,
                widthRequest: box.width,
                heightRequest: box.height,
                active: screen === this._selected,
                tooltipText: `${screen.name} · ${screen.connector}`,
            });
            button.set_group(firstButton);
            firstButton ??= button;
            button.connect('toggled', () => {
                if (!button.active) return;
                this._selected = screen;
                this._drawLayouts();
            });
            map.put(button, box.x, box.y);
        });
        this._map.set_child(map);
    }

    private _drawLayouts() {
        this._layoutsBox.remove_all();
        const { index, name, connector } = this._selected;
        this._title.set_label(`${index + 1} · ${name} · ${connector}`);
        this._checks = this._layouts.map((layout) => {
            const check = new Gtk.CheckButton({
                child: buildLayoutPreview(layout, LAYOUT_WIDTH, LAYOUT_HEIGHT),
            });
            check.connect('toggled', () => this._onToggled(layout, check));
            // the check button takes the focus, not the item around it
            this._layoutsBox.append(
                new Gtk.FlowBoxChild({ child: check, focusable: false }),
            );
            return check;
        });
        this._updateChecks();
    }

    private _updateChecks() {
        const allowed = getAllowedLayouts(this._selected.key, this._layouts);
        this._checks.forEach((check, i) => {
            const isAllowed = allowed.includes(this._layouts[i]);
            check.set_active(isAllowed);
            // a screen needs at least one layout
            check.set_sensitive(!isAllowed || allowed.length > 1);
        });
    }

    private _onToggled(layout: Layout, check: Gtk.CheckButton) {
        const { key } = this._selected;
        const allowed = getAllowedLayouts(key, this._layouts);
        // nothing to save if `_updateChecks` made it follow the settings
        if (allowed.includes(layout) === check.active) return;

        const newAllowed = this._layouts.filter((lay) =>
            lay === layout ? check.active : allowed.includes(lay),
        );
        const allowedByScreen = Settings.get_screen_allowed_layouts();
        // no entry means that all layouts are offered, including future ones
        if (newAllowed.length === this._layouts.length)
            delete allowedByScreen[key];
        else allowedByScreen[key] = newAllowed.map((lay) => lay.id);
        Settings.save_screen_allowed_layouts(allowedByScreen);
    }

    private _drawRemembered() {
        this._rememberedRows.forEach((row) =>
            this._rememberedGroup.remove(row),
        );
        this._rememberedRows = Object.keys(
            Settings.get_screen_allowed_layouts(),
        )
            .filter((key) => !this._screens.some((s) => s.key === key))
            .map((key) => {
                const row = new Adw.ActionRow({ useMarkup: false, title: key });
                const button = new Gtk.Button({
                    label: _('Forget'),
                    valign: Gtk.Align.CENTER,
                });
                button.connect('clicked', () => this._forget(key));
                row.add_suffix(button);
                this._rememberedGroup.add(row);
                return row;
            });
        this._rememberedGroup.set_visible(this._rememberedRows.length > 0);
    }

    private _forget(key: string) {
        const active = Settings.get_screen_layouts();
        delete active[key];
        Settings.save_screen_layouts(active);

        const allowed = Settings.get_screen_allowed_layouts();
        delete allowed[key];
        Settings.save_screen_allowed_layouts(allowed);
    }
}

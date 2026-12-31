import { registerGObjectClass } from '../utils/gjs';
import Layout from '../components/layout/Layout';
import Settings from '../settings/settings';
import SignalHandling from './signalHandling';
import { GObject, Gio } from '../gi/ext';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { getScreens } from './screens';
import { Screen } from './screenMap';
import {
    forgetDeletedLayouts,
    getActiveLayout,
    getAllowedLayouts,
} from '../settings/screenLayouts';

export default class GlobalState extends GObject.Object {
    static { registerGObjectClass(this, {
        GTypeName: 'GlobalState',
        Signals: {
            'layouts-changed': {
                param_types: [],
            },
        },
        Properties: {
            tilePreviewAnimationTime: GObject.ParamSpec.uint(
                'tilePreviewAnimationTime',
                'tilePreviewAnimationTime',
                'Animation time of tile previews in milliseconds',
                GObject.ParamFlags.READWRITE,
                0,
                2000,
                100,
            ),
        },
    })};

    // emitted when the layouts, the screens or the layouts of a screen change
    public static SIGNAL_LAYOUTS_CHANGED = 'layouts-changed';

    private static _instance: GlobalState | null;

    private _signals: SignalHandling;
    private _layouts: Layout[];
    private _tilePreviewAnimationTime: number;
    private _screens: Screen[];

    static get(): GlobalState {
        if (!this._instance) this._instance = new GlobalState();

        return this._instance;
    }

    static destroy() {
        if (this._instance) {
            this._instance._signals.disconnect();
            this._instance._layouts = [];
            this._instance = null;
        }
    }

    constructor() {
        super();

        this._signals = new SignalHandling();
        this._layouts = Settings.get_layouts_json();
        this._tilePreviewAnimationTime = 100;
        this._screens = getScreens();
        this._migrateSelectedLayouts();

        Settings.bind(
            Settings.KEY_TILE_PREVIEW_ANIMATION_TIME,
            this,
            'tilePreviewAnimationTime',
            Gio.SettingsBindFlags.GET,
        );
        this._signals.connect(
            Settings,
            Settings.KEY_SETTING_LAYOUTS_JSON,
            () => {
                this._layouts = Settings.get_layouts_json();
                this.emit(GlobalState.SIGNAL_LAYOUTS_CHANGED);
            },
        );

        this._signals.connect(Settings, Settings.KEY_SCREEN_LAYOUTS, () =>
            this.emit(GlobalState.SIGNAL_LAYOUTS_CHANGED),
        );
        this._signals.connect(
            Settings,
            Settings.KEY_SCREEN_ALLOWED_LAYOUTS,
            () => this.emit(GlobalState.SIGNAL_LAYOUTS_CHANGED),
        );
        this._signals.connect(Main.layoutManager, 'monitors-changed', () => {
            this._screens = getScreens();
            this.emit(GlobalState.SIGNAL_LAYOUTS_CHANGED);
        });
    }

    // Fill the layouts of the screens from the setting of the original extension,
    // which has a list for each workspace with a layout for each monitor index.
    private _migrateSelectedLayouts() {
        if (Settings.gioSetting.get_user_value(Settings.KEY_SCREEN_LAYOUTS))
            return;

        const [firstWorkspace] = Settings.get_selected_layouts();
        if (!firstWorkspace) return;

        Settings.save_screen_layouts(
            Object.fromEntries(
                this._screens
                    .slice(0, firstWorkspace.length)
                    .map(({ key, index }) => [key, firstWorkspace[index]]),
            ),
        );
    }

    get screens(): Screen[] {
        return this._screens;
    }

    get layouts(): Layout[] {
        return this._layouts;
    }

    public addLayout(newLay: Layout) {
        this._layouts.push(newLay);
        // easy way to trigger save and signal emission
        this.layouts = this._layouts;
    }

    public deleteLayout(layoutToDelete: Layout) {
        const layFoundIndex = this._layouts.findIndex(
            (lay) => lay.id === layoutToDelete.id,
        );
        if (layFoundIndex === -1) return;

        this._layouts.splice(layFoundIndex, 1);

        // easy way to trigger a save and emit layouts-changed signal
        this.layouts = this._layouts;

        forgetDeletedLayouts(this._layouts);
    }

    public editLayout(newLay: Layout) {
        const layFoundIndex = this._layouts.findIndex(
            (lay) => lay.id === newLay.id,
        );
        if (layFoundIndex === -1) return;

        this._layouts[layFoundIndex] = newLay;
        // easy way to trigger save and signal emission
        this.layouts = this._layouts;
    }

    public swapLayouts(first: number, second: number) {
        const tmp = this._layouts[first];
        this._layouts[first] = this._layouts[second];
        this._layouts[second] = tmp;
        // easy way to trigger save and signal emission
        this.layouts = this._layouts;
    }

    set layouts(layouts: Layout[]) {
        this._layouts = layouts;
        Settings.save_layouts_json(layouts);
        this.emit(GlobalState.SIGNAL_LAYOUTS_CHANGED);
    }

    public getAllowedLayoutsOfMonitor(monitorIndex: number): Layout[] {
        return getAllowedLayouts(this._screens[monitorIndex]?.key, this._layouts);
    }

    public getSelectedLayoutOfMonitor(monitorIndex: number): Layout {
        return getActiveLayout(this._screens[monitorIndex]?.key, this._layouts);
    }

    public get tilePreviewAnimationTime(): number {
        return this._tilePreviewAnimationTime;
    }

    public set tilePreviewAnimationTime(value: number) {
        this._tilePreviewAnimationTime = value;
    }

    public setSelectedLayoutOfMonitor(
        layoutToSelectId: string,
        monitorIndex: number,
    ) {
        const screen = this._screens[monitorIndex];
        if (!screen) return;

        Settings.save_screen_layouts({
            ...Settings.get_screen_layouts(),
            [screen.key]: layoutToSelectId,
        });
    }
}

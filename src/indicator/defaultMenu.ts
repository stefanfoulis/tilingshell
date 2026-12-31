import { St, Clutter } from '../gi/ext';
import SignalHandling from '../utils/signalHandling';
import Indicator from './indicator';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {
    enableScalingFactorSupport,
    getMonitorScalingFactor,
} from '../utils/ui';
import Settings from '../settings/settings';
import GlobalState from '../utils/globalState';
import CurrentMenu from './currentMenu';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import LayoutButton from './layoutButton';
import ScreenMap from './screenMap';
import ScreenHighlight from './screenHighlight';
import { _ } from '../translations';
import { widgetOrientation } from '../utils/gnomesupport';
import { createButton, createIconButton } from './utils';
import { Screen } from '../utils/screenMap';

const LAYOUT_HEIGHT: number = 36;
const LAYOUT_WIDTH: number = 64; // 16:9 ratio. -> (16*layoutHeight) / 9 and then rounded to int
const GAPS = 2;

export default class DefaultMenu implements CurrentMenu {
    private readonly _signals: SignalHandling;
    private readonly _indicator: Indicator;
    private readonly _menu: PopupMenu.PopupMenu;

    private _container: St.BoxLayout;
    private _mapBox: St.BoxLayout | null;
    private _screenMap: ScreenMap | null;
    private _layoutsBox: St.BoxLayout | null;
    private _activeLayoutButton: LayoutButton | null;
    private _highlight: ScreenHighlight;
    private _selectedScreenKey: string | undefined;
    private _enableScalingFactor: boolean;
    private _children: St.Widget[];
    private _openPrefsFn: () => void;

    constructor(indicator: Indicator, enableScalingFactor: boolean, openPrefsFn: () => void) {
        this._indicator = indicator;
        this._menu = indicator.menu as PopupMenu.PopupMenu;
        this._signals = new SignalHandling();
        this._openPrefsFn = openPrefsFn;
        this._enableScalingFactor = enableScalingFactor;
        this._children = [];
        this._mapBox = null;
        this._screenMap = null;
        this._layoutsBox = null;
        this._activeLayoutButton = null;
        const layoutsPopupMenu = new PopupMenu.PopupBaseMenuItem({
            style_class: 'indicator-menu-item',
            // a click next to a button must not close the menu
            activate: false,
            // the keyboard can only reach the buttons if the item has no focus itself
            can_focus: false,
        });
        this._children.push(layoutsPopupMenu);
        this._container = new St.BoxLayout({
            xAlign: Clutter.ActorAlign.CENTER,
            yAlign: Clutter.ActorAlign.CENTER,
            xExpand: true,
            yExpand: true,
            styleClass: 'default-menu-container',
            ...widgetOrientation(true),
        });
        layoutsPopupMenu.add_child(this._container);
        this._menu.addMenuItem(layoutsPopupMenu);

        this._highlight = new ScreenHighlight(this._menu.actor);

        this._draw();
        this._signals.connect(
            GlobalState.get(),
            GlobalState.SIGNAL_LAYOUTS_CHANGED,
            () => this._draw(),
        );
        this._signals.connect(Settings, Settings.KEY_INNER_GAPS, () =>
            this._draw(),
        );
        this._signals.connect(
            this._menu,
            'open-state-changed',
            (_menu: PopupMenu.PopupMenu, isOpen: boolean) => {
                if (isOpen) this._selectScreen(this._getMenuScreen());
                else this._highlight.hide();
            },
        );

        const buttonsPopupMenu = this._buildEditingButtonsRow();
        this._menu.addMenuItem(buttonsPopupMenu);
        this._children.push(buttonsPopupMenu);
    }

    // the screen where the menu opens
    private _getMenuScreen(): Screen | undefined {
        return GlobalState.get().screens[
            Main.layoutManager.findIndexForActor(this._indicator)
        ];
    }

    private _draw() {
        // picking a layout redraws the open menu: it must neither resize under
        // the pointer nor lose the keyboard focus
        const openWidth = this._menu.isOpen ? this._mapBox?.width : undefined;
        const focus = global.stage.get_key_focus();
        const hadFocus = focus !== null && this._container.contains(focus);

        this._container.destroy_all_children();
        this._highlight.hide();
        this._mapBox = null;
        this._screenMap = null;

        const screens = GlobalState.get().screens;
        const menuScreen = this._getMenuScreen();
        if (this._enableScalingFactor && menuScreen) {
            enableScalingFactorSupport(
                this._container,
                getMonitorScalingFactor(menuScreen.index),
            );
        }

        if (screens.length > 1) {
            const mapBox = new St.BoxLayout();
            if (openWidth) mapBox.set_width(openWidth);
            this._container.add_child(mapBox);
            this._mapBox = mapBox;
            this._screenMap = new ScreenMap({
                parent: mapBox,
                screens,
                gapSize: this._gapSize,
                onSelect: (screen) => {
                    // fewer layouts must not shrink the menu, it would move
                    // the map away from under the pointer
                    mapBox.set_width(mapBox.width);
                    this._selectScreen(screen);
                },
                onHighlight: (screen) => {
                    // the boxes still get the pointer while the menu fades out
                    if (screen && this._menu.isOpen)
                        this._highlight.showOn(screen);
                    else this._highlight.hide();
                },
            });
        }

        this._layoutsBox = new St.BoxLayout({
            xAlign: Clutter.ActorAlign.CENTER,
            xExpand: true,
            style: 'spacing: 8px',
            ...widgetOrientation(true),
        });
        this._container.add_child(this._layoutsBox);
        this._selectScreen(
            screens.find((s) => s.key === this._selectedScreenKey) ??
                menuScreen,
        );
        if (hadFocus) this._activeLayoutButton?.grab_key_focus();
    }

    private get _gapSize(): number {
        return Settings.get_inner_gaps(1).top > 0 ? GAPS : 0;
    }

    private _selectScreen(screen: Screen | undefined) {
        this._layoutsBox?.destroy_all_children();
        this._activeLayoutButton = null;
        // there are no screens at all while they are asleep
        if (!screen) return;

        this._selectedScreenKey = screen.key;
        this._screenMap?.select(screen);
        if (this._screenMap) {
            this._layoutsBox?.add_child(
                new St.Label({
                    text: `${screen.index + 1} · ${screen.name} · ${screen.connector}`,
                    styleClass: 'monitor-layouts-title',
                    xAlign: Clutter.ActorAlign.CENTER,
                }),
            );
        }

        const row = new St.BoxLayout({
            xAlign: Clutter.ActorAlign.CENTER,
            styleClass: 'layouts-box-layout',
        });
        this._layoutsBox?.add_child(row);
        const state = GlobalState.get();
        const active = state.getSelectedLayoutOfMonitor(screen.index);
        state.getAllowedLayoutsOfMonitor(screen.index).forEach((lay) => {
            const btn = new LayoutButton(
                row,
                lay,
                this._gapSize,
                LAYOUT_HEIGHT,
                LAYOUT_WIDTH,
            );
            btn.set_can_focus(true);
            btn.set_checked(lay === active);
            if (lay === active) this._activeLayoutButton = btn;
            btn.connect(
                'clicked',
                () =>
                    !btn.checked &&
                    this._indicator.selectLayoutOnClick(screen.index, lay.id),
            );
        });
    }

    private _buildEditingButtonsRow() {
        const buttonsBoxLayout = new St.BoxLayout({
            xAlign: Clutter.ActorAlign.CENTER,
            yAlign: Clutter.ActorAlign.CENTER,
            xExpand: true,
            yExpand: true,
            styleClass: 'buttons-box-layout',
        });

        const editLayoutsBtn = createButton(
            'edit-symbolic',
            `${_('Edit Layouts')}...`,
            this._indicator.path,
        );
        editLayoutsBtn.connect('clicked', () =>
            this._indicator.openLayoutEditor(),
        );
        buttonsBoxLayout.add_child(editLayoutsBtn);
        const newLayoutBtn = createButton(
            'add-symbolic',
            `${_('New Layout')}...`,
            this._indicator.path,
        );
        newLayoutBtn.connect('clicked', () =>
            this._indicator.newLayoutOnClick(true),
        );
        buttonsBoxLayout.add_child(newLayoutBtn);

        const prefsBtn = createIconButton(
            'prefs-symbolic',
            this._indicator.path,
        );
        prefsBtn.connect('clicked', () => {
            this._openPrefsFn();
            this._indicator.menu.toggle();
        });
        buttonsBoxLayout.add_child(prefsBtn);

        const buttonsPopupMenu = new PopupMenu.PopupBaseMenuItem({
            style_class: 'indicator-menu-item',
            activate: false,
            can_focus: false,
        });
        buttonsPopupMenu.add_child(buttonsBoxLayout);

        return buttonsPopupMenu;
    }

    public destroy() {
        this._signals.disconnect();
        this._children.forEach((c) => c.destroy());
        this._children = [];
        this._highlight.destroy();
    }
}

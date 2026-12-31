import { registerGObjectClass } from '../utils/gjs';
import { St, Clutter } from '../gi/ext';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { Screen } from '../utils/screenMap';

/** Frames a real screen and shows its number. It never takes input. */
export default class ScreenHighlight extends St.Bin {
    static { registerGObjectClass(this) }

    private _label: St.Label;

    constructor(menuActor: Clutter.Actor) {
        super({ styleClass: 'screen-highlight', visible: false });
        this._label = new St.Label({
            styleClass: 'screen-highlight-number',
            xAlign: Clutter.ActorAlign.CENTER,
            yAlign: Clutter.ActorAlign.CENTER,
        });
        this.set_child(this._label);
        // above the windows, but it must not cover the menu
        Main.uiGroup.insert_child_below(this, menuActor);
    }

    public showOn(screen: Screen) {
        this._label.set_text(`${screen.index + 1}`);
        this.set_position(screen.x, screen.y);
        this.set_size(screen.width, screen.height);
        this.show();
    }
}

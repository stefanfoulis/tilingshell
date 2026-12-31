import { registerGObjectClass } from '../utils/gjs';
import { St, Clutter } from '../gi/ext';
import GlobalState from '../utils/globalState';
import { buildScreenMap, Screen } from '../utils/screenMap';
import { getScalingFactorOf } from '../utils/ui';
import LayoutButton from './layoutButton';

const MAX_WIDTH = 420;
const MAX_HEIGHT = 180;
const BOX_BORDER = 2; // must match the border width of .screen-map-box

/** The screens in their real arrangement, each with its number and layout. */
export default class ScreenMap extends St.Widget {
    static { registerGObjectClass(this) }

    private _boxes: LayoutButton[];

    constructor(params: {
        parent: Clutter.Actor;
        screens: Screen[];
        gapSize: number;
        onSelect: (_screen: Screen) => void;
        onHighlight: (_screen: Screen | null) => void;
    }) {
        super({ xExpand: true, xAlign: Clutter.ActorAlign.CENTER });
        params.parent.add_child(this);

        const [, scalingFactor] = getScalingFactorOf(this);
        const { width, height, boxes } = buildScreenMap(
            params.screens,
            MAX_WIDTH,
            MAX_HEIGHT,
        );
        this.set_size(width * scalingFactor, height * scalingFactor);

        this._boxes = params.screens.map((screen, i) => {
            const contentWidth = boxes[i].width - 2 * BOX_BORDER;
            const contentHeight = boxes[i].height - 2 * BOX_BORDER;
            const box = new LayoutButton(
                this,
                GlobalState.get().getSelectedLayoutOfMonitor(screen.index),
                params.gapSize,
                contentHeight,
                contentWidth,
            );
            box.add_style_class_name('screen-map-box');
            box.set_position(
                boxes[i].x * scalingFactor,
                boxes[i].y * scalingFactor,
            );
            box.set_can_focus(true);
            box.set_accessible_name(
                `${screen.index + 1} ${screen.name} ${screen.connector}`,
            );
            box.child.add_child(
                new St.Bin({
                    width: contentWidth * scalingFactor,
                    height: contentHeight * scalingFactor,
                    child: new St.Label({
                        text: `${screen.index + 1}`,
                        styleClass: 'screen-map-number',
                        xAlign: Clutter.ActorAlign.CENTER,
                        yAlign: Clutter.ActorAlign.CENTER,
                    }),
                }),
            );

            box.connect('clicked', () => params.onSelect(screen));
            // not `hover`: it is also set on a box that is drawn under a resting
            // pointer, for example after a monitor change
            box.connect('motion-event', () => {
                params.onHighlight(screen);
                return Clutter.EVENT_PROPAGATE;
            });
            box.connect('leave-event', () => {
                params.onHighlight(null);
                return Clutter.EVENT_PROPAGATE;
            });
            box.connect('key-focus-in', () => params.onHighlight(screen));
            box.connect('key-focus-out', () => params.onHighlight(null));
            return box;
        });
    }

    public select(screen: Screen) {
        this._boxes.forEach((box, index) =>
            box.set_checked(index === screen.index),
        );
    }
}

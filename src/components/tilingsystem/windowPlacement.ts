import { GLib, Meta, Mtk } from '../../gi/ext';
import SignalHandling from '../../utils/signalHandling';
import { KeyBindingsDirection } from '../../keybindings';
import { getLevel, isHorizontal } from '../../utils/directions';
import ExtendedWindow from './extendedWindow';

// How long the frame may keep changing in response to a move, in microseconds.
const SETTLE_TIME = 1_000_000;

/**
 * Remembers where a window was tiled and whether it still sits there.
 *
 * On Wayland a window takes its new frame only once the client has answered,
 * and the client may choose another size than requested (minimum size, terminal
 * cells). The frame the window rests at is therefore learned from the changes
 * that follow the move. Any other change means it was moved or resized.
 */
export default class WindowPlacement {
    private readonly _window: Meta.Window;
    private readonly _signals: SignalHandling;

    private _region: Mtk.Rectangle;
    private _target: Mtk.Rectangle;
    private _restingFrame: Mtk.Rectangle;
    private _settlesUntil: number;
    private _hasArrived: boolean;
    private _isIntact: boolean;
    private _level: { horizontal: boolean; value: number } | undefined;

    private constructor(
        window: Meta.Window,
        region: Mtk.Rectangle,
        target: Mtk.Rectangle,
    ) {
        this._window = window;
        this._signals = new SignalHandling();
        this._region = region;
        this._target = target;
        this._restingFrame = window.get_frame_rect().copy();
        this._settlesUntil = 0;
        this._hasArrived = false;
        this._isIntact = true;
    }

    /**
     * Records that the window has just been told to move to its tile.
     * @param region the area of the tile or tiles, including the gaps
     * @param target the requested frame
     * @param movement for keyboard moves, the direction and the level at which
     * the window moves
     */
    public static record(
        window: Meta.Window,
        region: Mtk.Rectangle,
        target: Mtk.Rectangle,
        movement?: { direction: KeyBindingsDirection; level: number },
    ) {
        const extWin = window as ExtendedWindow;
        if (!extWin.placement) {
            extWin.placement = new WindowPlacement(window, region, target);
            extWin.placement._watch();
        }
        const placement = extWin.placement;
        const frame = window.get_frame_rect();
        placement._region = region.copy();
        placement._target = target.copy();
        placement._restingFrame = frame.copy();
        placement._settlesUntil = GLib.get_monotonic_time() + SETTLE_TIME;
        placement._hasArrived = placement._isAtTarget(frame);
        placement._isIntact = true;
        placement._level = movement && {
            horizontal: isHorizontal(movement.direction),
            value: movement.level,
        };
    }

    /** Resumes watching the windows tiled before the extension was disabled. */
    public static enable() {
        WindowPlacement._getAll().forEach((placement) => {
            placement._watch();
            placement._onFrameChanged();
        });
    }

    public static disable() {
        WindowPlacement._getAll().forEach((placement) =>
            placement._signals.disconnect(),
        );
    }

    private static _getAll(): WindowPlacement[] {
        return global
            .get_window_actors()
            .map((actor) => (actor.metaWindow as ExtendedWindow)?.placement)
            .filter((placement) => placement !== undefined);
    }

    /** The area of the tile or tiles the window was put into. */
    public get region(): Mtk.Rectangle {
        return this._region;
    }

    /** Whether the window was neither moved nor resized since it was tiled. */
    public get isIntact(): boolean {
        return this._isIntact;
    }

    /**
     * The level for moving on in the direction. Moves along the same axis keep
     * the level of the first one: this way the opposite key leads back, even
     * from a tile that is next to several others.
     */
    public getLevel(direction: KeyBindingsDirection): number {
        return this._level?.horizontal === isHorizontal(direction)
            ? this._level.value
            : getLevel(this._region, direction);
    }

    private _watch() {
        const onFrameChanged = this._onFrameChanged.bind(this);
        this._signals.connect(this._window, 'position-changed', onFrameChanged);
        this._signals.connect(this._window, 'size-changed', onFrameChanged);
        this._signals.connect(this._window, 'unmanaged', () =>
            this._signals.disconnect(),
        );
        this._signals.connect(
            global.display,
            'grab-op-begin',
            (_display: Meta.Display, window: Meta.Window) => {
                // from here on it is the user who changes the frame
                if (window === this._window) this._settlesUntil = 0;
            },
        );
    }

    private _isAtTarget(frame: Mtk.Rectangle): boolean {
        return frame.x === this._target.x && frame.y === this._target.y;
    }

    private _onFrameChanged() {
        // the window returns to its place when it is restored
        if (
            this._window.maximizedHorizontally ||
            this._window.maximizedVertically ||
            this._window.is_fullscreen()
        )
            return;

        const frame = this._window.get_frame_rect();
        if (GLib.get_monotonic_time() < this._settlesUntil) {
            // Until the window arrives, the changes can still be answers to
            // earlier moves. Afterwards only its size may be adjusted.
            const isAtTarget = this._isAtTarget(frame);
            if (isAtTarget || !this._hasArrived)
                this._restingFrame = frame.copy();
            this._hasArrived ||= isAtTarget;
        }
        this._isIntact =
            frame.equal(this._restingFrame) || frame.equal(this._target);
    }
}

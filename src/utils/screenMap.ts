// Shared by the extension and the preferences: do not import anything that is
// only available in GNOME Shell or only in GTK.

export interface MonitorSpec {
    connector: string;
    vendor: string;
    product: string;
    serial: string;
}

export interface Screen {
    index: number;
    key: string;
    connector: string;
    name: string;
    x: number;
    y: number;
    width: number;
    height: number;
}

const BOXES_GAP = 4;

/**
 * Returns the key that identifies each monitor, by connector.
 *
 * Pass all the connected monitors, including the ones that are switched off:
 * otherwise the key of a screen would change when its twin is switched off.
 */
export function buildScreenKeys(monitors: MonitorSpec[]): Map<string, string> {
    const identities = monitors.map((m) =>
        [m.vendor, m.product, m.serial].join(':'),
    );
    return new Map(
        monitors.map(({ connector, serial }, i) => {
            const identity = identities[i];
            const isUnique =
                serial !== '' &&
                identities.indexOf(identity) ===
                    identities.lastIndexOf(identity);
            return [connector, isUnique ? identity : `${identity}:${connector}`];
        }),
    );
}

/**
 * Scales the arrangement of the screens down to the given size. The returned
 * boxes are in the same order as `screens`.
 */
export function buildScreenMap(
    screens: Screen[],
    maxWidth: number,
    maxHeight: number,
) {
    const left = Math.min(...screens.map((s) => s.x));
    const top = Math.min(...screens.map((s) => s.y));
    const deskWidth = Math.max(...screens.map((s) => s.x + s.width)) - left;
    const deskHeight = Math.max(...screens.map((s) => s.y + s.height)) - top;
    // the last column and row of boxes don't need the gap
    const scale = Math.min(
        (maxWidth + BOXES_GAP) / deskWidth,
        (maxHeight + BOXES_GAP) / deskHeight,
    );

    // round the edges instead of the sizes to keep adjacent boxes aligned
    const boxes = screens.map((s) => {
        const x = Math.round((s.x - left) * scale);
        const y = Math.round((s.y - top) * scale);
        return {
            x,
            y,
            width: Math.round((s.x + s.width - left) * scale) - x - BOXES_GAP,
            height: Math.round((s.y + s.height - top) * scale) - y - BOXES_GAP,
        };
    });
    return {
        width: Math.round(deskWidth * scale) - BOXES_GAP,
        height: Math.round(deskHeight * scale) - BOXES_GAP,
        boxes,
    };
}

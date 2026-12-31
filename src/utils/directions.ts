import { KeyBindingsDirection } from '../keybindings';

export interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

// Tile edges are rounded to pixels, so edges that belong together can be
// slightly apart.
export const EDGE_TOLERANCE = 2;

export function isHorizontal(direction: KeyBindingsDirection): boolean {
    return (
        direction === KeyBindingsDirection.LEFT ||
        direction === KeyBindingsDirection.RIGHT
    );
}

export function oppositeDirection(
    direction: KeyBindingsDirection,
): KeyBindingsDirection {
    switch (direction) {
        case KeyBindingsDirection.LEFT:
            return KeyBindingsDirection.RIGHT;
        case KeyBindingsDirection.RIGHT:
            return KeyBindingsDirection.LEFT;
        case KeyBindingsDirection.UP:
            return KeyBindingsDirection.DOWN;
        case KeyBindingsDirection.DOWN:
            return KeyBindingsDirection.UP;
    }
    return KeyBindingsDirection.NODIRECTION;
}

/**
 * The level of a box: its centre on the axis perpendicular to the direction.
 */
export function getLevel(box: Box, direction: KeyBindingsDirection): number {
    return isHorizontal(direction)
        ? box.y + box.height / 2
        : box.x + box.width / 2;
}

/**
 * Describes a box as seen when moving in the direction: it reaches from `near`
 * to `far` along the movement and from `start` to `end` across it.
 */
function project(box: Box, direction: KeyBindingsDirection) {
    const [start, end] = isHorizontal(direction)
        ? [box.y, box.y + box.height]
        : [box.x, box.x + box.width];
    switch (direction) {
        case KeyBindingsDirection.LEFT:
            return { near: -box.x - box.width, far: -box.x, start, end };
        case KeyBindingsDirection.UP:
            return { near: -box.y - box.height, far: -box.y, start, end };
        case KeyBindingsDirection.DOWN:
            return { near: box.y, far: box.y + box.height, start, end };
        default:
            return { near: box.x, far: box.x + box.width, start, end };
    }
}

type Projection = ReturnType<typeof project>;

// `end` is exclusive: a level on a shared border belongs to one box only.
function distanceToLevel({ start, end }: Projection, level: number): number {
    if (level < start) return start - level;
    return level < end ? 0 : level - end + 1;
}

/**
 * Finds the item next to `source` in the direction. The one at the level wins,
 * or the closest to it when there is none.
 */
export function findNeighbour<T>(
    source: Box,
    direction: KeyBindingsDirection,
    level: number,
    items: T[],
    getBox: (item: T) => Box,
): T | undefined {
    const from = project(source, direction);
    return items
        .map((item) => ({ item, box: project(getBox(item), direction) }))
        .filter(
            ({ box }) =>
                box.near >= from.far - EDGE_TOLERANCE &&
                // items that are only diagonally across are not neighbours
                box.start < from.end - EDGE_TOLERANCE &&
                box.end > from.start + EDGE_TOLERANCE,
        )
        .sort(
            (a, b) =>
                distanceToLevel(a.box, level) - distanceToLevel(b.box, level) ||
                a.box.near - b.box.near,
        )[0]?.item;
}

/**
 * Finds the item at the outer edge in the direction, as close as possible to
 * the level.
 */
export function findOutermost<T>(
    direction: KeyBindingsDirection,
    level: number,
    items: T[],
    getBox: (item: T) => Box,
): T | undefined {
    const candidates = items.map((item) => ({
        item,
        box: project(getBox(item), direction),
    }));
    const edge = Math.max(...candidates.map(({ box }) => box.far));
    return candidates
        .filter(({ box }) => box.far >= edge - EDGE_TOLERANCE)
        .sort(
            (a, b) =>
                distanceToLevel(a.box, level) - distanceToLevel(b.box, level),
        )[0]?.item;
}

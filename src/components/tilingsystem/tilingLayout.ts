import { registerGObjectClass } from '../../utils/gjs';
import { Clutter, Mtk, Meta } from '../../gi/ext';
import { TilePreviewConstructorProperties } from '../tilepreview/tilePreview';
import TilePreview from '../tilepreview/tilePreview';
import LayoutWidget from '../layout/LayoutWidget';
import Layout from '../layout/Layout';
import Tile from '../layout/Tile';
import {
    buildRectangle,
    buildTileGaps,
    clampPointInsideRect,
    isPointInsideRect,
    squaredEuclideanDistance,
} from '../../utils/ui';
import TileUtils from '../../components/layout/TileUtils';
import GlobalState from '../../utils/globalState';
import { KeyBindingsDirection } from '../../keybindings';
import {
    EDGE_TOLERANCE,
    findNeighbour,
    findOutermost,
} from '../../utils/directions';

/** A tile of the layout at its place on the screen. */
export interface PlacedTile {
    tile: Tile;
    region: Mtk.Rectangle; // the whole area of the tile
    rect: Mtk.Rectangle; // the area for the window, without the gaps
}

class DynamicTilePreview extends TilePreview {
    static { registerGObjectClass(this) }

    private _originalRect: Mtk.Rectangle;
    private _canRestore: boolean;

    constructor(
        params: Partial<TilePreviewConstructorProperties>,
        canRestore?: boolean,
    ) {
        super(params);
        this._canRestore = canRestore || false;
        this._originalRect = this.rect.copy();
    }

    public get originalRect(): Mtk.Rectangle {
        return this._originalRect;
    }

    public get canRestore(): boolean {
        return this._canRestore;
    }

    public restore(ease: boolean = false): boolean {
        if (!this._canRestore) return false;

        this._rect = this._originalRect.copy();
        if (this.showing) this.open(undefined, ease);

        return true;
    }
}

/**
 * A TilingLayout is a group of multiple tile previews. By aggregating all of them,
 * it is possible to easily show and hide each tile at the same time and to get the
 * hovered tile.
 */
export default class TilingLayout extends LayoutWidget<DynamicTilePreview> {
    static { registerGObjectClass(this) }

    private _showing: boolean;

    constructor(
        layout: Layout,
        innerGaps: Clutter.Margin,
        outerGaps: Clutter.Margin,
        workarea: Mtk.Rectangle,
        scalingFactor?: number,
    ) {
        super({
            containerRect: workarea,
            parent: global.windowGroup,
            layout,
            innerGaps,
            outerGaps,
            scalingFactor,
        });
        this._showing = false;
        super.relayout();
    }

    _init() {
        super._init();
        this.hide();
    }

    protected buildTile(
        parent: Clutter.Actor,
        rect: Mtk.Rectangle,
        gaps: Clutter.Margin,
        tile: Tile,
    ): DynamicTilePreview {
        const prev = new DynamicTilePreview({ parent, rect, gaps, tile }, true);
        prev.updateBorderRadius(
            prev.gaps.top > 0,
            prev.gaps.right > 0,
            prev.gaps.bottom > 0,
            prev.gaps.left > 0,
        );
        return prev;
    }

    public get showing(): boolean {
        return this._showing;
    }

    public openBelow(window: Meta.Window) {
        if (this._showing) return;

        const windowActor = window.get_compositor_private() as Clutter.Actor;
        if (!windowActor) return;

        global.windowGroup.set_child_below_sibling(this, windowActor);
        this.open();
    }

    public openAbove(_window: Meta.Window) {
        if (this._showing) return;

        global.windowGroup.set_child_above_sibling(this, null);
        this.open();
    }

    public open(ease: boolean = false) {
        if (this._showing) return;

        this.show();
        this._showing = true;

        this.ease({
            x: this.x,
            y: this.y,
            opacity: 255,
            duration: ease ? GlobalState.get().tilePreviewAnimationTime : 0,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    public close(ease: boolean = false) {
        if (!this._showing) return;

        this._showing = false;

        this.ease({
            opacity: 0,
            duration: ease ? GlobalState.get().tilePreviewAnimationTime : 0,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => {
                this.unhoverAllTiles();
                this.hide();
            },
        });
    }

    private _isHovered(
        currPointerPos: { x: number; y: number },
        preview: Mtk.Rectangle,
    ): boolean {
        return (
            currPointerPos.x >= preview.x &&
            currPointerPos.x <= preview.x + preview.width &&
            currPointerPos.y >= preview.y &&
            currPointerPos.y <= preview.y + preview.height
        );
    }

    public getTileBelow(
        currPointerPos: { x: number; y: number },
        reset: boolean,
    ): Mtk.Rectangle | undefined {
        let found = this._previews.find((preview) =>
            this._isHovered(currPointerPos, preview.rect),
        );
        if (!found || (!found.canRestore && reset)) {
            found = this._previews.find(
                (preview) =>
                    preview.canRestore &&
                    this._isHovered(currPointerPos, preview.originalRect),
            );
        }
        if (!found) return undefined;

        if (reset && found.originalRect) return found.originalRect;
        return found.rect;
    }

    public unhoverAllTiles() {
        const newPreviewsArray: DynamicTilePreview[] = [];
        this._previews.forEach((preview) => {
            if (preview.restore(true)) {
                newPreviewsArray.push(preview);
                preview.open(undefined, true);
            } else {
                this.remove_child(preview);
                preview.destroy();
            }
        });
        this._previews = newPreviewsArray;
    }

    public hoverTilesInRect(rect: Mtk.Rectangle, reset: boolean) {
        const newPreviewsArray: DynamicTilePreview[] = [];

        this._previews.forEach((preview) => {
            const [hasIntersection, rectangles] = this._subtractRectangles(
                preview.rect,
                rect,
            );
            if (hasIntersection) {
                if (rectangles.length > 0) {
                    let maxIndex = 0;
                    for (let i = 0; i < rectangles.length; i++) {
                        if (rectangles[i].area() > rectangles[maxIndex].area())
                            maxIndex = i;
                    }
                    for (let i = 0; i < rectangles.length; i++) {
                        if (i === maxIndex) continue;

                        const currRect = rectangles[i];
                        const gaps = buildTileGaps(
                            currRect,
                            this._innerGaps,
                            this._outerGaps,
                            this._containerRect,
                        ).gaps;
                        const innerPreview = new DynamicTilePreview(
                            {
                                parent: this,
                                rect: currRect,
                                gaps,
                                tile: TileUtils.build_tile(
                                    currRect,
                                    this._containerRect,
                                ),
                            },
                            false,
                        );
                        innerPreview.open();
                        this.set_child_above_sibling(innerPreview, preview);
                        newPreviewsArray.push(innerPreview);
                    }
                    preview.open(
                        rectangles[maxIndex].union(
                            preview.rect.intersect(rect)[1],
                        ),
                        false
                    );
                    preview.open(rectangles[maxIndex], true);
                    newPreviewsArray.push(preview);
                } else {
                    preview.close();
                    newPreviewsArray.push(preview);
                }
            } else if (reset /* && !preview.originalRect.intersect(rect)[0]*/) {
                if (preview.restore(true)) {
                    preview.open(undefined, true);
                    newPreviewsArray.push(preview);
                } else {
                    this.remove_child(preview);
                    preview.destroy();
                }
            } else {
                preview.open(undefined, true);
                newPreviewsArray.push(preview);
            }
        });

        this._previews = newPreviewsArray;
    }

    /*
        Given the source rectangle (made by A, B, C, D and Hole), subtract the hole and obtain A, B, C and D.
        Edge cases:
            - The hole may not be inside the source rect (i.e there is no interstaction).
            It returns false and an array with the source rectangle only
            - The hole intersects the source rectangle, it returns true and an array with A, B, C and D rectangles.
            Some of A, B, C and D may not be returned if they don't exist
            - The hole is equal to the source rectangle, it returns true and an empty array since A, B, C and D
            rectangles do not exist

        Example:
        -------------------------
        |          A            |
        |-----------------------|
        |  B  |   hole    |  C  |
        |-----------------------|
        |          D            |
        -------------------------
    */
    private _subtractRectangles(
        sourceRect: Mtk.Rectangle,
        holeRect: Mtk.Rectangle,
    ): [boolean, Mtk.Rectangle[]] {
        const [hasIntersection, intersection] = sourceRect.intersect(holeRect);

        if (!hasIntersection) return [false, [sourceRect]];

        if (intersection.area() >= sourceRect.area() * 0.98) return [true, []];

        const results: Mtk.Rectangle[] = [];

        // A
        const heightA = intersection.y - sourceRect.y;
        if (heightA > 0) {
            results.push(
                buildRectangle({
                    x: sourceRect.x,
                    y: sourceRect.y,
                    width: sourceRect.width,
                    height: heightA,
                }),
            );
        }

        // B
        const widthB = intersection.x - sourceRect.x;
        if (widthB > 0 && intersection.height > 0) {
            results.push(
                buildRectangle({
                    x: sourceRect.x,
                    y: intersection.y,
                    width: widthB,
                    height: intersection.height,
                }),
            );
        }

        // C
        const widthC =
            sourceRect.x +
            sourceRect.width -
            intersection.x -
            intersection.width;
        if (widthC > 0 && intersection.height > 0) {
            results.push(
                buildRectangle({
                    x: intersection.x + intersection.width,
                    y: intersection.y,
                    width: widthC,
                    height: intersection.height,
                }),
            );
        }

        // D
        const heightD =
            sourceRect.y +
            sourceRect.height -
            intersection.y -
            intersection.height;
        if (heightD > 0) {
            results.push(
                buildRectangle({
                    x: sourceRect.x,
                    y: intersection.y + intersection.height,
                    width: sourceRect.width,
                    height: heightD,
                }),
            );
        }

        return [true, results];
    }

    // enlarge the side of the direction and search a tile that contains that point,
    // without going outside of the container area (e.g. the screen)
    public findNearestTileDirection(
        source: Mtk.Rectangle,
        direction: KeyBindingsDirection,
        enlarge: number,
    ): PlacedTile | undefined {
        if (direction === KeyBindingsDirection.NODIRECTION) return undefined;

        const sourceCoords = {
            x: source.x + source.width / 2,
            y: source.y + source.height / 2,
        };

        switch (direction) {
            case KeyBindingsDirection.RIGHT:
                sourceCoords.x = source.x + source.width + enlarge;
                break;
            case KeyBindingsDirection.LEFT:
                sourceCoords.x = source.x - enlarge;
                break;
            case KeyBindingsDirection.DOWN:
                sourceCoords.y = source.y + source.height + enlarge;
                break;
            case KeyBindingsDirection.UP:
                sourceCoords.y = source.y - enlarge;
                break;
        }

        sourceCoords.x = Math.clamp(
            sourceCoords.x,
            this._containerRect.x,
            this._containerRect.width + this._containerRect.x,
        );
        sourceCoords.y = Math.clamp(
            sourceCoords.y,
            this._containerRect.y,
            this._containerRect.height + this._containerRect.y,
        );

        // uncomment to show debugging
        /* global.windowGroup
            .get_children()
            .filter((c) => c.get_name() === 'debug-kb')[0]
            ?.destroy();
        const debugWidget = new St.Widget({
            x: sourceCoords.x - 8,
            y: sourceCoords.y - 8,
            height: 16,
            width: 16,
            style: 'border: 2px solid red; border-radius: 8px;',
            name: 'debug-kb',
        });
        global.windowGroup.add_child(debugWidget);*/

        return this.placedTiles.find(({ region }) =>
            isPointInsideRect(sourceCoords, region),
        );
    }

    public get placedTiles(): PlacedTile[] {
        return this._previews.map((preview) => ({
            tile: preview.tile,
            region: preview.rect,
            rect: buildRectangle({
                x: preview.innerX,
                y: preview.innerY,
                width: preview.innerWidth,
                height: preview.innerHeight,
            }),
        }));
    }

    /**
     * Returns the tiles which make up the area, or none if the area does not
     * follow the borders of the tiles.
     */
    public findTilesOfArea(area: Mtk.Rectangle): PlacedTile[] {
        // Some tiling methods apply the proportions of a tile to the whole work
        // area, others to the work area without the outer gaps.
        const { top, right, bottom, left } = this._outerGaps;
        const tolerance = EDGE_TOLERANCE + Math.max(top, right, bottom, left);
        const contains = (outer: Mtk.Rectangle, inner: Mtk.Rectangle) =>
            inner.x >= outer.x - tolerance &&
            inner.y >= outer.y - tolerance &&
            inner.x + inner.width <= outer.x + outer.width + tolerance &&
            inner.y + inner.height <= outer.y + outer.height + tolerance;

        const tiles = this.placedTiles.filter(({ region }) =>
            contains(area, region),
        );
        if (tiles.length === 0) return [];

        const covered = tiles
            .map(({ region }) => region)
            .reduce((union, region) => union.union(region));
        return contains(covered, area) ? tiles : [];
    }

    /** Returns the tile under the point, or the nearest one. */
    public findTileAt(point: { x: number; y: number }): PlacedTile | undefined {
        const distance = ({ region }: PlacedTile) =>
            squaredEuclideanDistance(point, clampPointInsideRect(point, region));
        return this.placedTiles.reduce(
            (best: PlacedTile | undefined, tile) =>
                best && distance(best) <= distance(tile) ? best : tile,
            undefined,
        );
    }

    /** Returns the tile next to the area, preferably the one at the level. */
    public findNextTile(
        area: Mtk.Rectangle,
        direction: KeyBindingsDirection,
        level: number,
    ): PlacedTile | undefined {
        return findNeighbour(
            area,
            direction,
            level,
            this.placedTiles,
            ({ region }) => region,
        );
    }

    /** Returns the last of the tiles in the direction, closest to the level. */
    public findLastTile(
        direction: KeyBindingsDirection,
        level: number,
        tiles: PlacedTile[] = this.placedTiles,
    ): PlacedTile | undefined {
        return findOutermost(direction, level, tiles, ({ region }) => region);
    }
}

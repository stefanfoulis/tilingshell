import Tile from '../../components/layout/Tile';
import { Mtk, Meta } from '../../gi/ext';
import WindowPlacement from './windowPlacement';

interface ExtendedWindow extends Meta.Window {
    originalSize: Mtk.Rectangle | undefined;
    assignedTile: Tile | undefined;
    placement: WindowPlacement | undefined;
}

export default ExtendedWindow;

import { buildScreenKeys, Screen } from './screenMap';

/** Returns the screens in use, in the order of `Main.layoutManager.monitors`. */
export function getScreens(): Screen[] {
    const monitorManager = global.backend.get_monitor_manager();
    const keys = buildScreenKeys(
        (monitorManager.get_monitors() ?? []).map((monitor) => ({
            connector: monitor.get_connector(),
            vendor: monitor.get_vendor(),
            product: monitor.get_product(),
            serial: monitor.get_serial(),
        })),
    );

    return (monitorManager.get_logical_monitors() ?? [])
        .map((logicalMonitor) => {
            // mirrored monitors share one logical monitor: the first one names it
            const [monitor] = logicalMonitor.get_monitors();
            const connector = monitor.get_connector();
            // the number of the logical monitor is the index used by the display
            // and by the layoutManager, the order of the list may differ
            const index = logicalMonitor.get_number();
            const { x, y, width, height } =
                global.display.get_monitor_geometry(index);
            return {
                index,
                key: keys.get(connector)!,
                connector,
                name: monitor.get_display_name(),
                x,
                y,
                width,
                height,
            };
        })
        .sort((a, b) => a.index - b.index);
}

// Shared by the extension and the preferences: do not import anything that is
// only available in GNOME Shell or only in GTK.

import Layout from '../components/layout/Layout';
import Settings from './settings';

/** Returns the layouts offered on a screen: the allowed ones, or all of them. */
export function getAllowedLayouts(
    screenKey: string | undefined,
    layouts: Layout[],
): Layout[] {
    const allowedIds =
        Settings.get_screen_allowed_layouts()[screenKey ?? ''] ?? [];
    const allowed = layouts.filter((lay) => allowedIds.includes(lay.id));
    return allowed.length > 0 ? allowed : layouts;
}

/** Returns the layout used by a screen. This is the only place that decides it. */
export function getActiveLayout(
    screenKey: string | undefined,
    layouts: Layout[],
): Layout {
    const activeId = Settings.get_screen_layouts()[screenKey ?? ''];
    const allowed = getAllowedLayouts(screenKey, layouts);
    return allowed.find((lay) => lay.id === activeId) ?? allowed[0];
}

/** Removes the ids that are not in `layouts` from the settings of all screens. */
export function forgetDeletedLayouts(layouts: Layout[]) {
    const exists = (id: string) => layouts.some((lay) => lay.id === id);

    const active = Object.entries(Settings.get_screen_layouts());
    if (!active.every(([, id]) => exists(id))) {
        Settings.save_screen_layouts(
            Object.fromEntries(active.filter(([, id]) => exists(id))),
        );
    }

    const allowed = Object.entries(Settings.get_screen_allowed_layouts());
    if (!allowed.every(([, ids]) => ids.every(exists))) {
        Settings.save_screen_allowed_layouts(
            Object.fromEntries(
                allowed
                    .map(([key, ids]) => [key, ids.filter(exists)] as const)
                    .filter(([, ids]) => ids.length > 0),
            ),
        );
    }
}

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

// Unsafe mode enables org.gnome.Shell.Eval and the screenshot API, which
// dev/nested.py uses to drive the nested shell.
export default class TestControl extends Extension {
    enable() {
        global.context.unsafe_mode = true;
    }

    disable() {
        global.context.unsafe_mode = false;
    }
}

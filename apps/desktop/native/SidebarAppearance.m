#import <AppKit/AppKit.h>
#include <node_api.h>

// Electron's macOS window handle identifies its content view. Match a live
// window before using it, and leave the title bar and other materials alone.
static NSVisualEffectView *sidebarForHandle(napi_env env, napi_value handle) {
    void *bytes;
    size_t length;
    if (napi_get_buffer_info(env, handle, &bytes, &length) != napi_ok ||
        length != sizeof(void *)) return nil;

    void *address;
    memcpy(&address, bytes, sizeof(address));
    for (NSWindow *window in NSApp.windows) {
        if ((__bridge void *)window.contentView != address) continue;
        for (NSView *view in window.contentView.subviews) {
            if ([view isKindOfClass:NSVisualEffectView.class]) {
                NSVisualEffectView *effect = (NSVisualEffectView *)view;
                if (effect.material == NSVisualEffectMaterialSidebar) return effect;
            }
        }
    }
    return nil;
}

// Passing only the handle reads the actual override, including nil for System.
static napi_value sidebarAppearance(napi_env env, napi_callback_info info) {
    size_t count = 2;
    napi_value args[2];
    if (napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok ||
        !count || !NSThread.isMainThread) {
        napi_throw_error(env, NULL, "Sidebar appearance requires a window on the main thread.");
        return NULL;
    }
    NSVisualEffectView *sidebar = sidebarForHandle(env, args[0]);
    if (!sidebar) {
        napi_value missing;
        napi_get_undefined(env, &missing);
        return missing;
    }
    if (count == 2) {
        char mode[8];
        if (napi_get_value_string_utf8(env, args[1], mode, sizeof(mode), NULL) != napi_ok) {
            napi_throw_type_error(env, NULL, "Expected an appearance name.");
            return NULL;
        }
        if (!strcmp(mode, "dark"))
            sidebar.appearance = [NSAppearance appearanceNamed:NSAppearanceNameVibrantDark];
        else if (!strcmp(mode, "light"))
            sidebar.appearance = [NSAppearance appearanceNamed:NSAppearanceNameVibrantLight];
        else if (!strcmp(mode, "system"))
            sidebar.appearance = nil;
        else {
            napi_throw_range_error(env, NULL, "Invalid sidebar appearance.");
            return NULL;
        }
    }
    napi_value result;
    const char *name = sidebar.appearance.name.UTF8String;
    napi_create_string_utf8(env, name ?: "system", NAPI_AUTO_LENGTH, &result);
    return result;
}

NAPI_MODULE_INIT() {
    napi_value fn;
    napi_create_function(env, "sidebarAppearance", NAPI_AUTO_LENGTH, sidebarAppearance, NULL, &fn);
    return fn;
}

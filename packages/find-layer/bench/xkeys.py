#!/usr/bin/env python3
"""Real OS-level input for a browser under Xvfb, through the XTEST extension.

Playwright's keyboard goes to the page, so it can't open or drive the
browser's own find bar. Keys sent through XTEST look like a person typing.

Usage: xkeys.py <display> <action>...
  key:<combo>      ctrl+f, Return, shift+Return, Escape, ctrl+g, BackSpace
  type:<text>      types text one key at a time (ASCII only)
  sleep:<ms>       waits
  move:<x>,<y>     moves the pointer
  click:<x>,<y>    moves and clicks button 1
  down, up         presses or releases button 1
  hold:<key>,<n>   presses a combo n times, 33 ms apart
  resize:<w>,<h>   resizes the largest window
  stamp            prints the wall clock in ms (to line up with page logs)
"""
import ctypes
import ctypes.util
import sys
import os
import time

x11 = ctypes.cdll.LoadLibrary(ctypes.util.find_library("X11") or "libX11.so.6")
xtst = ctypes.cdll.LoadLibrary(ctypes.util.find_library("Xtst") or "libXtst.so.6")
x11.XOpenDisplay.restype = ctypes.c_void_p
x11.XOpenDisplay.argtypes = [ctypes.c_char_p]
x11.XStringToKeysym.restype = ctypes.c_ulong
x11.XStringToKeysym.argtypes = [ctypes.c_char_p]
x11.XKeysymToKeycode.restype = ctypes.c_ubyte
x11.XKeysymToKeycode.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
x11.XFlush.argtypes = [ctypes.c_void_p]
x11.XSync.argtypes = [ctypes.c_void_p, ctypes.c_int]
xtst.XTestFakeKeyEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]
xtst.XTestFakeMotionEvent.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_ulong]
xtst.XTestFakeButtonEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]

x11.XDefaultRootWindow.restype = ctypes.c_ulong
x11.XDefaultRootWindow.argtypes = [ctypes.c_void_p]
x11.XQueryTree.argtypes = [ctypes.c_void_p, ctypes.c_ulong] + [ctypes.c_void_p] * 4
x11.XGetGeometry.argtypes = [ctypes.c_void_p, ctypes.c_ulong] + [ctypes.c_void_p] * 7
x11.XResizeWindow.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_uint, ctypes.c_uint]

display_name = sys.argv[1].encode()
dpy = x11.XOpenDisplay(display_name)
if not dpy:
    sys.exit(f"cannot open display {sys.argv[1]}")

MODS = {"ctrl": "Control_L", "shift": "Shift_L", "alt": "Alt_L", "super": "Super_L"}
CHARS = {
    " ": "space", "-": "minus", ".": "period", ",": "comma", "/": "slash",
    ":": ("colon", True), "_": ("underscore", True), "'": "apostrophe",
}


def keycode(name):
    sym = x11.XStringToKeysym(name.encode())
    if not sym:
        raise SystemExit(f"unknown keysym {name}")
    code = x11.XKeysymToKeycode(dpy, sym)
    if not code:
        raise SystemExit(f"no keycode for {name}")
    return code


def press(code, down):
    xtst.XTestFakeKeyEvent(dpy, code, 1 if down else 0, 0)


def combo(spec):
    parts = spec.split("+")
    mods = [keycode(MODS[p.lower()]) for p in parts[:-1]]
    main = parts[-1]
    if len(main) == 1 and main.isalpha() and main.isupper():
        mods.append(keycode("Shift_L"))
        main = main.lower()
    for m in mods:
        press(m, True)
    code = keycode(main)
    press(code, True)
    press(code, False)
    for m in reversed(mods):
        press(m, False)
    x11.XSync(dpy, 0)


def type_text(text):
    for ch in text:
        shifted = False
        if ch in CHARS:
            name = CHARS[ch]
            if isinstance(name, tuple):
                name, shifted = name
        elif ch.isupper():
            name, shifted = ch.lower(), True
        else:
            name = ch
        code = keycode(name)
        if shifted:
            press(keycode("Shift_L"), True)
        press(code, True)
        press(code, False)
        if shifted:
            press(keycode("Shift_L"), False)
        x11.XSync(dpy, 0)
        time.sleep(int(os.environ.get("XK_DELAY_MS", "30")) / 1000)


def largest_window():
    root = x11.XDefaultRootWindow(dpy)
    a, b = ctypes.c_ulong(), ctypes.c_ulong()
    kids, count = ctypes.POINTER(ctypes.c_ulong)(), ctypes.c_uint()
    x11.XQueryTree(dpy, root, *map(ctypes.byref, (a, b, kids, count)))

    def area(window):
        n = [ctypes.c_uint() for _ in range(6)]
        x11.XGetGeometry(dpy, window, ctypes.byref(ctypes.c_ulong()), *map(ctypes.byref, n))
        return n[2].value * n[3].value

    return max((kids[i] for i in range(count.value)), key=area)


for action in sys.argv[2:]:
    kind, _, arg = action.partition(":")
    if kind == "key":
        combo(arg)
    elif kind == "type":
        type_text(arg)
    elif kind == "sleep":
        time.sleep(int(arg) / 1000)
    elif kind in ("move", "click"):
        x, y = (int(v) for v in arg.split(","))
        xtst.XTestFakeMotionEvent(dpy, -1, x, y, 0)
        x11.XSync(dpy, 0)
        if kind == "click":
            time.sleep(0.05)
            xtst.XTestFakeButtonEvent(dpy, 1, 1, 0)
            xtst.XTestFakeButtonEvent(dpy, 1, 0, 0)
            x11.XSync(dpy, 0)
    elif kind in ("down", "up"):
        xtst.XTestFakeButtonEvent(dpy, 1, 1 if kind == "down" else 0, 0)
        x11.XSync(dpy, 0)
    elif kind == "hold":
        key, n = arg.rsplit(",", 1)
        for _ in range(int(n)):
            combo(key)
            time.sleep(0.033)
    elif kind == "resize":
        w, h = (int(v) for v in arg.split(","))
        x11.XResizeWindow(dpy, largest_window(), w, h)
        x11.XSync(dpy, 0)
    elif kind == "stamp":
        print(int(time.time() * 1000), flush=True)
    else:
        raise SystemExit(f"unknown action {action}")
    time.sleep(0.02)
x11.XFlush(dpy)

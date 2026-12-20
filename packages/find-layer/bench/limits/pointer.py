#!/usr/bin/env python3
"""Real mouse input through XTEST: wheel clicks and drags.

Usage: pointer.py <display> <action>...
  wheel:<count>:<ms>           clicks the wheel down (or up, if negative) every <ms>
  drag:<x>,<y>:<x>,<y>:<ms>    presses, moves a pixel at a time over <ms>, releases
  move:<x>,<y>   sleep:<ms>
"""
import ctypes
import ctypes.util
import sys
import time

x11 = ctypes.cdll.LoadLibrary(ctypes.util.find_library("X11") or "libX11.so.6")
xtst = ctypes.cdll.LoadLibrary(ctypes.util.find_library("Xtst") or "libXtst.so.6")
x11.XOpenDisplay.restype = ctypes.c_void_p
x11.XSync.argtypes = [ctypes.c_void_p, ctypes.c_int]
xtst.XTestFakeMotionEvent.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_ulong]
xtst.XTestFakeButtonEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]
dpy = x11.XOpenDisplay(sys.argv[1].encode())


def button(n, down):
    xtst.XTestFakeButtonEvent(dpy, n, down, 0)
    x11.XSync(dpy, 0)


def move(x, y):
    xtst.XTestFakeMotionEvent(dpy, -1, int(x), int(y), 0)
    x11.XSync(dpy, 0)


def point(text):
    return [float(v) for v in text.split(",")]


for action in sys.argv[2:]:
    kind, *args = action.split(":")
    if kind == "wheel":
        count, ms = int(args[0]), float(args[1])
        for _ in range(abs(count)):
            n = 5 if count > 0 else 4
            button(n, 1)
            button(n, 0)
            time.sleep(ms / 1000)
    elif kind == "drag":
        (x0, y0), (x1, y1), ms = point(args[0]), point(args[1]), float(args[2])
        move(x0, y0)
        time.sleep(0.1)
        button(1, 1)
        steps = max(1, int(max(abs(x1 - x0), abs(y1 - y0))))
        for i in range(1, steps + 1):
            move(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps)
            time.sleep(ms / steps / 1000)
        time.sleep(0.15)
        button(1, 0)
    elif kind == "move":
        move(*point(args[0]))
    elif kind == "sleep":
        time.sleep(float(args[0]) / 1000)

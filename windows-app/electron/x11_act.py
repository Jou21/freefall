#!/usr/bin/env python3
"""Minimal X11/XTest executor for Freefall Drive mode on Linux."""

import ctypes
import json
import os
import re
import shutil
import subprocess
import sys
import time

BUTTON_MAP = {
    "left": 1,
    "middle": 2,
    "right": 3,
}

KEY_ALIASES = {
    "enter": "Return",
    "return": "Return",
    "esc": "Escape",
    "escape": "Escape",
    "tab": "Tab",
    "space": "space",
    "backspace": "BackSpace",
    "delete": "Delete",
    "del": "Delete",
    "up": "Up",
    "down": "Down",
    "left": "Left",
    "right": "Right",
    "home": "Home",
    "end": "End",
    "pageup": "Page_Up",
    "pagedown": "Page_Down",
    "ctrl": "Control_L",
    "control": "Control_L",
    "alt": "Alt_L",
    "option": "Alt_L",
    "shift": "Shift_L",
    "super": "Super_L",
    "cmd": "Super_L",
    "command": "Super_L",
    "meta": "Super_L",
    "win": "Super_L",
}

SHIFTED_CHARS = {
    "!": "exclam",
    "@": "at",
    "#": "numbersign",
    "$": "dollar",
    "%": "percent",
    "^": "asciicircum",
    "&": "ampersand",
    "*": "asterisk",
    "(": "parenleft",
    ")": "parenright",
    "_": "underscore",
    "+": "plus",
    "{": "braceleft",
    "}": "braceright",
    "|": "bar",
    ":": "colon",
    '"': "quotedbl",
    "<": "less",
    ">": "greater",
    "?": "question",
    "~": "asciitilde",
}

CHAR_KEYSYMS = {
    " ": "space",
    "\n": "Return",
    "\t": "Tab",
    "-": "minus",
    "=": "equal",
    "[": "bracketleft",
    "]": "bracketright",
    "\\": "backslash",
    ";": "semicolon",
    "'": "apostrophe",
    ",": "comma",
    ".": "period",
    "/": "slash",
    "`": "grave",
}


def load_x11():
    x11 = ctypes.CDLL("libX11.so.6")
    xtst = ctypes.CDLL("libXtst.so.6")

    x11.XOpenDisplay.argtypes = [ctypes.c_char_p]
    x11.XOpenDisplay.restype = ctypes.c_void_p

    x11.XCloseDisplay.argtypes = [ctypes.c_void_p]
    x11.XCloseDisplay.restype = ctypes.c_int

    x11.XFlush.argtypes = [ctypes.c_void_p]
    x11.XFlush.restype = ctypes.c_int

    x11.XStringToKeysym.argtypes = [ctypes.c_char_p]
    x11.XStringToKeysym.restype = ctypes.c_ulong

    x11.XKeysymToKeycode.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
    x11.XKeysymToKeycode.restype = ctypes.c_ubyte

    xtst.XTestFakeMotionEvent.argtypes = [
        ctypes.c_void_p,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_ulong,
    ]
    xtst.XTestFakeMotionEvent.restype = ctypes.c_int

    xtst.XTestFakeButtonEvent.argtypes = [
        ctypes.c_void_p,
        ctypes.c_uint,
        ctypes.c_int,
        ctypes.c_ulong,
    ]
    xtst.XTestFakeButtonEvent.restype = ctypes.c_int

    xtst.XTestFakeKeyEvent.argtypes = [
        ctypes.c_void_p,
        ctypes.c_uint,
        ctypes.c_int,
        ctypes.c_ulong,
    ]
    xtst.XTestFakeKeyEvent.restype = ctypes.c_int

    return x11, xtst


def map_point(px, py, payload):
    shot_w = max(1, int(payload.get("shot_w", 1440)))
    shot_h = max(1, int(payload.get("shot_h", 810)))
    ox = float(payload.get("origin_x", 0.0))
    oy = float(payload.get("origin_y", 0.0))
    w_px = float(payload.get("width_px", shot_w))
    h_px = float(payload.get("height_px", shot_h))
    cx = min(max(float(px), 0.0), float(shot_w - 1))
    cy = min(max(float(py), 0.0), float(shot_h - 1))
    return int(round(ox + (cx + 0.5) * (w_px / shot_w))), int(round(oy + (cy + 0.5) * (h_px / shot_h)))


def keycode_for_name(x11, dpy, name):
    clean = name.strip()
    sym_name = KEY_ALIASES.get(clean.lower(), clean)
    keysym = x11.XStringToKeysym(sym_name.encode("utf-8"))
    if not keysym and len(clean) == 1:
        keysym = x11.XStringToKeysym(clean.encode("utf-8"))
    if not keysym:
        return 0
    return x11.XKeysymToKeycode(dpy, keysym)


def type_char(x11, xtst, dpy, ch):
    need_shift = False
    if ch in SHIFTED_CHARS:
        sym_name = SHIFTED_CHARS[ch]
        need_shift = True
    elif ch in CHAR_KEYSYMS:
        sym_name = CHAR_KEYSYMS[ch]
    elif "A" <= ch <= "Z":
        sym_name = ch
        need_shift = True
    elif ("a" <= ch <= "z") or ("0" <= ch <= "9"):
        sym_name = ch
    else:
        sym_name = f"U{ord(ch):04X}"

    keysym = x11.XStringToKeysym(sym_name.encode("utf-8"))
    if not keysym:
        return
    kc = x11.XKeysymToKeycode(dpy, keysym)
    if not kc:
        return
    shift_kc = x11.XKeysymToKeycode(dpy, x11.XStringToKeysym(b"Shift_L")) if need_shift else 0
    if ch == "\n":
        time.sleep(0.06)
    if shift_kc:
        xtst.XTestFakeKeyEvent(dpy, shift_kc, 1, 0)
    xtst.XTestFakeKeyEvent(dpy, kc, 1, 0)
    if ch == "\n":
        x11.XFlush(dpy)
        time.sleep(0.03)
    xtst.XTestFakeKeyEvent(dpy, kc, 0, 0)
    if shift_kc:
        xtst.XTestFakeKeyEvent(dpy, shift_kc, 0, 0)
    x11.XFlush(dpy)
    time.sleep(0.05 if ch == "\n" else 0.012)


def unescape_text(raw):
    out = []
    i = 0
    escapes = {"n": "\n", "r": "\n", "t": "\t", '"': '"', "'": "'", "\\": "\\"}
    while i < len(raw):
        if raw[i] == "\\" and i + 1 < len(raw) and raw[i + 1] in escapes:
            out.append(escapes[raw[i + 1]])
            i += 2
        else:
            out.append(raw[i])
            i += 1
    return "".join(out)


def parse_coord_line(line):
    if re.match(r"^(?:type|say|done|note|open)\b", line, re.IGNORECASE):
        return line
    m = re.match(r"^([a-zA-Z_]+)\s*\((.*)\)\s*$", line)
    if m:
        args = " ".join(m.group(2).replace(",", " ").split())
        return f"{m.group(1)} {args}".strip()
    parts = line.split(None, 1)
    if len(parts) == 2:
        args = " ".join(parts[1].replace(",", " ").split())
        return f"{parts[0]} {args}".strip()
    return line


def scroll_buttons(dx, dy):
    h_btn = 7 if dx > 0 else 6
    v_btn = 5 if dy > 0 else 4
    return h_btn, v_btn


def execute_line(x11, xtst, dpy, payload):
    line = parse_coord_line((payload.get("line") or "").strip())
    if not line:
        return
    parts = line.split()
    verb = parts[0].lower()

    if verb == "move" and len(parts) >= 3:
        gx, gy = map_point(parts[1], parts[2], payload)
        xtst.XTestFakeMotionEvent(dpy, -1, gx, gy, 0)
        x11.XFlush(dpy)
        return

    if verb in ("click", "double") and len(parts) >= 3:
        gx, gy = map_point(parts[1], parts[2], payload)
        btn = 1
        count = 2 if verb == "double" else 1
        for tok in parts[3:]:
            t = tok.lower()
            if t in BUTTON_MAP:
                btn = BUTTON_MAP[t]
            elif t.startswith("x") and t[1:].isdigit():
                count = max(1, min(5, int(t[1:])))
        xtst.XTestFakeMotionEvent(dpy, -1, gx, gy, 0)
        x11.XFlush(dpy)
        time.sleep(0.02)
        for _ in range(count):
            xtst.XTestFakeButtonEvent(dpy, btn, 1, 0)
            x11.XFlush(dpy)
            time.sleep(0.025)
            xtst.XTestFakeButtonEvent(dpy, btn, 0, 0)
            x11.XFlush(dpy)
            time.sleep(0.04)
        return

    if verb == "drag" and len(parts) >= 5:
        x1, y1 = map_point(parts[1], parts[2], payload)
        x2, y2 = map_point(parts[3], parts[4], payload)
        xtst.XTestFakeMotionEvent(dpy, -1, x1, y1, 0)
        x11.XFlush(dpy)
        time.sleep(0.03)
        xtst.XTestFakeButtonEvent(dpy, 1, 1, 0)
        x11.XFlush(dpy)
        steps = 12
        for i in range(1, steps + 1):
            ix = int(round(x1 + (x2 - x1) * i / steps))
            iy = int(round(y1 + (y2 - y1) * i / steps))
            xtst.XTestFakeMotionEvent(dpy, -1, ix, iy, 0)
            x11.XFlush(dpy)
            time.sleep(0.012)
        xtst.XTestFakeButtonEvent(dpy, 1, 0, 0)
        x11.XFlush(dpy)
        return

    if verb == "scroll" and len(parts) >= 5:
        gx, gy = map_point(parts[1], parts[2], payload)
        dx = int(round(float(parts[3])))
        dy = int(round(float(parts[4])))
        xtst.XTestFakeMotionEvent(dpy, -1, gx, gy, 0)
        x11.XFlush(dpy)
        h_btn, v_btn = scroll_buttons(dx, dy)
        if dy != 0:
            for _ in range(max(1, min(20, abs(dy) // 40 or 3))):
                xtst.XTestFakeButtonEvent(dpy, v_btn, 1, 0)
                xtst.XTestFakeButtonEvent(dpy, v_btn, 0, 0)
        if dx != 0:
            for _ in range(max(1, min(20, abs(dx) // 40 or 3))):
                xtst.XTestFakeButtonEvent(dpy, h_btn, 1, 0)
                xtst.XTestFakeButtonEvent(dpy, h_btn, 0, 0)
        x11.XFlush(dpy)
        return

    if verb == "wait" and len(parts) >= 2:
        ms = min(10_000, max(0, int(float(parts[1]))))
        time.sleep(ms / 1000.0)
        return

    if verb == "press" and len(parts) >= 2:
        combo = parts[1].split("+")
        if any(k.lower() in ("return", "enter") for k in combo):
            time.sleep(0.03)
        codes = [keycode_for_name(x11, dpy, k) for k in combo]
        codes = [c for c in codes if c]
        for kc in codes:
            xtst.XTestFakeKeyEvent(dpy, kc, 1, 0)
        x11.XFlush(dpy)
        time.sleep(0.025)
        for kc in reversed(codes):
            xtst.XTestFakeKeyEvent(dpy, kc, 0, 0)
        x11.XFlush(dpy)
        return

    if verb == "hold" and len(parts) >= 2:
        if parts[1].lower() == "mouse":
            btn = BUTTON_MAP.get(parts[2].lower() if len(parts) >= 3 else "left", 1)
            xtst.XTestFakeButtonEvent(dpy, btn, 1, 0)
            x11.XFlush(dpy)
        else:
            kc = keycode_for_name(x11, dpy, parts[1])
            if kc:
                xtst.XTestFakeKeyEvent(dpy, kc, 1, 0)
                x11.XFlush(dpy)
        return

    if verb == "release" and len(parts) >= 2:
        if parts[1].lower() == "mouse":
            btn = BUTTON_MAP.get(parts[2].lower() if len(parts) >= 3 else "left", 1)
            xtst.XTestFakeButtonEvent(dpy, btn, 0, 0)
            x11.XFlush(dpy)
        else:
            kc = keycode_for_name(x11, dpy, parts[1])
            if kc:
                xtst.XTestFakeKeyEvent(dpy, kc, 0, 0)
                x11.XFlush(dpy)
        return

    if verb == "open":
        m = re.match(r'^open\s+["\'](.*)["\']\s*$', line, re.DOTALL)
        target = (m.group(1) if m else line[4:].strip()).strip()
        if target.startswith(("http://", "https://")):
            subprocess.Popen(["xdg-open", target], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            return
        app_map = {
            "firefox": ["firefox"],
            "chrome": ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"],
            "google chrome": ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"],
            "chromium": ["chromium", "chromium-browser", "google-chrome"],
            "terminal": ["gnome-terminal", "x-terminal-emulator", "konsole", "xfce4-terminal"],
            "gnome-terminal": ["gnome-terminal", "x-terminal-emulator"],
            "files": ["nautilus", "xdg-open"],
            "nautilus": ["nautilus"],
            "code": ["code"],
            "vs code": ["code"],
            "visual studio code": ["code"],
        }
        candidates = app_map.get(target.lower(), [])
        for bin_name in candidates:
            bin_path = shutil.which(bin_name)
            if bin_path:
                subprocess.Popen([bin_path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
                return
        if target.startswith(("/", "~")):
            subprocess.Popen(["xdg-open", os.path.expanduser(target)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            return
        raise ValueError(f"Unsupported open target on Linux: {target}")

    if verb == "type":
        m = re.match(r'^type\s+["\'](.*)["\']\s*$', line, re.DOTALL)
        text = unescape_text(m.group(1) if m else line[4:].strip())
        time.sleep(0.03)
        for ch in text:
            type_char(x11, xtst, dpy, ch)
        return


def main():
    if "--self-test" in sys.argv:
        load_x11()
        assert unescape_text(r"YouTube\n") == "YouTube\n"
        assert parse_coord_line("click(375, 290)") == "click 375 290"
        assert parse_coord_line('type "a, b"') == 'type "a, b"'
        assert parse_coord_line('open "https://youtube.com"') == 'open "https://youtube.com"'
        assert scroll_buttons(0, 500)[1] == 5
        assert scroll_buttons(0, -500)[1] == 4
        assert scroll_buttons(200, 0)[0] == 7
        print(json.dumps({"ok": True}))
        return

    payload = json.loads(sys.stdin.read() or "{}")
    x11, xtst = load_x11()
    dpy = x11.XOpenDisplay(None)
    if not dpy:
        print(json.dumps({"ok": False, "error": "Cannot open X11 display"}))
        return
    try:
        execute_line(x11, xtst, dpy, payload)
        print(json.dumps({"ok": True}))
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}))
    finally:
        x11.XCloseDisplay(dpy)


if __name__ == "__main__":
    main()

'use strict';
// The I-PAC is a keyboard, so every control on the panel is a key. This table
// links the three names one key has: the browser's KeyboardEvent.code, MAME's
// KEYCODE_* name and the Linux input code (used to watch for the "exit game"
// hold while MAME has the screen).

const T = [
  // code, mame, linux
  ['Escape', 'ESC', 1], ['Digit1', '1', 2], ['Digit2', '2', 3], ['Digit3', '3', 4], ['Digit4', '4', 5],
  ['Digit5', '5', 6], ['Digit6', '6', 7], ['Digit7', '7', 8], ['Digit8', '8', 9], ['Digit9', '9', 10],
  ['Digit0', '0', 11], ['Minus', 'MINUS', 12], ['Equal', 'EQUALS', 13], ['Backspace', 'BACKSPACE', 14],
  ['Tab', 'TAB', 15], ['KeyQ', 'Q', 16], ['KeyW', 'W', 17], ['KeyE', 'E', 18], ['KeyR', 'R', 19],
  ['KeyT', 'T', 20], ['KeyY', 'Y', 21], ['KeyU', 'U', 22], ['KeyI', 'I', 23], ['KeyO', 'O', 24],
  ['KeyP', 'P', 25], ['BracketLeft', 'OPENBRACE', 26], ['BracketRight', 'CLOSEBRACE', 27],
  ['Enter', 'ENTER', 28], ['ControlLeft', 'LCONTROL', 29], ['KeyA', 'A', 30], ['KeyS', 'S', 31],
  ['KeyD', 'D', 32], ['KeyF', 'F', 33], ['KeyG', 'G', 34], ['KeyH', 'H', 35], ['KeyJ', 'J', 36],
  ['KeyK', 'K', 37], ['KeyL', 'L', 38], ['Semicolon', 'COLON', 39], ['Quote', 'QUOTE', 40],
  ['Backquote', 'TILDE', 41], ['ShiftLeft', 'LSHIFT', 42], ['Backslash', 'BACKSLASH', 43],
  ['KeyZ', 'Z', 44], ['KeyX', 'X', 45], ['KeyC', 'C', 46], ['KeyV', 'V', 47], ['KeyB', 'B', 48],
  ['KeyN', 'N', 49], ['KeyM', 'M', 50], ['Comma', 'COMMA', 51], ['Period', 'STOP', 52],
  ['Slash', 'SLASH', 53], ['ShiftRight', 'RSHIFT', 54], ['NumpadMultiply', 'ASTERISK', 55],
  ['AltLeft', 'LALT', 56], ['Space', 'SPACE', 57], ['CapsLock', 'CAPSLOCK', 58],
  ['F1', 'F1', 59], ['F2', 'F2', 60], ['F3', 'F3', 61], ['F4', 'F4', 62], ['F5', 'F5', 63],
  ['F6', 'F6', 64], ['F7', 'F7', 65], ['F8', 'F8', 66], ['F9', 'F9', 67], ['F10', 'F10', 68],
  ['NumLock', 'NUMLOCK', 69], ['ScrollLock', 'SCRLOCK', 70], ['Numpad7', '7_PAD', 71],
  ['Numpad8', '8_PAD', 72], ['Numpad9', '9_PAD', 73], ['NumpadSubtract', 'MINUS_PAD', 74],
  ['Numpad4', '4_PAD', 75], ['Numpad5', '5_PAD', 76], ['Numpad6', '6_PAD', 77],
  ['NumpadAdd', 'PLUS_PAD', 78], ['Numpad1', '1_PAD', 79], ['Numpad2', '2_PAD', 80],
  ['Numpad3', '3_PAD', 81], ['Numpad0', '0_PAD', 82], ['NumpadDecimal', 'DEL_PAD', 83],
  ['F11', 'F11', 87], ['F12', 'F12', 88], ['NumpadEnter', 'ENTER_PAD', 96],
  ['ControlRight', 'RCONTROL', 97], ['NumpadDivide', 'SLASH_PAD', 98], ['AltRight', 'RALT', 100],
  ['Home', 'HOME', 102], ['ArrowUp', 'UP', 103], ['PageUp', 'PGUP', 104], ['ArrowLeft', 'LEFT', 105],
  ['ArrowRight', 'RIGHT', 106], ['End', 'END', 107], ['ArrowDown', 'DOWN', 108],
  ['PageDown', 'PGDN', 109], ['Insert', 'INSERT', 110], ['Delete', 'DEL', 111],
  ['MetaLeft', 'LWIN', 125], ['MetaRight', 'RWIN', 126], ['ContextMenu', 'MENU', 127],
];

const byCode = new Map(T.map(([code, mame, linux]) => [code, { code, mame: 'KEYCODE_' + mame, linux }]));
const byLinux = new Map(T.map(([code, mame, linux]) => [linux, code]));

module.exports = {
  mameName: (code) => (byCode.get(code) || {}).mame,
  linuxCode: (code) => (byCode.get(code) || {}).linux,
  codeFromLinux: (n) => byLinux.get(n),
  known: (code) => byCode.has(code),
};

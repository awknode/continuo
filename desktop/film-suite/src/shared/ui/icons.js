// Migrated declarations: original text and comments preserved.
import { cn } from "@hermes/plugin-sdk";
import { jsx } from "react/jsx-runtime";


// ---------------------------------------------------------------------------
// Film Suite · Workstation frame (rebuild package R1). The approved look of
// the workstation sketch on the page Image module:
// workspace switch, tool rail, inspector, canvas with one zoom readout, right
// dock (Info / History / Kept), quiet jobs, Ctrl+K palette. Every action here
// calls the same useImageWorkbench functions as before; nothing new is faked.
// Design tokens are namespaced (--fw-*) and only set on .fsp / .fw.

// One icon set (24 px grid, 1.5 px stroke), copied of the approved sketch.
const FW_ICONS = {"move":"<path d=\"M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5\"/>",
  "hand":"<path d=\"M8 12V5.5a1.5 1.5 0 0 1 3 0V11M11 10V4.5a1.5 1.5 0 0 1 3 0V11M14 10.5V6a1.5 1.5 0 0 1 3 0v7c0 4.5-2.5 7.5-6.5 7.5-2.6 0-4.3-1.3-5.6-3.6L3.4 14a1.5 1.5 0 0 1 2.5-1.6L8 15\"/>",
  "rect":"<rect x=\"4\" y=\"5\" width=\"16\" height=\"14\" rx=\"1\" stroke-dasharray=\"3 2.6\"/>",
  "lasso":"<path d=\"M6.5 15.5C3.8 14.3 3 12.5 3 10.5 3 6.9 7 4 12 4s9 2.9 9 6.5S17 17 12 17c-1.3 0-2.5-.2-3.6-.5\" stroke-dasharray=\"3 2.4\"/><path d=\"M8 14.5c-1.6.4-2.4 1.5-2 2.8.4 1.2 1.8 1.6 1.8 3.2\"/>",
  "object":"<path d=\"M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M4 16v3a1 1 0 0 0 1 1h3\"/><path d=\"M11 11l8.5 3.2-3.6 1.4-1.4 3.6z\"/>",
  "crop":"<path d=\"M6 2.5V18h15.5M2.5 6H18v15.5\"/>",
  "brush":"<path d=\"M19.5 3.5l1 1-9 9.5-2.5-2.5z\"/><path d=\"M8.5 13C6.3 13 5 14.4 5 16.6c0 1.4-.9 2.4-2 2.4 1 1.3 2.7 2 4.2 2 2.4 0 4.3-1.9 4.3-4.3\"/>",
  "eraser":"<path d=\"M8.5 20.5L3.5 15.5a1.5 1.5 0 0 1 0-2.1l9.9-9.9a1.5 1.5 0 0 1 2.1 0l5 5a1.5 1.5 0 0 1 0 2.1L12 19.1\"/><path d=\"M8.5 20.5H20M7 10l7 7\"/>",
  "type":"<path d=\"M5 6V4h14v2M12 4v16M9 20h6\"/>",
  "spark":"<path d=\"M11 3.5l1.9 5.1 5.1 1.9-5.1 1.9L11 17.5l-1.9-5.1L4 10.5l5.1-1.9z\"/><path d=\"M18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z\"/>",
  "chev":"<path d=\"M7 10l5 5 5-5\"/>",
  "chev-l":"<path d=\"M14 7l-5 5 5 5\"/>",
  "chev-r":"<path d=\"M10 7l5 5-5 5\"/>",
  "plus":"<path d=\"M12 5v14M5 12h14\"/>",
  "minus":"<path d=\"M5 12h14\"/>",
  "x":"<path d=\"M6 6l12 12M18 6L6 18\"/>",
  "dice":"<rect x=\"4\" y=\"4\" width=\"16\" height=\"16\" rx=\"3.5\"/><circle cx=\"8.5\" cy=\"8.5\" r=\"1.4\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"15.5\" cy=\"8.5\" r=\"1.4\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"12\" cy=\"12\" r=\"1.4\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"8.5\" cy=\"15.5\" r=\"1.4\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"15.5\" cy=\"15.5\" r=\"1.4\" fill=\"currentColor\" stroke=\"none\"/>",
  "info":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 11v6M12 7.5h.01\"/>",
  "alert":"<path d=\"M10.3 4.2 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z\"/><path d=\"M12 9.5v4M12 17.2h.01\"/>",
  "history":"<path d=\"M3.5 12a8.5 8.5 0 1 0 2.8-6.3L3.5 8.3\"/><path d=\"M3.5 3.5v4.8h4.8M12 7.5V12l3 2\"/>",
  "star":"<path d=\"M12 2.8l2.9 5.8 6.4.9-4.7 4.5 1.2 6.4-5.8-3-5.8 3 1.2-6.4-4.7-4.5 6.4-.9z\"/>",
  "restore":"<path d=\"M3.5 12a8.5 8.5 0 1 0 2.8-6.3L3.5 8.3\"/><path d=\"M3.5 3.5v4.8h4.8\"/>",
  "pipette":"<path d=\"M12 6.5l5.5 5.5\"/><path d=\"M14.2 8.7l2.6-2.6a2.5 2.5 0 0 1 3.5 3.5l-2.6 2.6\"/><path d=\"M15.3 10.3L7 18.6 4.5 19.5l.9-2.5 8.3-8.3\"/>",
  "film":"<rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2\"/><path d=\"M7.5 5v14M16.5 5v14M3 9.5h4.5M3 14.5h4.5M16.5 9.5H21M16.5 14.5H21\"/>",
  "vary":"<rect x=\"3\" y=\"3\" width=\"8\" height=\"8\" rx=\"1.5\"/><rect x=\"13\" y=\"3\" width=\"8\" height=\"8\" rx=\"1.5\"/><rect x=\"3\" y=\"13\" width=\"8\" height=\"8\" rx=\"1.5\"/><path d=\"M17 14v6M14 17h6\"/>",
  "fit":"<path d=\"M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5\"/>",
  "search":"<circle cx=\"10.5\" cy=\"10.5\" r=\"6.5\"/><path d=\"M15.5 15.5L21 21\"/>",
  "folder":"<path d=\"M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z\"/>",
  "pencil":"<path d=\"M15.5 4.5l4 4L8 20H4v-4z\"/>",
  // Lane w46-eg G-b (FRM-048): Continuo's settings (a cog, Lucide settings, ISC), on Start.
  "gear":"<path d=\"M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>",
  "sliders":"<path d=\"M4 7h9M17 7h3M4 17h3M11 17h9\"/><circle cx=\"15\" cy=\"7\" r=\"2\"/><circle cx=\"9\" cy=\"17\" r=\"2\"/>",
  "refs":"<rect x=\"7\" y=\"3\" width=\"14\" height=\"14\" rx=\"2\"/><path d=\"M17 21H5a2 2 0 0 1-2-2V7\"/><path d=\"M21 13l-4-4-6.5 6.5\"/>",
  "lora":"<path d=\"M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0z\"/><path d=\"M12 17v4\"/>",
  "image":"<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><circle cx=\"9\" cy=\"10\" r=\"1.8\"/><path d=\"M21 16l-5-5-9.5 9\"/>",
  "layers":"<path d=\"M12 3l9 5-9 5-9-5z\"/><path d=\"M3 12.5l9 5 9-5M3 16.5l9 5 9-5\"/>",
  "panel-r":"<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M15 4v16\"/>",
  "check":"<path d=\"M5 12.5l4.5 4.5L19.5 7\"/>",
  "nav":"<rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2\"/><rect x=\"10\" y=\"9\" width=\"7\" height=\"6\"/>",
  "ab":"<rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2\"/><path d=\"M12 3v18\"/>",
  "eye":"<path d=\"M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z\"/><circle cx=\"12\" cy=\"12\" r=\"2.8\"/>","eye-off":"<path d=\"M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z\"/><circle cx=\"12\" cy=\"12\" r=\"2.8\"/><path d=\"M4 4l16 16\"/>",
  "sel-new":"<rect x=\"4\" y=\"5\" width=\"16\" height=\"14\" rx=\"1\"/>","sel-add":"<rect x=\"3\" y=\"3\" width=\"12\" height=\"12\" rx=\"1\"/><path d=\"M15 9h6v12H9v-6\"/>","sel-sub":"<rect x=\"3\" y=\"3\" width=\"12\" height=\"12\" rx=\"1\"/><path d=\"M15 9h6v12H9v-6\" stroke-dasharray=\"2 2\"/>","sel-int":"<rect x=\"3\" y=\"3\" width=\"12\" height=\"12\" rx=\"1\" stroke-dasharray=\"2 2\"/><rect x=\"9\" y=\"9\" width=\"12\" height=\"12\" rx=\"1\" stroke-dasharray=\"2 2\"/><rect x=\"9\" y=\"9\" width=\"6\" height=\"6\"/>","quick":"<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><circle cx=\"12\" cy=\"12\" r=\"4.5\" stroke-dasharray=\"2.4 2\"/>","lock":"<rect x=\"5\" y=\"11\" width=\"14\" height=\"9\" rx=\"1.5\"/><path d=\"M8 11V8a4 4 0 0 1 8 0v3\"/>","grip":"<circle cx=\"9\" cy=\"6\" r=\"1\"/><circle cx=\"15\" cy=\"6\" r=\"1\"/><circle cx=\"9\" cy=\"12\" r=\"1\"/><circle cx=\"15\" cy=\"12\" r=\"1\"/><circle cx=\"9\" cy=\"18\" r=\"1\"/><circle cx=\"15\" cy=\"18\" r=\"1\"/>",
  "play":"<path d=\"M7 4.5v15l12-7.5z\"/>",
  "pause":"<path d=\"M8 5v14M16 5v14\"/>",
  "stepb":"<path d=\"M6 5v14M18 5.5v13L9 12z\"/>",
  "stepf":"<path d=\"M18 5v14M6 5.5v13L15 12z\"/>",
  "loop":"<path d=\"M4 11V9a3 3 0 0 1 3-3h12l-3-3M20 13v2a3 3 0 0 1-3 3H5l3 3\"/>",
  "vol":"<path d=\"M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11\"/>",
  "wave":"<path d=\"M3 12h2M7 8v8M11 5v14M15 9v6M19 7v10M21 12h0\"/>",
  "music":"<path d=\"M9 18V5.5l11-2V16\"/><circle cx=\"6.5\" cy=\"18\" r=\"2.5\"/><circle cx=\"17.5\" cy=\"16\" r=\"2.5\"/>",
  "cloud":"<path d=\"M7 18.5h10.5a4 4 0 0 0 .6-8 6 6 0 0 0-11.6 1.6A3.3 3.3 0 0 0 7 18.5z\"/>",
  "pc":"<rect x=\"3\" y=\"4.5\" width=\"18\" height=\"12\" rx=\"1.5\"/><path d=\"M9 20h6M12 16.5V20\"/>",
  "grid":"<rect x=\"4\" y=\"4\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"13\" y=\"4\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"4\" y=\"13\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"13\" y=\"13\" width=\"7\" height=\"7\" rx=\"1\"/>",
  "player":"<rect x=\"3\" y=\"5\" width=\"18\" height=\"12\" rx=\"1.5\"/><path d=\"M10.5 8.5v5l4-2.5zM3 20h18\"/>",
  "video":"<rect x=\"3\" y=\"6\" width=\"13\" height=\"12\" rx=\"1.5\"/><path d=\"M16 10.5l5-3v9l-5-3\"/>",
  "cont":"<path d=\"M3 6h9v12H3zM15 12h6M18 9l3 3-3 3\"/>",
  "snap":"<path d=\"M4 8h3l1.5-2.5h7L17 8h3v11H4z\"/><circle cx=\"12\" cy=\"13\" r=\"3.2\"/>",
  "clock":"<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M12 7.5V12l3 2\"/>",
  "stop":"<rect x=\"6\" y=\"6\" width=\"12\" height=\"12\" rx=\"1.5\"/>",
  "arrow":"<path d=\"M4 12h15M14 7l5 5-5 5\"/>",
  "kf":"<path d=\"M12 4l6 8-6 8-6-8z\"/>",
  "nostop":"<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><rect x=\"9\" y=\"9\" width=\"6\" height=\"6\" rx=\".8\"/><path d=\"M6 18L18 6\"/>",
  "plug":"<path d=\"M9 3v4M15 3v4M7 7h10v4a5 5 0 0 1-10 0zM12 16v5\"/>",
  "unlock":"<rect x=\"5\" y=\"10.5\" width=\"14\" height=\"9.5\" rx=\"1.5\"/><path d=\"M8 10.5V8a4 4 0 0 1 7.6-1.7\"/>",
  "safe":"<rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"1.5\"/><path d=\"M6.5 10.5v-2h2.5M15 8.5h2.5v2M6.5 13.5v2h2.5M15 15.5h2.5v-2\"/>",
  "seed-fixed":"<path d=\"M9 3.5h6M10 3.5l-.5 6L6.5 13h11l-3-3.5-.5-6M12 13v7.5\"/>",
  "seed-inc":"<path d=\"M3 12h7M6.5 8.5v7M15 8l3-2.5v13M15 18.5h6\"/>",
  "seed-dec":"<path d=\"M3 12h7M15 8l3-2.5v13M15 18.5h6\"/>",
  "shuffle":"<path d=\"M3 7h3.5c2 0 3.2 1 4.5 3l2 4c1.3 2 2.5 3 4.5 3H21M3 17h3.5c2 0 3.2-1 4.5-3M13 10c1.3-2 2.5-3 4.5-3H21M18 4l3 3-3 3M18 14l3 3-3 3\"/>",
  "swap":"<path d=\"M4 8h15M15.5 4.5 19 8l-3.5 3.5M20 16H5M8.5 12.5 5 16l3.5 3.5\"/>",
  "link":"<path d=\"M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1\"/>",
  "unlink":"<path d=\"M13 6.3l1-1a4 4 0 0 1 5.7 5.7l-1.5 1.5M11 17.7l-1 1a4 4 0 0 1-5.7-5.7l1.5-1.5M8 3v3M3 8h3M16 21v-3M21 16h-3\"/>",
  "compare":"<rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2\"/><path d=\"M12 3v18\"/>",
  "tat":"<circle cx=\"12\" cy=\"12\" r=\"4.5\"/><circle cx=\"12\" cy=\"12\" r=\"1\" fill=\"currentColor\" stroke=\"none\"/><path d=\"M12 2.5v4M12 17.5v4M9.5 4.8L12 2.5l2.5 2.3M9.5 19.2l2.5 2.3 2.5-2.3\"/>",
  "rot-l":"<path d=\"M4.5 10a8 8 0 1 1 1.6 6.6\"/><path d=\"M4 4.5V10h5.5\"/>",
  "rot-r":"<path d=\"M19.5 10a8 8 0 1 0-1.6 6.6\"/><path d=\"M20 4.5V10h-5.5\"/>",
  "flip-h":"<path d=\"M12 3v18\" stroke-dasharray=\"2 2\"/><path d=\"M9 6 3 18h6zM15 6l6 12h-6z\"/>",
  "flip-v":"<path d=\"M3 12h18\" stroke-dasharray=\"2 2\"/><path d=\"M6 9 18 3v6zM6 15l12 6v-6z\"/>",
  "level":"<path d=\"M3 16 21 8\"/><path d=\"M3 20h18\" stroke-dasharray=\"2 2\"/><circle cx=\"12\" cy=\"12\" r=\"1.5\"/>",
  // Lane p5c-scr (Script toolbar): undo-2, redo-2, focus, ellipsis from Lucide (https://lucide.dev), ISC licence:
  // Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT); all other copyright (c) Lucide Contributors 2022.
  "undo":"<path d=\"M9 14 4 9l5-5\"/><path d=\"M4 9h10.5a5.5 5.5 0 0 1 0 11H11\"/>",
  "redo":"<path d=\"m15 14 5-5-5-5\"/><path d=\"M20 9H9.5a5.5 5.5 0 0 0 0 11H13\"/>",
  "focus":"<circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2\"/>",
  "more":"<circle cx=\"5\" cy=\"12\" r=\"1\"/><circle cx=\"12\" cy=\"12\" r=\"1\"/><circle cx=\"19\" cy=\"12\" r=\"1\"/>",
  // Lane p5d-scr (Script inspector place chip, focus mode): map-pin and scan-text from Lucide (https://lucide.dev), ISC licence:
  // Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT); all other copyright (c) Lucide Contributors 2022.
  "place":"<path d=\"M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0\"/><circle cx=\"12\" cy=\"10\" r=\"3\"/>",
  "focus-text":"<path d=\"M3 7V5a2 2 0 0 1 2-2h2\"/><path d=\"M17 3h2a2 2 0 0 1 2 2v2\"/><path d=\"M21 17v2a2 2 0 0 1-2 2h-2\"/><path d=\"M7 21H5a2 2 0 0 1-2-2v-2\"/><path d=\"M7 8h8\"/><path d=\"M7 12h10\"/><path d=\"M7 16h6\"/>",
  // Maintainer review (SCR-068): the scene-list toggle, the mirror of panel-r.
  "panel-l":"<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M9 4v16\"/>",
  // Lane p5e-cut (cut decision 12): Fit to beats as a command icon (a clip snapped onto beat ticks).
  "fit-beats":"<rect x=\"4\" y=\"4.5\" width=\"12\" height=\"7\" rx=\"1\"/><path d=\"M4 15v5M8 17v3M12 15v5M16 17v3M20 15v5\"/>",
  // Lane p6-cut (CUT-099): Snap as a magnet (Lucide magnet, ISC) and Blade as a double-edged razor blade, as the
  // Resolve / Premiere tool rows draw them (the camera and crop shapes read as other tools).
  "magnet":"<path d=\"m6 15-4-4 6.75-6.77a7.79 7.79 0 0 1 11 11L13 22l-4-4 6.39-6.36a2.14 2.14 0 0 0-3-3L6 15\"/><path d=\"m5 8 4 4\"/><path d=\"m12 15 4 4\"/>",
  "blade":"<path d=\"M9.5 8.5h-6a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1h6M14.5 8.5h6a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-6\"/><path d=\"M12 2.5v19\"/>",
  // Lane w14-scr (SCR-071): previous change on the Hermes line (Lucide chevron-up, ISC).
  "chev-up":"<path d=\"m18 15-6-6-6 6\"/>",
  // Lane w16-scr (Tafel 4a \"In this scene\"): who is in the scene (Lucide users, ISC).
  "users":"<path d=\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\"/><circle cx=\"9\" cy=\"7\" r=\"4\"/><path d=\"M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75\"/>",
  // Lane w16-tv (D-2 Tafel 2, tafel2-kit variants-d2.js icon set): the Audio Edit tool row's Range, Marker, Beat here,
  // Whole song and Lanes glyphs, drawn on the board.
  "range":"<path d=\"M5.5 4H3v16h2.5M18.5 4H21v16h-2.5\"/><rect x=\"6.5\" y=\"8.5\" width=\"11\" height=\"7\" rx=\"1\" fill=\"currentColor\" fill-opacity=\".35\"/>",
  "flag":"<path d=\"M6 21V4M6 4h11l-2.5 4L17 12H6\"/>",
  "beat-here":"<path d=\"M12 8v13M9.5 3.5h5L12 7z\"/><path d=\"M4.5 15v5M8 17v3M16 17v3M19.5 15v5\"/>",
  "whole":"<path d=\"M3 5v14M21 5v14M7 12h10M10 8.5 6.5 12l3.5 3.5M14 8.5l3.5 3.5-3.5 3.5\"/>",
  "lanes":"<rect x=\"3\" y=\"4.5\" width=\"18\" height=\"15\" rx=\"1.5\"/><path d=\"M3 12h18M8.5 4.5v15\"/>",
  "to-start":"<path d=\"M6 5v14\"/><path d=\"M18 6l-9 6 9 6z\"/>",
  "play-io":"<path d=\"M5 5v14M19 5v14\"/><path d=\"M9.5 8.5v7l5.5-3.5z\" fill=\"currentColor\"/>",
  "metronome":"<path d=\"M9.5 3h5l3.5 18H6z\"/><path d=\"M12 16l5-9\"/><path d=\"M8 16h8\"/><circle cx=\"14.6\" cy=\"11.3\" r=\"1.5\" fill=\"currentColor\" stroke=\"none\"/>",
  "wand":"<path d=\"M4 20L15 9\"/><path d=\"M14 6l1-2 1 2 2 1-2 1-1 2-1-2-2-1z\"/><path d=\"M19 12.5l.5-1 .5 1 1 .5-1 .5-.5 1-.5-1-1-.5z\"/>",
  // Lane w39-p2-icons (a design study, the artist's Cut / Video notes): glyphs an editor names without
  // a tooltip, drawn in this house style from the shared NLE conventions (no vendor artwork): Select = cursor, Trim = edit
  // point ][, Blade = notched razor, Slip = content moves inside the clip, Slide = the clip moves between its edges, zoom =
  // magnifier, Show in folder = folder + out arrow, Open large = expand arrows, Open in Media = the library. One glyph, one meaning.
  "pointer":"<path d=\"M6 3.5v15.2l4.1-4 2.9 6.3 2.6-1.2-2.9-6.2h5.6z\"/>",
  "trim":"<path d=\"M9.5 7H3.5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h6\"/><path d=\"M9.5 3.5v17\"/><path d=\"M13 12h8.5M16 8.5 12.5 12l3.5 3.5M18 8.5l3.5 3.5-3.5 3.5\"/>",
  "slip":"<rect x=\"2.5\" y=\"7\" width=\"19\" height=\"10\" rx=\"1\"/><path d=\"M7 12h10M9 10l-2 2 2 2M15 10l2 2-2 2\"/>",
  "slide":"<rect x=\"10\" y=\"6\" width=\"4\" height=\"12\" rx=\"1\"/><path d=\"M2.5 12H7M17 12h4.5M6 8 2 12l4 4M18 8l4 4-4 4\"/>",
  "zoom-in":"<circle cx=\"10\" cy=\"10\" r=\"7\"/><path d=\"M15.2 15.2 20.5 20.5M7 10h6M10 7v6\"/>",
  "zoom-out":"<circle cx=\"10\" cy=\"10\" r=\"7\"/><path d=\"M15.2 15.2 20.5 20.5M7 10h6\"/>",
  "zoom-range":"<path d=\"M5.5 4H3v16h2.5M18.5 4H21v16h-2.5\"/><circle cx=\"11\" cy=\"11\" r=\"5\"/><path d=\"M14.6 14.6 17.5 17.5\"/>",
  "marker":"<path d=\"M7.5 4.5h9v9.5L12 18.5 7.5 14z\"/>",
  "markers":"<path d=\"M3 5h7v6.5l-3.5 3L3 11.5z\"/><path d=\"M14 6.5h7M14 11.5h7M14 16.5h5\"/>",
  "kf-track":"<path d=\"M2 12h2M10 12h4M20 12h2\"/><path d=\"M7 6.5l3 5.5-3 5.5-3-5.5zM17 6.5l3 5.5-3 5.5-3-5.5z\"/>",
  "reveal":"<path d=\"M3 7.5A1.5 1.5 0 0 1 4.5 6H8.5l2 2.5h9A1.5 1.5 0 0 1 21 10v8.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z\"/><path d=\"M11 17l6-6M12.5 11H17v4.5\"/>",
  "expand":"<path d=\"M14 4h6v6M20 4l-6.5 6.5M10 20H4v-6M4 20l6.5-6.5\"/>",
  "library":"<rect x=\"4\" y=\"4\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"13\" y=\"4\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"4\" y=\"13\" width=\"7\" height=\"7\" rx=\"1\"/><path d=\"M14 20l6-6M15.5 14H20v4.5\"/>",
  "speed":"<path d=\"M4.2 17a8.5 8.5 0 1 1 15.6 0\"/><path d=\"M12 14.5l4-5\"/><circle cx=\"12\" cy=\"14.5\" r=\"1\" fill=\"currentColor\" stroke=\"none\"/>",
  "range-picture":"<path d=\"M5.5 4H3v16h2.5M18.5 4H21v16h-2.5\"/><rect x=\"6.5\" y=\"6.5\" width=\"11\" height=\"11\" rx=\"1\"/><path d=\"M7 17l3.5-4 3 3.5\"/><circle cx=\"10\" cy=\"9.8\" r=\"1.3\" fill=\"currentColor\" stroke=\"none\"/>",
  "bar-one":"<path d=\"M5 4v16\"/><path d=\"M11 8.5 14 6v12.5M11 18.5h6\"/>",
  "list":"<path d=\"M9 6h11M9 12h11M9 18h11\"/><circle cx=\"4.5\" cy=\"6\" r=\"1\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"4.5\" cy=\"12\" r=\"1\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"4.5\" cy=\"18\" r=\"1\" fill=\"currentColor\" stroke=\"none\"/>",
  "loupe":"<rect x=\"3\" y=\"3.5\" width=\"18\" height=\"12\" rx=\"1.5\"/><rect x=\"3\" y=\"18\" width=\"4\" height=\"2.5\" rx=\".5\"/><rect x=\"10\" y=\"18\" width=\"4\" height=\"2.5\" rx=\".5\"/><rect x=\"17\" y=\"18\" width=\"4\" height=\"2.5\" rx=\".5\"/>"
}

function FwIcon({ name, className }) {
  return jsx('svg', { className: cn('fw-ic', className), viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false', dangerouslySetInnerHTML: { __html: FW_ICONS[name] || '' } })
}

export { FW_ICONS, FwIcon };

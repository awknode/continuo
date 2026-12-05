// Image's commands live in Hermes' own command palette (Ctrl/⌘+K): one palette
// for the whole app (L8-02). The rows exist while Image is on screen; the
// module registers them when it becomes visible (again when the workspace
// changes, so the selection commands show only in Edit) and removes them when
// it hides. Each row reads the live command through the ref, so the label is
// fixed and the state current. A command that cannot run says why in the row's
// note; running it anyway shows that reason and changes nothing.
//
// The agent reaches the very same list: state.commands is imageCommandList()
// and the action run_command {id} runs runImageCommand() on the same entry the
// palette row runs (agent parity, P12). One list, one runner, no second path.
//
// Image's keys stay Image's own (the module's key handler), not Hermes keybinds:
// a contributed keybind has no `when` scope, so it would take its chord in the
// whole app (Ctrl/⌘+I would stop being Tab in the terminal while Image is open).
import { contribute } from "../../shared/api/runtime.js";
import { PALETTE_AREA, host, icons } from "@hermes/plugin-sdk";

const IMAGE_PALETTE_PREFIX = 'Image: '
// Film Suite icon name -> the Hermes icon the palette row shows (the palette's own set). Named
// members, not a computed lookup, so the SDK baseline check resolves every icon (desktop-baseline.cjs).
const paletteIcons = () => (icons ? { play: icons.Play, star: icons.Bookmark, restore: icons.RefreshCw, film: icons.MonitorPlay, sliders: icons.SlidersHorizontal, vary: icons.Layers3, grid: icons.LayoutDashboard, image: icons.ImageIcon, object: icons.Eye, rect: icons.Square, folder: icons.FolderOpen, history: icons.Clock, pencil: icons.Pencil } : {})
const paletteIcon = name => paletteIcons()[name] || undefined

/** The commands Image offers right now: the selection commands only in Edit. */
function imageCommandList(commands, editOn) {
  return (commands || []).filter(Boolean).filter(cmd => editOn || !String(cmd.id).startsWith('sel-'))
}

/** Run one command as a palette row does: refused with its reason, or run. The agent's run_command passes its bridge
 *  action id (w45-s9); a command that makes jobs (agentRun) names it on its submit, every other runs as a click. */
function runImageCommand(cmd, bridgeActionId) {
  if (!cmd) return { ok: false, why: 'No such command here now' }
  if (cmd.why) return { ok: false, why: cmd.why }
  if (bridgeActionId && cmd.agentRun) cmd.agentRun(bridgeActionId)
  else cmd.run()
  return { ok: true, why: '' }
}

function imagePaletteRows(commandsRef, ids) {
  const now = id => (commandsRef.current || []).find(cmd => cmd && cmd.id === id)
  return ids.map(id => now(id)).filter(Boolean).map(cmd => ({
    id: 'image-' + cmd.id,
    area: PALETTE_AREA,
    data: {
      id: 'film-suite.image.' + cmd.id,
      label: IMAGE_PALETTE_PREFIX + cmd.label,
      icon: paletteIcon(cmd.icon),
      detail: () => { const live = now(cmd.id); return live && live.why ? live.why : '' },
      run: () => {
        const live = now(cmd.id)
        if (!live) return
        const done = runImageCommand(live)
        if (!done.ok && host && host.notify) host.notify({ kind: 'info', title: IMAGE_PALETTE_PREFIX + live.label, message: done.why })
      }
    }
  }))
}

/** Register the palette rows for these command ids; returns the disposer. */
function contributeImageCommands(commandsRef, ids) {
  return contribute(imagePaletteRows(commandsRef, ids)) || (() => {})
}

export { IMAGE_PALETTE_PREFIX, contributeImageCommands, imageCommandList, imagePaletteRows, runImageCommand };

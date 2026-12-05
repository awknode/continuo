// Migrated declarations: original text and comments preserved.
import { FilmSuiteMusicView } from "../../music/view/film-suite-music-view.js";
import { ShootWorkspaceView } from "../classic/shoot-workspace-view.js";
import { FilmSuiteShootView } from "../view/film-suite-shoot-view.js";
import { useShootWorkbench } from "../workbench.js";
import React from "react";
import { jsx, jsxs } from "react/jsx-runtime";


function ShootWorkspace(props) {
  const wb = useShootWorkbench(props)
  const suite = props.suite
  if (!suite) return jsx(ShootWorkspaceView, { wb })
  // One stable tree: switching Shoot <-> Music only toggles `hidden`, so the
  // single MusicTimeline (audio, transport, bridge) is not remounted.
  const musicOn = suite.module === 'music'
  return jsxs(React.Fragment, { children: [
    jsx('div', { className: 'fsh-side', hidden: !musicOn, 'data-side': 'music', children: jsx(FilmSuiteMusicView, { wb, suite }) }, 'music'),
    jsx('div', { className: 'fsh-side', hidden: musicOn, 'data-side': 'shoot', children: jsx(FilmSuiteShootView, { wb, suite }) }, 'shoot')
  ] })
}

export { ShootWorkspace };

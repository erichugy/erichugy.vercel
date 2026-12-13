import * as THREE from "three";

import { smootherstep } from "../lib/motion";
import type { CreateControls } from "../stage/types";
import { createBoard } from "../tools/board";
import { createRake } from "../tools/rake";
import { createSandTool } from "../tools/sandTool";
import { createStick } from "../tools/stick";
import { createToolkit } from "../tools/toolkit";
import { createTray } from "../tools/tray";

// Coming from another page the strip slides up into place from below the
// view, a beat after the rake sets off, so the eye follows the rake to it.
const ENTER_DELAY = 0.15;
const ENTER_TIME = 1.1;
const EXIT_TIME = 0.8;
// Where the strip slides from and back to: along the table towards the
// viewer, past the bottom of the view. Kept at table height, so it never
// passes under the box and shows through it.
const AWAY = new THREE.Vector3(0, 0, 1.6);

/**
 * The full toolset: rake, stick and board on a strip in front of the box,
 * picked up and worked on the sand round the garden's objects.
 */
export const createTrayControls: CreateControls = (stage, arrival) => {
  const { sand, garden } = stage;
  const tray = createTray(stage.tableY);
  stage.scene.add(tray.group);
  // Laid across the strip evenly along its length, all at the same slight
  // slant so the rake fits a narrow strip.
  const slant = 0.18;
  const rake = createSandTool("rake", createRake({ x: -0.215, z: -0.47, heading: Math.PI / 2 + slant }), sand);
  const tools = [
    rake,
    createSandTool("stick", createStick({ x: -0.175, z: 0, heading: Math.PI / 2 + slant }), sand),
    createSandTool("board", createBoard({ x: 0, z: 0.47, heading: slant }), sand),
  ];
  for (const tool of tools) stage.scene.add(tool.object);

  // The strip rides with the camera, so it stays still on screen while the
  // box sways with the pointer.
  tray.group.matrixAutoUpdate = false;
  const home = tray.group.matrix.clone();

  // 0 out of view, 1 in place. A direct visit starts in place.
  let shown = arrival ? -ENTER_DELAY / ENTER_TIME : 1;
  let leaving = false;
  const offset = new THREE.Matrix4();
  const settle = (sway: THREE.Matrix4) => {
    const away = 1 - smootherstep(Math.min(1, Math.max(0, shown)));
    offset.makeTranslation(AWAY.x * away, AWAY.y * away, AWAY.z * away);
    tray.group.matrix.multiplyMatrices(sway, offset).multiply(home);
    tray.group.updateMatrixWorld(true);
  };
  // The tools' spots are on the strip, so it must be in place before the
  // toolkit reads them.
  settle(new THREE.Matrix4());

  const toolkit = createToolkit({
    canvas: stage.canvas,
    picker: stage.picker,
    tray,
    tools,
    spinner: stage.turntable,
    arrivals: arrival ?? undefined,
    reducedMotion: stage.reducedMotion,
  });

  return {
    update: (dt) => {
      toolkit.update(dt);
      for (const tool of tools) {
        const edge = tool.working();
        if (edge) garden.sweep(edge);
      }
    },
    place: (dt, sway) => {
      if (stage.reducedMotion()) shown = leaving ? 0 : 1;
      else if (leaving) shown = Math.max(0, shown - dt / EXIT_TIME);
      else shown = Math.min(1, shown + dt / ENTER_TIME);
      settle(sway);
      // After the strip, so the tools lying on it move with it.
      toolkit.place(dt);
    },
    bounds: () => {
      tray.group.matrix.copy(home);
      tray.group.updateMatrixWorld(true);
      return tray.bounds();
    },
    // The rake goes on to the next page from wherever it is, held or lying;
    // the stick and board ride away on the strip.
    leave: () => {
      toolkit.leave();
      leaving = true;
      const handover = new Map([["rake", rake.object.matrixWorld.clone()]]);
      rake.object.visible = false;
      return handover;
    },
    gone: () => leaving && shown <= 0,
    dispose: () => {
      toolkit.dispose();
      for (const tool of tools) {
        stage.scene.remove(tool.object);
        tool.dispose();
      }
      stage.scene.remove(tray.group);
      tray.dispose();
    },
  };
};

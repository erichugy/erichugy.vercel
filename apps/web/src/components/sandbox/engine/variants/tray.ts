import { createToolkit } from "../toolkit";
import { createBoard } from "../tools/board";
import { createSandTool } from "../tools/hand";
import { createRake } from "../tools/rake";
import { createStick } from "../tools/stick";
import { createTray } from "../tray";
import { createGardenTree } from "./tree";
import type { Controls, Stage } from "./types";

/**
 * The full toolset: rake, stick and board on a strip in front of the box,
 * picked up and worked on the sand round the seasonal maple in its middle.
 */
export function createTrayControls(stage: Stage): Controls {
  const tree = createGardenTree(stage);
  const sand = { ...stage.sand, obstacles: [tree.obstacle] };
  const tray = createTray(stage.tableY);
  stage.scene.add(tray.group);
  // Laid across the strip evenly along its length, all at the same slight
  // slant so the rake fits a narrow strip.
  const slant = 0.18;
  const tools = [
    createSandTool("rake", createRake({ x: -0.215, z: -0.47, heading: Math.PI / 2 + slant }), sand),
    createSandTool("stick", createStick({ x: -0.175, z: 0, heading: Math.PI / 2 + slant }), sand),
    createSandTool("board", createBoard({ x: 0, z: 0.47, heading: slant }), sand),
  ];
  for (const tool of tools) stage.scene.add(tool.object);
  const toolkit = createToolkit({
    canvas: stage.canvas,
    picker: stage.picker,
    tray,
    tools,
    spinner: stage.turntable,
    reducedMotion: stage.reducedMotion,
  });

  // The strip rides with the camera, so it stays still on screen while the
  // box sways with the pointer.
  tray.group.matrixAutoUpdate = false;
  const home = tray.group.matrix.clone();

  return {
    update: (dt) => {
      toolkit.update(dt);
      tree.update(dt);
      tree.sweep(tools);
    },
    setDay: tree.setDay,
    place: (dt, sway) => {
      tray.group.matrix.multiplyMatrices(sway, home);
      tray.group.updateMatrixWorld(true);
      // After the strip, so the tools lying on it move with it.
      toolkit.place(dt);
    },
    bounds: () => {
      tray.group.matrix.copy(home);
      tray.group.updateMatrixWorld(true);
      return [...tray.bounds(), ...tree.crown()];
    },
    dispose: () => {
      toolkit.dispose();
      for (const tool of tools) tool.dispose();
      tray.dispose();
      tree.dispose();
    },
  };
}

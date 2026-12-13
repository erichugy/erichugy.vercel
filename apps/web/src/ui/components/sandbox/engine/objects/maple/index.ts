import { mapleOn } from "../../lib/season";
import type { CreateObject } from "../types";
import { createMaple } from "./tree";

/** The maple in the middle of the box, regrown whenever the season changes. */
export const createMapleObject: CreateObject = (ctx) => {
  const plant = (day: number) => {
    const maple = createMaple({
      state: mapleOn(day),
      groundAt: ctx.groundAt,
      half: ctx.half,
      reducedMotion: ctx.reducedMotion,
    });
    ctx.box.add(maple.group);
    return maple;
  };
  const uproot = () => {
    ctx.box.remove(maple.group);
    maple.dispose();
  };
  let maple = plant(ctx.day);

  return {
    // The mound is the same in every season, so the first tree's stands for all of them.
    obstacle: maple.obstacle,
    sweep: (edge) => maple.sweep(edge),
    // A new season grows the tree afresh; the raked sand is left as it is.
    setDay: (day) => {
      uproot();
      maple = plant(day);
    },
    update: (dt) => maple.update(dt),
    // The crown is round, so it reaches the same however the box has turned.
    bounds: () => maple.crown,
    dispose: uproot,
  };
};

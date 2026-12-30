# CLAUDE.md

Command line tool: photos and videos of a building in, ISInOM 2027 map (`.omap`, 1:700) for CheeseMapper out.
TypeScript run directly by Node (>= 22.18, no build step). `README.md` explains use and the pipeline.

## Commands

```
npm test                              # unit tests, under a second
npm run typecheck
node src/cli.ts build <folder>        # redraw from existing plans, no Claude, free
node test/synthetic.ts <folder>       # render a test building with known dimensions (about 1 min)
node src/cli.ts map <folder>          # survey with Claude: 2 to 7 min for all floors, uses the plan's quota
node test/compare.ts <folder>         # survey against the true dimensions
node test/school.ts <folder>          # harder: L-shape, void, two staircases, furniture, locked rooms (about 40 s)
node test/school.ts <folder> --compare
node test/house.ts <folder>           # family house: four floors, garage, terraces, windows; also with --compare
node src/cli.ts build sample/house    # samples with finished plans, no Claude needed (also sample/school)
node sample/course.ts                 # example course on sample/school, written to its _karte folder
```

After changing `prompt.ts`, `plan.ts` or `claude.ts`, run synthetic, map and compare. After changing the drawing, run `build`
and look at the result in Mapper: `preview.png` paints in list order, Mapper paints by colour priority, so they can differ.

## Rules of the code

- Division of labour: Claude reports what is there, in metres (`plan.ts`). Code decides how it is drawn (`draw.ts`). Do not
  move drawing conventions into the prompt, or geometry that can be computed.
- A convention that needs new information from the footage changes three places: schema, prompt, drawing.
- Coordinates: metres, x right, y up, angles counter-clockwise from +x. Only `omap.ts` knows paper units (1 m = 1428.57)
  and the flipped y axis.
- Symbols are addressed by code (`1206`), never by id. `assets/` is a copy of the set in CheeseMapper; do not edit it here.
- JSON schema: no tuples (`prefixItems`), Claude Code rejects them.
- Claude Code runs with the Read tool only, confined to the media folder. Keep it that way: footage is untrusted input.
- Footage, plans and maps of real buildings are private. Never commit them, and use invented buildings in tests.
- TypeScript must be erasable (no enums, no parameter properties). Tabs. Commit messages: short imperative summary.

## Speed and accuracy

Nearly all the time is Claude thinking (about 250 s per floor of the school, 25,000 tokens), so floors run in parallel and the
overview sheets are sent along with the question. One run each on the school, `--reviews 0`, 30 Dec 2026:

| | both floors | worst wall | worst door |
| --- | --- | --- | --- |
| Opus 5.6 high (default) | 414 s | 0.00 m | 0.05 m |
| Opus 5.6 medium | 383 s | 0.50 m | 0.06 m |
| Opus 5.6 low | 298 s | 1.00 m | 1.10 m |
| Sonnet 5.6 medium | 364 s | 0.40 m | entrance missed |

The family house (four small floors, high, with the default review) takes about 340 s: worst wall 0.23 to 0.40 m, worst door 0.19 to 0.33 m, depending on the run.
The prompt leaves out lawns, roads and vehicles: without that Claude drew the whole garden, and a parked car as a cupboard.

High and medium ran before frame preparation got faster (81 s to 14 s for both floors). These are rendered images with a regular
tile grid; nobody has measured real footage yet. sharp's `stats()` is slow, use `sharpness()`.

## How indoor orienteering maps are drawn

Taken from two competition maps, Gymnasium Neufeld Bern (Dec 2026, 1:700) and Kantonsschule Wil (Nov 2026, 1:750, with
legend), and from a library in Hradec Králové (Dec 2026, 1:1000, with legend), the only one that names ISInOM as its
specification. Checked against two Nordic maps: Hagagymnasiet Norrköping (O-Ringen 2019, 1:620, with legend) and Hervanta
campus (2023, 1:1600). They agree unless noted. "Done" says who does it.

### Principles
- The map answers: where can I run, which door, which staircase, which floor. Correct topology beats exact dimensions.
- Every spot inside the outline has a meaning: runnable, closed, void or forbidden. No unexplained white areas.
- Draw what is fixed or heavy, leave out what moves (chairs, bins). The furniture layout tells rooms apart.
- What must be seen is enlarged (door gaps, wall thickness, toilets); passages stay open on paper if they are in reality.

### Areas
| On the map | Meaning | Symbol | Done |
| --- | --- | --- | --- |
| beige (white in ISInOM 2027) | runnable | 1203 | `runnable` |
| grey, in blocks, inner walls optional | closed room, shaft, solid | 521 | `closed` |
| pink (white in Neufeld and Wil) | void, light well, courtyard inside the outline | 1222 | `open_air` |
| light orange, purple outline (outline only in ISInOM 2027) | outdoor passage, terrace | 1203 + 1204 | `outdoor` |
| pink, or purple cross-hatching | part of a room out of bounds | 1222 | `out_of_bounds` |
| olive | must not be entered | 520 | `forbidden` |

White is runnable in ISInOM 2027, so a void must not stay white. The Hradec map paints it pink ("nic", nothing), and so do we.
The other maps print runnable beige and can leave voids white. Pink (1222) has a higher colour priority than stairs, so stairs
are cut out of it (`subtract`).

### Walls and doors
- Outside walls about twice as thick as inside walls. Piers, wall stubs and pillars are drawn: they are control sites.
- A usable door is a gap, without door leaf. A locked door is not drawn at all: the wall runs through.
- Closed rooms have no gap towards the corridor.
- Nothing is painted over a wall; areas end at its face (`trimToWalls`).

### Stairs
- Red goes up, blue goes down. Both ways: one footprint, split by a diagonal white gap about halfway along the flight going
  up. The near part is the flight up, everything behind the cut is the flight down (`drawTransition`).
- U-stairs have a black wall between the flights that stops before the landing. The sides are closed by walls or railings, so
  that the entry is obvious.
- Only one direction: one colour. Neufeld marks the half that cannot be entered in pink behind a diagonal gap, Wil colours
  the whole footprint. Hradec colours only what is below the cut and paints the rest pink behind a dotted line (512.200). We
  follow Neufeld because it shows the entry.
- Each staircase has one letter for the whole building, beside the stairs, at the same spot on every floor, preferably outside
  the outline or on grey (`placeLetters`). Two staircases next to each other have two letters. Lifts have none.
- Stairs crossing above each other (Hradec, staircase A): the upper one is hatched in white where they cross.
- A few steps within a floor, or stairs to a half level: single brown lines, no red or blue, no letter (`internalStairs`).
- The Nordic maps use red plus an arrow instead of red and blue, on the flight that changes the floor. Do not mix this in.

### Furniture
- Tables green with outline, one shape per group: rows as long rectangles, U and L and E shapes as one polygon, round tables
  as circles. The teacher's desk is separate, a piano has its own shape.
- Cupboards, lockers, shelves grey, flush with the wall. Side counters along walls are tables.
- Sofas, benches, beds, spectator rows teal ("Sitz- oder Liegemöbel").
- Toilets: cubicle walls are drawn, doors are not. WC and sink symbols stand at the wall and point into the room.

### Sources of the mappers
- Hradec was drawn from evacuation plans, Hagagymnasiet from drawings of the municipality. A photo of the
  evacuation plan of each floor is therefore the most valuable single picture.

### Sheet
- All floors in the same orientation and scale, each at the same spot of its cell, in a grid with the lowest floor at the
  bottom left. Thick blue lines between the cells, a big blue floor number in free space beside the plan (`layOut`).
- Floor numbers are as on site, including 0 and negative ones.
- Separate wings or buildings on the same floor keep their true position to each other, also if they touch only on another floor.
- Course setting is not part of the base map: controls, purple tapes, orange one-way arrows, forced crossings.

### Courses
`sample/course.ts` is a hand-made example, not part of the tool. It puts the overprint into its own map part "Course".
- Unrotated, the start (701) points up the page, the arrows 1771.200 (line) and 1771.300 (point) to the right, but the large
  arrow 1771.100 to the left.
- On paper 1:700 a control circle is 4.4 m wide, the start triangle 4.5 m, the finish 5.1 m, a control number 2.2 x 2.8 m. In
  small rooms put the numbers outside the outline.
- 1771.300 is 2.6 x 1.4 m, so it just fits a gallery or flight 1.5 m wide.
- Our own choices, not from a specification: course lines run straight across the sheet between floors, and a tape (1775)
  closes a flight to a floor that is not on the map.
- One-way passages can make a leg impossible: check every leg against walls, doors and arrows.

### Not covered yet
Crossing stairs, the outline of the floor above over an open passage (1111, dashed), areas full of loose chairs as a grey dot
pattern (we use 1407), stairs that are not rectangular (L-shaped, cut corners), curved walls and furniture, a different colour for outdoor passages, railings with the ticks on one
side, legend and title on the sheet.

### Sources to check
The IOF specification ISInOM (draft, <https://orienteering.sport/iof/mapping/>) and the IOF tutorial "Stairs in indoor
orienteering" (<https://omapwiki.orienteering.sport/tutorials/stairs-in-indoor-orienteering/>) have not been read: the wiki
blocks automated access. If they contradict this section, they win. Many example maps: <https://omaps.worldofo.com/> (also blocked).

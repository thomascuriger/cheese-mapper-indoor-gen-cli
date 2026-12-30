# cheese-mapper-indoor-gen-cli

Turns photos and videos of a building into an indoor orienteering map: Claude looks at the footage, works out
rooms, doors, stairs and dimensions, and the tool draws them with the ISInOM 2027 symbols at 1:700. The result is an
`.omap` file for [CheeseMapper](https://github.com/thomascuriger/cheese-mapper).

The dimensions are estimates. The map is a draft to correct on site, not a survey.

## Setup

- Node.js 22.18 or newer
- [Claude Code](https://claude.com/claude-code), logged in. No API key needed; usage counts towards your Claude plan.

```
npm install
npm link        # optional, makes the command "cheese-mapper-indoor-gen-cli" available everywhere
```

### macOS

Developed on Windows. Nothing in the code is specific to it, but the tool has not been tested on macOS yet.

- Run `npm install` on the Mac, do not copy `node_modules` from another system: `sharp` and ffmpeg differ per platform.
- ffmpeg is downloaded during `npm install`. If a proxy or `ignore-scripts` blocks that, run `brew install ffmpeg` and
  `export FFMPEG_PATH="$(which ffmpeg)"`. The scripts in `test/` that render videos read `FFMPEG_BIN` instead.
- `claude` must be in the `PATH`. Otherwise set `CLAUDE_PATH` to its executable.

To check the installation without Claude:

```
npm test
node src/cli.ts scan sample/house     # checks ffmpeg
node src/cli.ts build sample/house    # checks sharp and the drawing
```

## Use

One folder per floor. Subfolders are fine, their names are passed on as hints.

```
Schulhaus/
  EG/          IMG_01.MOV  IMG_02.HEIC
  1. stock/    rundgang.mp4  treppe.jpg  notizen.txt
  2. stock/    ...
```

Recognised names: `1. stock`, `2. OG`, `EG`, `Erdgeschoss`, `UG`, `2. UG`, `Keller`, `Dachstock`, `floor 3`, `level -1`, ...

```
node src/cli.ts scan  Schulhaus     # what would be used; sends nothing
node src/cli.ts map   Schulhaus     # survey and draw
node src/cli.ts build Schulhaus     # draw again from the edited plans, without Claude
```

Everything is written to `Schulhaus/_karte`:

| File | Content |
| --- | --- |
| `Schulhaus.omap` | the map, one map part per floor, floors next to each other |
| `report.md` | uncertain rooms, contradictions, what to check on site |
| `preview.png` | rough picture of the map |
| `plans/level1.json` | the survey of a floor in metres. Edit it, then run `build` |
| `media/` | scaled images and video frames, safe to delete |

`map` keeps existing plans. Delete a plan to survey that floor again (for example after adding footage), or use `--force` for all.
Other options: `--effort`, `--model`, `--fps`, `--max-frames`, `--reviews`, `--out`; see `map --help`.

**Privacy:** `map` sends the images and notes to Anthropic. They are sent without EXIF data, so without GPS position. People and
documents that are visible in the footage are sent too.

## Filming tips

- Walk slowly, camera level and horizontal, one continuous video per floor. Turn slowly.
- Start in front of a staircase, and film every staircase and lift on every floor: they align the floors.
- Photograph the evacuation plan on each floor, straight on and close enough to read. It shows the layout of the whole floor.
- Go into each room, or at least turn once in the doorway. Rooms that are not filmed become grey blocks at best.
- Add one measured length per floor in a text file, such as `Korridor ist 2.40 m breit`. It overrides the estimates and
  improves the scale more than anything else.

## How it works

1. **Frames** (`media.ts`): takes one frame per second, the sharpest of three candidates, and makes overview sheets.
2. **Survey** (`prompt.ts`, `claude.ts`): Claude Code runs without any tool except reading images in the media folder. It returns a
   plan that follows a fixed schema (`plan.ts`). It then sees its own plan as a drawing and corrects it.
3. **Stairs** (`stairs.ts`): all floors are surveyed at the same time (`--parallel`), each in its own coordinates. Then Claude
   says in one short step which staircase is which on the other floors. The tool turns and moves the floors until shared shafts
   lie on top of each other, makes sure that a flight going up arrives as a
   flight going down, adds staircases missing on the neighbouring floor, and gives each staircase one letter.
4. **Drawing** (`draw.ts`, `omap.ts`): cuts doors into walls and writes the objects into the empty symbol set in `assets/`.
   Conventions follow competition maps: rooms that are closed or were not filmed are grey, stairs that go both ways are
   cut by a diagonal white gap, letters stand beside the stairs, tables and shelves are drawn individually.

Not drawn: anything that belongs to the course, such as controls, tapes and one-way arrows.

## Development

```
npm test
npm run typecheck
node test/synthetic.ts <folder>     # renders a test building with known dimensions, then run "map" on it
node test/compare.ts <folder>       # survey against the true dimensions
node test/school.ts <folder>        # a harder building; add --compare after "map"
```

## Samples

Two invented buildings, ready to use: rendered videos of every floor, and the plans Claude made of them.

- `sample/school`: two floors, L-shaped, two staircases, a void, toilets, locked rooms
- `sample/house`: a family house on a slope with basement and garage, ground floor with terrace, first floor, set-back top floor with roof terrace, one staircase

Draw the maps and compare them with the true dimensions, without Claude:

```
node src/cli.ts build sample/house
node test/house.ts sample/house --compare
node test/school.ts sample/school --compare
```

`node src/cli.ts map sample/house -o <other folder>` surveys it again. Without `--compare` the two scripts render the videos.
To invent another building, copy `test/house.ts`; `test/building.ts` does the rendering and comparing.

GPL-3.0-or-later. The symbol set is the one from CheeseMapper.

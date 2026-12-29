# Four approaches to Bornholm

Each place has an original, metre-scale building ensemble and a separate distant mesh. The road network compresses the island by four, so the churches, smokehouses and tower have moved a few car lengths from their geographic centres. These are artistic interpretations for a 1976 race.

| Place | Reference dates | Road experience |
| --- | --- | --- |
| [Svaneke Vandtårn](https://www.arkitekturbilleder.dk/bygning/svaneke-vandtaarn) | 23–24 March 2025 | The three legs of Jørn Utzon’s 1952 seamark frame a working spiral stair. The added gravel drive splits at the stair. [Danish concrete architecture](https://www.teknologisk.dk/_/media/39927_D2%20Nordisk%20Betonarkitektur%20web.pdf#page=24) informed the rough board marks, cladding and underside. |
| [Hasle](https://hasleroegeri.dk/) | 23–24 March 2025 | Three curing ranges stand side by side near the west shore. The middle building’s two pairs of flues, slatted drying space and tiled workroom draw on the [industrial heritage study, p. 28](https://slks.dk/fileadmin/user_upload/SLKS/Omraader/Kulturarv/Bevaringsvaerdige_bygninger_og_miljoeer/Bevaringstemaer/Industri/Regionale_rapporter_om_industri/bornholm2.pdf#page=28). The turning space on the shore side and the gravel entrances are wider in the game. |
| [Ny Kirke](https://www.folkekirkenbornholm.dk/kirkerne/nyker) | 24 March 2025 | A white circular nave, shingled cone, east apse and red-tile porch behind a granite wall. Moving the detached bell tower closer fits a shorter courtyard. The lay-by is outside the gates. |
| [Aa Kirke](https://www.folkekirkenbornholm.dk/kirkerne/aakirkeby) and Torvet | 24 March 2025 | The two stepped gables on the west tower rise above the main road. The square joins directly to the church enclosure in the game. We imagined the shops, shortening the commercial block and omitting the [1997 sculpture](https://lex.dk/Aakirkeby). |

We studied 16 [Skråfoto](https://dataforsyningen.dk/data/skrfoto) images from Klimadatastyrelsen and [GeoDanmark plans](https://dataforsyningen.dk/data/danmarks-geografi---geodanmark) retrieved on 27 December 2026. [@geodanmark](https://www.geodanmark.dk/home/vejledninger/vilkaar-for-data-anvendelse/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The four surveys provided proportions, orientation and context. Each model and its physical plan was drawn anew. Neither downloaded maps nor photographs are embedded in game assets.

## Regeneration

Use the [architecture toolchain](../architecture/README.md#regeneration), Blender 5.2.6 LTS and the same locally installed Montserrat Bold (OFL) as the harbour signs. Set `BORN_ROADS_FONT` if needed. The buildings use the [film’s original material atlas and sources](../../../production/locations/README.md#surface-credits). No survey downloads, tokens or local survey files are needed to rebuild.

From the game directory, with the original atlas already installed, run

```sh
tools/heritage/build.sh
node --import tsx tools/architecture/verify.mjs
node --import tsx --test tests/heritage.test.ts
```

An optional name such as `nyker` rebuilds only that set. `tools/architecture/build.sh` includes the four sets in a full rebuild. Its `--check` option compares the isolated rebuild with the checked-in assets. In a sandbox without an audio server, `BORN_HEADLESS_EXIT=1` skips Blender’s final PulseAudio shutdown after the mesh and plan files have closed.

The Blender script `houses.py` draws each plan in local coordinates. `atelier.py` maps the existing Baltic texture islands and bakes short-range contact shadows with Blender’s mesh BVH. Both distance levels keep the same material and the street’s night occupancy shader. One GLB draw carries the permanent architecture of each set. Lamps, foliage, utility vehicles, boats and fish crates reuse existing instanced batches. The three active Hasle flues share one wind-animated draw. Long-range cameras skip this effect.

`src/world/heritagePlans.json` contains generated local collision and prop anchors. `src/world/heritage.ts` places them, feathers the new foundations and ramps into the same heightfield sampled by the car, and keeps the original through roads. The tests sample all nine lanes, check the test drive and race corridors, and send an actual starter car down each final navigation segment.

For postcard capture, run the development server and use

```sh
node tools/postcards.mjs vandtaarn hasle nyker aakirke
```

The postcard pictures are direct views of the rendered game.

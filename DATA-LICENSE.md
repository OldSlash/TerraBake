# Data licence

*This is a statement of how the project treats map data, not legal advice.*

## The code

The source code in this repository is under the MIT licence; see [LICENSE](LICENSE).

## Files baked from map data

Every city file the tool bakes from [Overture Maps](https://overturemaps.org/) data is a
database derived from that data. It is under the **Open Database License (ODbL) 1.0**,
https://opendatacommons.org/licenses/odbl/1-0/, whether or not it is ever published.

- Its credit line is not written by hand. The tool builds it from the source datasets
  named in the data's own `sources`, as found in the features the file keeps, worded as
  Overture's attribution page words each dataset (https://docs.overturemaps.org/attribution/).
  The line names the Overture release the data came from.
- The credit line and the licence identifier `ODbL-1.0` are written into the header of
  every city file.
- Next to every city file the tool writes `<area>.NOTICE.txt`: the ODbL notice with its
  link, each source dataset with its licence and feature count, the Overture release, the
  map box, and how the file was made (tool name and version, settings, where the source
  of the tool is). This is the description of how the data was altered that ODbL's
  share-alike asks for.
- Anyone who shows a baked file, for example in the viewer or in a screenshot, shows its
  credit line and that the data is under ODbL.

Some source datasets carry their own licence next to ODbL, for example CC BY 4.0. Their
credit is part of the line the tool builds.

## No map data in this repository

This repository holds no map data. Raw extracts and baked files are written to `data/`,
which git ignores. The project's test files are synthetic: made up in code or by hand,
they hold no ODbL data.

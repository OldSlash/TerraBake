# browser-bake Specification

## Purpose

Lets a web page fetch and bake an area on the visitor's own computer with the project's baker
built as a WebAssembly module, giving the same files as the native program.

## Requirements

### Requirement: Browser build of the baker

The repository SHALL build the baker as WebAssembly modules with one documented script: one of one
thread and one with threads. Each module SHALL run the commands `fetch`, `fetch-terrain`, `bake`, `bake-terrain` and `join` with the
arguments, settings files, folders, messages and exit codes of the native program. Any other
command SHALL stop with exit code 1 and a message saying that it is not in the browser build.

#### Scenario: Module built

- **WHEN** the build script is run after the script that fetches its tools
- **THEN** it writes both modules and their licence files into one folder and prints each module's
  size

#### Scenario: Whole way of an area

- **WHEN** the five commands are run one after another for an area on one set of files
- **THEN** each exits with code 0 and the last leaves the joined city file and terrain file

#### Scenario: Command left out

- **WHEN** the module is started with `serve`
- **THEN** it prints that `serve` is not in the browser build and exits with code 1

### Requirement: Same baked files as the native program

From the same raw files, area file and settings, the browser build SHALL write the tiles, side
files, `set.json`, notices and joined files that the native program writes, byte for byte.

#### Scenario: Test area with terrain

- **WHEN** a test area is baked, given terrain and joined by both programs from one fetch
- **THEN** every file but the reports has the same SHA-256

#### Scenario: Optional fields

- **WHEN** an area is baked by both programs with every field of `[extras]` on
- **THEN** the companion files have the same SHA-256

### Requirement: Bakes on several threads

The module with threads SHALL share the work of `bake` and `bake-terrain` among N threads, N being
the value of `--workers`, else that of the settings or the command, and at most 4. The number of
threads SHALL NOT change any byte of a map file. Only the thread the command was started on SHALL
use the files, the network and the progress of the page; the others SHALL only compute. The module
of one thread SHALL need no shared memory, so that a page without it bakes on one thread.

#### Scenario: Same files on one to four threads

- **WHEN** an area is baked and given terrain with `--workers` 1, 2, 3, 4 and 8
- **THEN** every file but the reports has the same SHA-256, and at most 4 threads are started

#### Scenario: Files on one thread

- **WHEN** a thread other than the command's own asks the page for a file, the network or progress
- **THEN** the test's page fails the run

#### Scenario: Too few threads

- **WHEN** the page starts fewer threads than the bake asks for
- **THEN** the command exits with code 1, says so, and the map files are as they were

### Requirement: Same fetched rows as the native program

The browser build's fetch SHALL write for each type the rows the native fetch writes, in the same
order, in row groups of at most 16 384 rows. Its raw files SHALL hold every column a bake reads
with the same values; they MAY leave out columns no bake reads. A nested column copied as JSON
text SHALL hold the same JSON value.

#### Scenario: Same release and region

- **WHEN** both programs fetch an area from one release
- **THEN** the raw files of each type hold the same ids in the same order, and the same values in
  every column a bake reads

#### Scenario: Type without a row

- **WHEN** a type has no feature in the area's region
- **THEN** the fetch writes a file of that type with no rows, and the bake that follows exits with
  code 0

#### Scenario: Type larger than the sort's memory

- **WHEN** the rows of a type take more memory than `sort_memory_mb` of `fetch.toml`
- **THEN** the fetch finishes and the file has the rows and the order of the native one

### Requirement: Network through the page

The browser build SHALL make every network request through functions the page provides, one request
at a time, and SHALL name no address but those of the release catalogue, the source and the
elevation providers of its settings. A request the page reports as failed SHALL be repeated by the
rules the native program follows.

#### Scenario: Connection lost once

- **WHEN** the page reports no answer for one range request and answers its repetition
- **THEN** the fetch finishes, and its manifest lists the repeated request

#### Scenario: Page offline

- **WHEN** the page reports no answer for every request
- **THEN** the command ends with exit code 1, naming what it could not fetch, and no release folder
  exists

### Requirement: Memory apart from the size of the raw files

The browser build SHALL read raw files through the file functions of its page in parts, so that the
memory of a bake follows the chunks it bakes and not the size of the raw files or the number of
chunks.

#### Scenario: Four times the area

- **WHEN** 100 km² and 400 km² of Bangkok are baked from the fetch of 100 x 100 km around it, and
  the module's memory is read at the end of each bake
- **THEN** the memory for 400 km² is at most 1.5 times that for 100 km²

### Requirement: Progress of a bake

The browser build SHALL tell the page, while it bakes, how many parts of the bake are done and how
many there are: the chunks of a city bake and the tiles of a terrain bake.

#### Scenario: City bake of four chunks

- **WHEN** an area of four chunks is baked
- **THEN** the page is told 1, 2, 3 and 4 of 4, in this order, before the command exits

### Requirement: What the page provides is documented

A tracked document SHALL list every function each module takes from its page, with its arguments and
its answers, how a page starts and stops a command, and what a site changes to bake on several
threads. A module SHALL take no other function.

#### Scenario: Function not in the document

- **WHEN** a module is built with a function of the page that the document does not list
- **THEN** a test fails and names the function

### Requirement: Native builds apart from the browser build

What serves only the browser build SHALL NOT be compiled into the native program, the plugin
library or the desktop client, and their dependencies and the files they write SHALL stay as they
are without it.

#### Scenario: Native files

- **WHEN** the five test areas are baked by the native program from before and after the browser
  build was added, in point mode and in grid mode
- **THEN** every file but the reports has the same SHA-256

#### Scenario: Native dependencies

- **WHEN** the run-time crates of the Windows build are listed before and after
- **THEN** both lists name the same crates at the same versions

### Requirement: An error on a helper reaches the page

An error that arises in the shared work of a bake SHALL end the command with exit code 1 and its message.
The document SHALL name the functions a helper needs for it.

#### Scenario: Coordinates out of range on a helper

- **WHEN** a feature whose coordinates are out of the range of the cut is baked with four workers
- **THEN** the command exits with code 1 and its message names the range

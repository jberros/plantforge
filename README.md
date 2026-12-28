# PlantForge

Model-driven engineering documents for Oil & Gas, Petrochemical and Chemical projects.

Draw a process flow diagram, enter the streams, and the app issues the rest: P&IDs, plot plan, 3D model with routed pipes, isometrics, fire protection design, datasheets, specifications, requisitions, lists, HAZOP worksheet and document register. It covers Concept, FEED, EPC and EPCm phases.

> **Preliminary engineering tool.** Results use simplified methods and assumed values. A qualified engineer must check every output before it is used for design, purchase or construction.

## Run it

Needs Node.js 22.12 or later.

```bash
npm install
npm run dev            # opens a local server
npm test               # engineering and model tests
npm run build          # production build in dist/
npm run build:single   # one self-contained HTML file in dist-single/
```

The app has no server. Projects are kept in the browser and can be saved as a JSON file.

## First steps

1. Open **Project** and pick a sample: wellstream separation, benzene / toluene splitter, or sodium acetate reaction.
2. On **PFD**, select an item to edit it. Use **Add equipment** and **Connect** to extend the unit.
3. Set flows and conditions on **Streams**, or import a CSV from your simulator.
4. On **P&ID**, tap a valve or instrument to edit it, drag it to move it, or add one from the list.
5. On **Relief**, review the cases for each valve, exclude one with a reason, or add a load from another study.
6. On **Fire**, review the design fires, set hazards and water spray, and move hydrants, monitors and detectors on the layout.
7. Look at **Checks** for mass balance, sizing, rating, pump suction, relief, fire, layout and clash problems.
8. Use **Project > Download all documents** to get the full package for the phase as one zip.

## What it issues

| Type | Formats |
| --- | --- |
| PFD, P&ID, plot plan, single-line diagram, pump and system curves | PDF, DXF, SVG |
| Fire protection layout, detection layout, P&IDs for fire water and foam | PDF, DXF, SVG |
| Isometrics | PDF, DXF, SVG, PCF |
| 3D model | GLB |
| Datasheets, specifications, requisitions, lists, calculations, registers | PDF, Word, Excel, CSV |

The [plan](docs/PLAN.md) has the full deliverables matrix, methods, architecture, roadmap and current limits.

## Fire protection

The app reads which equipment holds flammable material from the stream compositions and groups it into fire zones. From there it designs:

- water storage, electric and diesel fire pumps, jockey pump, looped ring main with sectional valves
- hydrants, water and foam monitors, hose reels, extinguishers
- water spray with deluge valves and nozzles, sprinklers and inert gas for buildings
- foam concentrate storage, proportioner, tank foam chambers, bund pourers, foam hoses
- flame and gas detectors, call points, sirens, cause and effect chart
- fireproofing of steel

Every number has a calculation sheet. A fire engineer and the local authority must approve the zones, rates and layout.

## Stream CSV

Download the current table from **Streams** for the layout. Required columns are `stream, phase, flow_kgh, temperature_C, pressure_barg`. Phase is `L`, `V` or `M`. Any extra column is read as a component in kg/h.

## Code map

```
src/core      model, sizing, P&ID rules, relief, pipe routing, pump hydraulics, fire protection, checks (no interface code)
src/drawings  PFD, P&ID, plot plan, isometric, single-line, pump curve, fire protection; SVG and DXF output
src/docs      lists, datasheets, specifications, requisitions, register
src/export    PDF, Word, Excel and package writers
src/three     3D model and GLB
src/ui        React interface
tests         calculation and model tests
```

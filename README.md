# PlantForge

Model-driven engineering documents for Oil & Gas, Petrochemical, Chemical and Aviation fuel projects.

Draw a process flow diagram, enter the streams, and the app issues the rest: P&IDs, plot plan, 3D model with routed pipes, isometrics, tank farm, airport hydrant and fire protection design, hazardous area drawings, roads and buildings, automation drawings, operating documents, datasheets, specifications, requisitions, lists, HAZOP worksheet and document register. It covers the Concept, Preliminary Design, Detailed Preliminary Design, FEED, EPC and EPCm phases, with a review and approval at the end of each.

> **Preliminary engineering tool.** Results use simplified methods and assumed values. A qualified engineer must check every output before it is used for design, purchase or construction.

## Try it on Windows or Linux

Nothing to install. The whole app is one file, `PlantForge.html`: double-click it and it opens in Edge or Chrome. It works offline. The first start has two projects ready: a crude and product tank farm, and an airport fuel depot with its hydrant system. Projects stay in that browser; use **Project > Save project file** to keep a copy.

To build the file yourself, run `npm install`, then `npm run build:single`, and open `dist-single/index.html`. Every push is tested on Windows with Edge and on Linux with Chrome: `node scripts/smoke.mjs msedge` runs the same check on your PC.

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

1. Open **Project** to switch between your projects, or start a new one from a sample: wellstream separation, benzene / toluene splitter, sodium acetate reaction, crude and product tank farm, or airport fuel depot. Each project is kept on its own.
2. On **PFD**, select an item to edit it. Use **Add equipment** and **Connect** to extend the unit.
3. Set flows and conditions on **Streams**, or import a CSV from your simulator.
4. On **P&ID**, tap a valve or instrument to edit it, drag it to move it, or add one from the list.
5. On **Relief**, review the cases for each valve, exclude one with a reason, or add a load from another study.
6. On **Tanks**, choose the roof of each tank, drag tanks on the layout, and set bunds and spacing.
7. On **Design inputs**, set the tank capacity, sales, aircraft and flights, and press **Update the facility**. The whole airport depot follows. This page shows for aviation fuel projects.
8. On **Airport**, set the stands, their aircraft and how many fuel at the same time. This page shows for aviation fuel projects.
9. On **Fire**, review the design fires, set hazards and water spray, and move hydrants, monitors and detectors on the layout.
10. On **Hazardous areas**, tap the plan to see the zone at a point, and enter your own distances.
11. On **Site**, move buildings and set people, roads and parking. On **Automation**, look at the control system, shutdown logic, loops and alarms.
12. On **Isometrics**, type a new length, move a valve, push a pipe aside or correct the material list.
13. Look at **Checks** for mass balance, sizing, rating, pump suction, control valves, relief, fire, tank spacing, aviation fuel, hazardous areas, layout and clash problems.
14. On **Reviews**, issue the documents, record the client's comments and the approval, and start the next phase.
15. Use **Project > Download all documents** to get the full package for the phase as one zip.

## What it issues

| Type | Formats |
| --- | --- |
| PFD, P&ID, plot plan, single-line diagram, pump and system curves | PDF, DXF, SVG |
| Fire protection layout, detection layout, P&IDs for fire water and foam | PDF, DXF, SVG |
| Tank farm layout, general arrangement of each tank | PDF, DXF, SVG |
| Apron hydrant layout, hydrant P&ID, pit and chamber details, recovery and sampling P&ID | PDF, DXF, SVG |
| Hazardous area plan and sections | PDF, DXF, SVG |
| Site layout, building plans, water and utility diagram | PDF, DXF, SVG |
| Control system architecture, shutdown logic, operator screen, control room, instrument and cable layout, loop diagrams | PDF, DXF, SVG |
| Operating manual, start-up and shutdown, emergency response, maintenance, staffing, log sheets | PDF, Word |
| Isometrics | PDF, DXF, SVG, PCF |
| 3D model | GLB |
| Datasheets, specifications, requisitions, lists, calculations, registers | PDF, Word, Excel, CSV |

The [plan](docs/PLAN.md) has the full deliverables matrix, methods, architecture, roadmap and current limits.

## Tank farms

Tanks have a fixed cone roof unless you choose an internal or external floating roof. The roof carries through to the vents, shell nozzles, foam, hazardous zones, drawings, datasheet and 3D model. The app sizes the shell courses, groups tanks into bunds, sizes each bund for 110 % of its largest tank, and checks distances between shells, to the property line and to buildings.

## Airport fuel systems

An aviation fuel project has everything above, plus:

- filters and filter / water separators sized by element, tanker loading and unloading islands, horizontal double-wall tanks for Avgas
- Jet A-1 tanks with sloped floor, floating suction, sampling and drain to a product recovery vessel
- a looped hydrant main with two feeds, sized so that the pits keep their pressure with any one section shut, with pits, valve chambers, drains, vents and emergency stops placed on the apron
- a first estimate of pressure surge, the static relaxation time after each filter, settling time and days of stock
- dispensers, refuelling trucks, test rig and laboratory, emergency shutdown, stand equipment and the airport fire category

A stand with no pit is fuelled by truck and left off the ring; turboprop stands start that way. The peak is set by aircraft size. The sample takes half of each size together, which also sets the number of refuelling trucks.

Stand widths, pit positions and flows start from the largest aircraft of each ICAO code letter. Agree them with the airport. A transient study must confirm the surge estimate, and the operator's quality manual takes precedence over the plan the app writes.

The two starting projects are also in [`projects`](projects), to open with **Project > Open project file**.

## Design inputs

A short page of inputs builds a complete airport fuel facility: Jet A-1 capacity or days in stock, number of tanks, sales entered or worked out from flights, pipeline and tanker bays, Avgas, stands by aircraft size, flights, fuel for one flight, share of stands in use and fuelling together, climate and fire water duration. The panel beside it shows the main sizes while you type. **Update the facility** rebuilds the equipment, pipes, hydrant system, fire protection, site, 3D model and documents. Items you moved or changed by hand keep your values, and the page lists what was added, removed and kept.

## Site and buildings

The app places a ring road for fire trucks, tanker lanes through the bays, an airside road, parking, fence, gates, assembly points, lighting, safety showers and cameras. It sizes the control building, laboratory, workshop, fire station, offices and staff building from the number of people, and works out drinking water, sewage, instrument air, building power and the standby generator. Set a unit inside a larger plant to leave these out.

## Automation and operation

Signals from the P&IDs, fire system, hydrant system and site are shared between the control, safety and fire and gas systems. The app draws the system, shutdown logic, an operator screen, the control room, the instrument layout with junction boxes and cable routes, and a loop diagram for each loop. It writes the control philosophy, alarm and trip settings, cable list, operating manual, start-up, shutdown and isolation steps with the valve numbers of the project, emergency response plan, staffing and training, maintenance plan and log sheets. These are first drafts: the operator, the makers and the safety adviser must complete, test and approve them.

## Moving equipment in 3D

Tap an item in the 3D model, then drag it or one of its arrows. **Zoom to item** helps on a large site. It lands on half metres or in line with a neighbour, and a label shows the coordinates and warns about overlaps, access, bunds, the pipe rack and the apron. When you let go, the pipes are routed again and every drawing, list and calculation follows. **What changed** lists the documents that are now different, and any new warning. Undo puts it back; Escape stops a drag.

## Fine tuning isometrics and material

On an isometric, type a new length and the rest of the pipe follows, or move part of a pipe sideways. Give a valve an exact place, change a quantity, add an item, or write a note. Changes go into the 3D model, clash check, take-off, requisition and piping file, and are marked on the drawing. If equipment moves later, the hand route is pulled along to the new nozzle.

## Company rules

Spacing, bund, fire water, foam and hazardous area values start from public standards. On **Design basis** you can type your own and save them as a separate rules file to load into other projects. Keep that file, and any project file or document made with it, out of public places. Git ignores `*.rules.json` in this repository.

## Reviews and phases

Each phase has its own document list, which you can change. Issuing documents for a review records the design at that moment, so the app can list every size, position and quantity that changed since. The final review records who approved the phase. Starting the next phase moves the issued documents to their next revision.

## Fire protection

The app reads which equipment holds flammable material from the stream compositions and groups it into fire zones. From there it designs:

- water storage, electric and diesel fire pumps, jockey pump, looped ring main with sectional valves
- hydrants, water and foam monitors, hose reels, extinguishers
- water spray with deluge valves and nozzles, sprinklers and inert gas for buildings
- foam concentrate storage, proportioner, foam chambers or rim seal outlets on tanks, bund pourers, foam hoses
- flame and gas detectors, call points, sirens, cause and effect chart
- fireproofing of steel

Every number has a calculation sheet. A fire engineer and the local authority must approve the zones, rates and layout.

## Hazardous areas

Zones 0, 1 and 2 are set by the source-of-release method: pump and compressor seals, vessels, tank vents and shells, bunds, valves and flanges. The app picks the gas group and temperature class from the stream components, draws the plan and up to three sections, and lists the protection each motor, valve and instrument needs. The distances are typical values and every one can be changed.

## Control valves

Pressure at each valve comes from the vessels, the pump curve and the routed pipe. The app sizes at low, normal and high flow, picks body and trim, and warns about choked, flashing or cavitating flow and about systems with too little pressure left. Enter the pressure needed at an outgoing battery limit on the PFD; without it the drop is assumed.

## Stream CSV

Download the current table from **Streams** for the layout. Required columns are `stream, phase, flow_kgh, temperature_C, pressure_barg`. Phase is `L`, `V` or `M`. Any extra column is read as a component in kg/h.

## Code map

```
src/core      model, sizing, P&ID rules, relief, pipe routing, pump hydraulics, control valves, tank farm, aviation fuel, airport generator, fire protection, hazardous areas, site, control system, isometric edits, reviews, company rules, checks (no interface code)
src/drawings  PFD, P&ID, plot plan, isometric, single-line, pump curve, tanks, apron hydrants, fire protection, hazardous areas, site, control system; SVG and DXF output
src/docs      lists, datasheets, specifications, requisitions, operating documents, register
src/export    PDF, Word, Excel and package writers
src/three     3D model and GLB
src/ui        React interface
projects      the tank farm and the airport depot as project files
tests         calculation and model tests
```

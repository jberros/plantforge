# PlantForge: plan

## 1. Goal

One application that produces the engineering documents needed to deliver Engineering, FEED, EPC and EPCm services for Oil & Gas, Petrochemical and Chemical plants and for airport fuel systems.

The central idea is **model once, issue everything**. The user defines equipment, connections and streams. Drawings, lists, datasheets, specifications and requisitions are views of that one model, so a changed flow rate reaches the line size, the isometric, the bill of material and the requisition together.

## 2. Users and what they need

| User | Needs from the app |
| --- | --- |
| Process engineer | PFD, heat and mass balance, P&ID, sizing, datasheets, relief and control basis |
| Piping and layout designer | Plot plan, 3D model, isometrics, take-off, clash report |
| Mechanical engineer | Vessel, exchanger, tank and machine datasheets, specifications, requisitions |
| Instrument and electrical engineer | Index, I/O, cause and effect, load list, single-line diagram, cable schedule |
| Fire and safety engineer | Fire zones, water and foam demand, layout, pumps, detection, cause and effect |
| Aviation fuel engineer | Hydrant layout and sizing, filtration, settling and stock, recovery, vehicles, emergency shutdown |
| Civil engineer | Foundation loads, rack and support geometry |
| Procurement | Requisitions, bid evaluation forms, delivery planning |
| Project and document control | Register, numbering, revisions, status, progress by discipline |

## 3. Deliverables and coverage

*Generated* is issued from the model. *Draft* is a structured first draft that a discipline engineer completes. *Tracked* is prepared in another tool and only registered here.

| Discipline | Generated | Draft | Tracked |
| --- | --- | --- | --- |
| Process | Basis of design, process description, PFD, heat and mass balance, P&ID, equipment list, sizing calculations, pump and system curves, relief valve sizing and flare loads, utility summary, hydrant system design and P&ID, recovery and sampling P&ID, fuel quality plan | | Simulation report, flare study |
| Mechanical | Datasheet per item, tank general arrangements, tank farm design, aviation equipment list, hydrant and vehicle datasheets | Specifications: vessels, filters and tanker islands, tanks, exchangers, rotating, coating and insulation | |
| Piping | Plot plan, 3D model, line list, material classes, valve list, take-off, isometrics with PCF, apron hydrant layout, pit and chamber details | Fabrication and testing specification, hydrant system specification | Hydrant surge study, cathodic protection design, stress analysis, general arrangements, support drawings |
| Instrument | Index, I/O list, control, shutdown and relief valve datasheets, control system architecture, shutdown logic, operator screen, control room, instrument layout, loop diagrams, alarm settings, junction boxes and cables | Control philosophy, cause and effect, specification | Hook-ups |
| Electrical | Load list, single-line diagram, hazardous area plan, sections and source schedule | Cable schedule, specification | |
| Civil | Site layout, building plans, water and utility diagram, facilities design basis, tank farm layout, foundation loading schedule | Specifications | Geotechnical report, foundation and steel drawings |
| HSE | | HAZOP worksheet | SIL and environmental studies |
| Fire protection | Design basis, layout, P&IDs for water storage and pumps, ring main and foam, detection layout, calculations, equipment list and take-off, datasheets, airport rescue and fire cover | Cause and effect, fireproofing schedule, specification | Fire and explosion risk assessment, detector mapping |
| Procurement | | Requisitions, bid evaluations | Expediting and inspection plan |
| Project | Document register with progress, design review record, design rules in use | | Schedule, cost estimate, execution plan |
| Operations | | Operating manual, start-up and shutdown, staffing and training, emergency response plan, maintenance plan, log sheets | Quality manual, permits |
| Construction | | | Commissioning procedures, work packages |

The register filters this matrix by phase: Concept, Preliminary Design, Detailed Preliminary Design, FEED, EPC and EPCm. Each project can add or leave out document types in a phase. The full matrix is `DOC_TYPES` in `src/docs/register.ts`.

## 4. How it works

```mermaid
flowchart LR
  A[Project model<br>equipment, lines, streams] --> R[Resolve<br>sizing and design conditions]
  A --> L[P&ID rules<br>valves, loops, trips]
  L --> R
  R --> S[Relief cases<br>loads, areas, governing case]
  S --> D & T
  R --> P[3D routing<br>placement, clashes]
  R --> F[Fire protection<br>zones, demand, ring main]
  F --> D & T
  P --> V[Control valves<br>pressure, body, trim]
  P --> Z2[Hazardous areas<br>sources, zones]
  V & Z2 --> D & T
  P --> H[Pump hydraulics<br>NPSH, system curve]
  H --> D & T
  R --> D[Drawings] & T[Lists and documents]
  P --> D & T
  D --> X[SVG, PDF, DXF]
  T --> Y[PDF, Word, Excel, CSV]
  P --> Z[GLB, PCF]
```

| Layer | Folder | Responsibility |
| --- | --- | --- |
| Model | `src/core/types.ts`, `edit.ts` | Data types and pure edit operations |
| Engineering | `src/core/calc.ts`, `data.ts`, `resolve.ts` | Methods, code tables, sizing with a calculation sheet for each result |
| Rules | `src/core/rules.ts`, `pidedit.ts` | Proposed valves, instruments, control loops, trips; edits made on the P&ID |
| Relief | `src/core/relief.ts` | Overpressure cases, loads, areas, governing case, flare loads, tank vents |
| Piping | `src/core/router.ts`, `piping.ts` | Orthogonal A* routing, component placement, clash check, take-off, PCF |
| Hydraulics | `src/core/hydraulics.ts` | Pump suction and discharge losses on the routed pipe, NPSH, system curve |
| Control valves | `src/core/valve.ts`, `cv.ts` | Pressures around each valve, IEC sizing, body and trim, check with the routed pipe |
| Tank farm | `src/core/tankfarm.ts`, `farmedit.ts` | Roof types, bunds, spacing, shell courses, nozzle schedule |
| Company rules | `src/core/ruleset.ts` | Every rule with its public default, limits and source; private rules file |
| Isometric edits | `src/core/isoedit.ts` | Lengths, offsets, valve places, quantities and added items by hand |
| Reviews | `src/core/review.ts` | Phases, comments, issue records, changes since the last issue, approval |
| Hazardous areas | `src/core/hac.ts` | Sources of release, zone volumes, gas group, temperature class, equipment protection level |
| Fire protection | `src/core/fire.ts`, `fireedit.ts` | Hazards, zones, demand, ring main network, pumps, foam, sprinklers, detection, layout and its edits |
| Drawings | `src/drawings/` | One primitive format, rendered to SVG, PDF and DXF |
| Documents | `src/docs/` | One block format, rendered on screen and to PDF, Word, Excel |
| 3D | `src/three/` | Scene for the viewer and for GLB |
| Interface | `src/ui/` | React app, desktop and phone |

Design choices:

- **Runs in the browser with no server.** Project data stays on the user's device. A server comes in with multi-user work (stage 3).
- **Core has no interface code**, so the same engine can later run in a server, a command line or a CAD plug-in.
- **Every number is traceable.** Each sized item carries its inputs, method, reference and warnings.
- **Rules propose, people decide.** A manual edit to valves switches the rules off for the project.

## 5. Methods in this version

| Topic | Method |
| --- | --- |
| Line size | Darcy-Weisbach, Swamee-Jain friction, velocity, pressure-drop and rho.v2 limits by service, API RP 14E for two-phase |
| Pipe wall and class | ASME B31.3 eq. (3a), ASME B16.5 ratings |
| Vessels | ASME VIII-1 UG-27 and UG-32, Souders-Brown, retention time |
| Columns | Souders-Brown flooding, tray count is an input |
| Exchangers and air coolers | LMTD with assumed U |
| Pumps and compressors | Hydraulic and isentropic power, API 610 driver margin |
| Tanks | API 650 one-foot method for every shell course; internal floating roofs to Annex H, external to Annex C |
| Bunds | 110 % of the largest tank, less the other tanks, below a freeboard of 0.15 m; wall 1.5 m where there is room |
| Tank spacing | NFPA 30: 1/6 of the sum of diameters up to 45 m; above that 1/4 for floating and 1/3 for fixed roofs; property line and buildings by roof type and liquid |
| Relief loads | API 521: external fire, blocked vapour and liquid outlets, control valve failure, gas blowby, loss of cooling, reflux or power, excess heat, tube rupture (10/13 rule), thermal expansion, blocked compressor discharge |
| Relief areas | API 520 Part I: critical and subcritical vapour, liquid with viscosity correction, two-phase by the omega method (frozen flow); API 526 orifices |
| Tank vents | API 2000: normal breathing and emergency fire venting |
| Control valves | IEC 60534-2-1 liquid and gas equations with choked-flow limits (FL 0.9, xT 0.72), at low, 100 % and 110 % flow; equal-percentage trim, 50:1; pressures from vessels, pump curve and routed pipe. Two-phase inlets add the gas and liquid coefficients |
| Hazardous areas | Source-of-release method with typical distances. Release size by pressure (100 / 500 psi) and flow (100 / 500 US gpm). Zones are true volumes, joined on the drawings and cut for the sections |
| Pump suction and system curve | Darcy-Weisbach on the routed length plus equivalent lengths of fittings, 110 % flow, lowest working level |
| Fire zones | Flammable equipment closer than 15 m is one zone, up to 30 m a side; each tank with its bund is a zone; one fire at a time |
| Water spray | NFPA 15 and API RP 2030 rates: 10.2 L/min.m2 on vessels and exchangers, 20.4 on pumps and compressors, 4.1 on tank shells |
| Foam | NFPA 11: 4.1 L/min.m2 on tank surface and bund, chambers and hoses by tank diameter, 55 or 30 min; 12.2 L/min.m2 for 20 min on rim seals of steel floating roofs; large bunds in compartments of 2,000 m2; 100 % reserve |
| Sprinklers | NFPA 13 density / area; inert gas flooding for electrical rooms |
| Ring main | Hazen-Williams, looped network solved by the gradient method, normal and with each section shut in turn |
| Hydrant main | Darcy-Weisbach on a looped network with two feeds. Sized for the worst group of stands with all valves open, with each feed shut and with each section shut |
| Hydrant surge | Joukowsky, reduced by the wave period over the closing time. First estimate only |
| Aviation filters | Flow per metre of element, to be replaced by the qualified element of EI 1581 or EI 1590 |
| Fuel quality | Settling by depth, or a fixed time with floating suction; 30 s in the pipe after a filter; stock from working volume and sales |
| Airport fire category | ICAO Annex 14 table, from the largest aircraft on the stands |
| Fire pumps and tanks | NFPA 20 standard ratings, one electric and one diesel set per duty; NFPA 22 storage and 8 h refill |

## 6. Stages

| Stage | Scope | Done when |
| --- | --- | --- |
| **1. Working core (released, 0.1)** | Everything marked generated or draft in section 3, three sample projects, export package | Tests pass, sample projects have no open checks, exported files open in independent readers |
| **2. Engineering depth (in progress, 0.8)** | Done: relief cases, P&ID editing on the sheet, reducers and branch fittings, standby pump piping, pump NPSH and system curves, fire protection, control valve sizing from the system, hazardous area classification, tank farm design, company rules in a private file, phases with reviews and approval, hand edits on isometrics and material, several projects side by side, airport fuel depots with apron hydrants, dragging equipment in 3D with a list of the documents that follow, design inputs that build an airport fuel facility, roads, buildings and site utilities, automation drawings with loop diagrams, operating and emergency documents. Next: design inputs for tank farms, the client's own document list for each phase, comparison with an existing tank farm, pipe supports and spools, vessel nozzle reinforcement, wind and seismic, foundation drawings | A discipline lead signs off each method against a benchmark job |
| **3. Team and control** | Server and database, accounts and roles, check and approve workflow, transmittals, comments, model history and revision clouds, multi-unit projects | Two disciplines work on one project with an audit trail |
| **4. Connections** | DEXPI / ISO 15926 P&ID exchange, IFC and STEP export, HYSYS / Aspen Plus / DWSIM import, CAESAR II neutral file, Primavera and MS Project, supplier catalogues | Round trip with one tool in each group |
| **5. Commercial and construction** | Cost estimate, WBS and schedule, bid tabulation, expediting, work packages, weld and test-pack tracking, commissioning systems | One pilot EPCm package run end to end |

Suggested order for the rest of stage 2: a check against a known tank farm, pipe supports and spool drawings, vessel nozzles with wind and seismic.

## 7. Quality and risk

| Risk | Control |
| --- | --- |
| Output taken as a finished design | Every sheet and document states that it is preliminary. Assumed values are labelled. Drafts are marked in the app |
| Wrong formula or table value | Tests against hand calculations and published API 520 and API 2000 examples. A second engineer must verify code tables before project use |
| Codes change | Tables sit in one file. Documents cite the edition in force at contract |
| Copyright in standards | The app calls up standards by number and does not copy their text |
| Large models slow the browser | Results are cached and recalculated only when geometry changes. Routing moves to a worker in stage 2 |
| Loss of data in browser storage | Project file save and open, moved to a server in stage 3 |

## 8. Limits of version 0.8

- No thermodynamic simulation. Streams are typed in or imported from CSV; the app checks the mass balance.
- One unit per project and one P&ID sheet per equipment item.
- Reducers sit at pump nozzles and control valves. Other nozzles take the line size. Control-valve bypasses, steam traps and pipe supports are not modelled.
- Pump curves have an assumed shape until the vendor curve is known. NPSH required is an input, 3 m if left blank.
- Control valve noise is not calculated. Exchangers count as 0.5 bar and filters as 1 bar until they are rated. Where the pressure past the battery limit is not entered, the valve drop is assumed.
- Hazardous areas cover outdoor plant with natural ventilation. Release rates, dilution and dispersion are not calculated; drains, sample points and pits must be added by hand.
- Fire protection assumes one major fire, straight-line monitor throw and no obstructions. Spray, sprinkler and foam piping beyond the control valve uses fixed pressure allowances and is not clash-checked. Radiant heat, dispersion, explosion loads and drainage of fire water are not calculated.
- Fluorine-free foams can need higher rates than the NFPA 11 minimum. The product listing decides.
- Relief loads use normal flows, a design-pressure limit for battery-limit sources unless one is entered, and simplified properties. Two-phase areas leave out flashing. Runaway reaction needs test data entered by the user. Inlet pressure loss, outlet velocity and reaction force are not checked.
- In 3D, equipment is dragged on the ground plane; elevation and rotation are typed. Pipes, tees and battery limits follow the routing or are edited in their panels.
- P&ID layout is automatic: items move along and between lines, but bubbles and lines are not placed freely.
- Layout checks cover overlap, access and tank spacing, not other fire and explosion distances.
- Tank nozzles other than line connections are quantities by usual practice. Wind girders, anchorage, roof plates and floating roof buoyancy are not calculated, and tanks above 61 m diameter need the variable-design-point method. Bund volume leaves out rain, fire water and earth slopes.
- Isometrics move along the plant axes. Sloped or rolled pipe, 45 degree elbows and spool breaks are not modelled, and hand edits do not survive if a line is deleted and drawn again.
- The apron is one straight row of stands on level ground, with one hydrant ring and two feeds from one point. Levels, long sections, buried fittings and crossings with other services are not modelled. Clash checks stop at the depot fence. The surge value is an estimate, not a transient calculation.
- Hydrant pits, valve chambers and sample points are not in the hazardous area drawings.
- The design inputs build airport fuel facilities on flat ground with one apron. Other units start from a sample or an empty PFD.
- Roads, buildings and fence follow a standard arrangement and avoid equipment; levels, soil, road structure and building structure are not designed. Staff numbers, room areas, water and power use common planning values.
- Alarm settings, shutdown logic and cable lengths come from the model. Safety levels, voting, network design and cable types need the hazard studies and the system supplier.
- Operating, emergency and maintenance documents are first drafts with project tags. They do not replace the maker's manuals, the operator's quality system or local law.
- Reviews are kept in the project file. The app does not prove who recorded an approval; the signed minutes do.
- Code tables are typed in from common references and need verification against the licensed standards.

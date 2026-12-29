import type { AirportInputs } from './airport';
/** The plant model. Everything the app issues is derived from a `Project`. */

export type EqType =
  | 'bl_in' | 'bl_out' | 'tee' | 'vessel_v' | 'vessel_h' | 'column' | 'tank' | 'pump'
  | 'compressor' | 'hx' | 'aircooler' | 'heater' | 'reactor' | 'filter' | 'tank_h' | 'load' | 'unload';

export type Phase = 'L' | 'V' | 'M';
export type ProjectPhase = 'Concept' | 'Preliminary Design' | 'Detailed Preliminary Design' | 'FEED' | 'EPC' | 'EPCm';
export type Industry = 'Oil & Gas' | 'Petrochemicals' | 'Chemicals' | 'Aviation fuel';
export type Vec3 = [number, number, number];

/** Numeric parameters the user has fixed. Anything absent is sized by the app. */
export type Params = Record<string, number>;

export interface Equipment {
  id: string;
  tag: string;
  type: EqType;
  service: string;
  /** Position on the PFD, mm on an A1 sheet (centre of the symbol). */
  x: number; y: number;
  /** Plant coordinates in metres: East, North; base elevation above grade. */
  e: number; n: number; el: number;
  rot: 0 | 90 | 180 | 270;
  params: Params;
  material: string;
  /** Overrides; undefined = derived from operating conditions. barg and degC. */
  designP?: number; designT?: number;
  spared?: boolean;
  /** Placed on the plot by the app and free to move; cleared once the user sets a position */ autoPos?: boolean;
  insulated?: boolean;
}

export interface Stream {
  phase: Phase;
  /** kg/h */ flow: number;
  /** degC */ t: number;
  /** barg */ p: number;
  /** kg/m3; vapour density is calculated from MW and Z when omitted */ rho?: number;
  /** cP */ mu: number;
  mw?: number; z?: number;
  /** Vapour pressure, bar(a); estimated when absent */ pv?: number;
  /** Component name -> kg/h */
  comp: Record<string, number>;
}

export type ItemKind = 'gate' | 'globe' | 'ball' | 'butterfly' | 'check' | 'strainer' | 'cv' | 'sdv' | 'fe' | 'blind';

export interface LineItem {
  id: string; kind: ItemKind; tag: string;
  /** Which end of the line it sits near (decides the P&ID sheet that shows it). */
  side: 'from' | 'to';
  loop?: string; fail?: 'FC' | 'FO' | 'FL';
  /** Control valve body, NPS, and rated Cv when fixed by the user */ body?: number; rated?: number;
  auto?: boolean;
}

export interface Line {
  id: string;
  /** Stream number, also the line sequence number */ no: number;
  from: { eq: string; port: string };
  to: { eq: string; port: string };
  fluid: string;
  stream: Stream;
  items: LineItem[];
  /** NPS inches; undefined = sized */ nps?: number;
  cls?: string;
  insulation: 'N' | 'H' | 'C' | 'P';
  desc?: string;
}

export type InstLoc = 'field' | 'dcs' | 'sis' | 'local';

export interface Instrument {
  id: string;
  /** Functional letters, e.g. LT, PSV, TIC */ fn: string;
  loop: string;
  loc: InstLoc;
  /** What it measures or protects */ on: { kind: 'eq' | 'line'; id: string };
  service: string;
  /** Final element tag it drives */ acts?: string;
  /** Where a line instrument is tapped: before an in-line item, or at the end of that part of the line */ at?: { before?: string; side: 'from' | 'to' };
  auto?: boolean;
}

export interface DocControl { rev: string; status: DocStatus; date: string; by: string; note?: string }
export type DocStatus = 'Not started' | 'In progress' | 'IDC' | 'IFR' | 'IFA' | 'IFD' | 'IFC' | 'As-built';

/** A relief case worked out elsewhere, such as a simulation or a runaway-reaction test */
export interface ManualRelief { id: string; name: string; phase: 'V' | 'L'; flow: number; t: number; /** kg/kmol */ mw?: number; /** kg/m3 */ rho?: number }
/** User input for one relief device. `skip` maps a case to the reason it does not apply. */
export interface ReliefInput { manual?: ManualRelief[]; skip?: Record<string, string> }

export type Hazard = 'flammable' | 'combustible' | 'none';
/** Fire and gas items that can be moved on the layout */
export type FireKind = 'hydrant' | 'monitor' | 'foam_monitor' | 'hose_reel' | 'powder' | 'wheeled' | 'co2' | 'flame' | 'gas' | 'mcp' | 'siren';
export interface FireItem { id: string; kind: FireKind; e: number; n: number }
export type BuildingUse = 'electrical' | 'office' | 'workshop' | 'warehouse' | 'chemstore' | 'control' | 'amenity' | 'lab' | 'firestation';
export interface FireBuilding { id: string; name: string; use: BuildingUse; e: number; n: number; L: number; W: number; H: number }
/** Choices for the fire protection design. Everything left out is worked out by the app. */
export interface FireConfig {
  /** Firewater duration, h */ hours?: number;
  foamPct?: 1 | 3 | 6;
  main?: 'buried' | 'above';
  storage?: '2x50' | '2x100';
  /** Monitor throw used for coverage, m */ reach?: number;
  hazard?: Record<string, Hazard>;
  spray?: Record<string, boolean>;
  /** Hand-edited layout; the app stops placing items once this is set */ items?: FireItem[];
  /** Moved deluge valves (DV:zone), foam station (FS) and pump station (ST) */ place?: Record<string, [number, number]>;
  buildings?: FireBuilding[];
}

/** Tank farm choices. Tanks not listed in a bund get their own. */
export interface BundConfig { id: string; name: string; tanks: string[]; /** wall height, m */ wall?: number; /** west, south, east, north inside the wall, m */ rect?: [number, number, number, number] }
export interface FarmConfig { bunds?: BundConfig[]; /** west, south, east, north, m */ property?: [number, number, number, number] }
/** Changed design rules, kept apart from the app and the project so they can stay private */
export interface RuleSet { name: string; values: Record<string, number> }

/** Hand changes to one isometric. The key is the line id, with ~B for the branch to the standby pump. */
export interface BomEdit { /** item|description|size */ k: string; qty: number; why?: string }
export interface BomExtra { id: string; item: string; desc: string; size: string; qty: number; unit: string; /** kg each */ mass?: number; why?: string }
export interface IsoEdit { /** corner points with both ends, m */ pts?: Vec3[]; /** centre of an item, m along the pipe, by side:kind:number or tee */ at?: Record<string, number>; bom?: BomEdit[]; extra?: BomExtra[]; notes?: string }

/** Design reviews with the client, and the approval at the end of a phase */
export type CommentStatus = 'Open' | 'Answered' | 'Closed';
export interface ReviewComment { id: string; no: number; /** document key, or empty for a general point */ doc: string; text: string; by: string; owner?: string; due?: string; reply?: string; status: CommentStatus }
export type Decision = 'Approved' | 'Approved with comments' | 'Not approved';
/** What the design looked like when it was issued for a review */
export interface Snapshot { on: string; equipment: Record<string, string>; lines: Record<string, string>; material: Record<string, number>; docs: Record<string, string> }
export interface Review { id: string; phase: ProjectPhase; kind: 'progress' | 'final'; date: string; title: string; people: string; comments: ReviewComment[]; snap?: Snapshot; decision?: Decision; decidedBy?: string; decidedOn?: string }

/** Zone distances in metres. Lists run low, moderate, high. */
export interface HacRadii { vessel: number; pump: [number, number, number]; grade: [number, number, number]; light: [number, number, number]; lightUp: [number, number, number]; vent1: number; vent2: number; shell: number; joint: number; jointLight: number }
export interface HacConfig { radii?: Partial<HacRadii>; /** Release size per pump or compressor, 0 low to 2 high */ mag?: Record<string, 0 | 1 | 2> }

/** Aircraft size by ICAO code letter; T is a turboprop, the small end of code C */
export type StandCode = 'T' | 'C' | 'D' | 'E' | 'F';
export interface Stand { id: string; name: string; code: StandCode; /** hydrant pits; 0 when a truck fuels the stand */ pits?: number; /** fuelling flow of the whole stand, L/min */ flow?: number }
/** Apron hydrant system. Stands run from west to east with the aircraft nose to the north. */
export interface HydrantConfig {
  /** Outgoing battery limit that feeds it */ source: string;
  /** West end and south edge of the apron, m */ e: number; n: number;
  stands: Stand[];
  /** Hydrant stands fuelled at the same time, the largest ones */ together?: number;
  /** The same by aircraft size; takes the place of `together` */ peak?: Partial<Record<StandCode, number>>;
  /** Main size, NPS */ nps?: number;
}
export interface AviaConfig { /** Average sales, m3 a day; when left out they follow from the flights */ daily?: { jet?: number; avgas?: number }; /** Flights fuelled at one stand in a day, by aircraft size */ flights?: Partial<Record<StandCode, number>>; /** Stands in use on a busy day, percent */ busy?: number; hydrant?: HydrantConfig; /** Vehicles owned */ fleet?: { dispensers?: number; refuellers?: number; avgas?: number } }

/** Site roads, buildings and people. Everything left out is worked out by the app. */
export interface SiteConfig { /** False when the unit is inside a larger plant that has its own roads and buildings */ own?: boolean; /** Fire station on the site */ station?: boolean; people?: { shift?: number; day?: number; visitors?: number }; /** Road width, m */ road?: number; /** Car parking spaces */ cars?: number }

export interface Rack { e0: number; e1: number; n: number; width: number; el: number }

export interface Basis {
  site: string; ambientMin: number; ambientMax: number; ambientDesign: number;
  windSpeed: number; seismic: string; soilBearing: number; corrosionAllowance: number; designLife: number;
  codes: { vessels: string; piping: string; tanks: string; pumps: string; exchangers: string; electrical: string; relief: string };
  voltageMV: number; voltageLV: number; frequency: number;
  northDeg: number;
  /** Lowest flow the control valves must handle, percent of normal */ turndown?: number;
  /** Built-up plus superimposed back pressure at relief valve outlets, barg */ flareBackP?: number;
}

export interface Project {
  schema: 1;
  id: string; name: string; number: string; client: string; contractor: string; location: string;
  industry: Industry; phase: ProjectPhase; unit: string; area: number;
  description: string;
  basis: Basis; rack: Rack;
  equipment: Equipment[]; lines: Line[]; instruments: Instrument[];
  docs: Record<string, DocControl>;
  relief?: Record<string, ReliefInput>;
  fire?: FireConfig;
  hac?: HacConfig;
  farm?: FarmConfig;
  rules?: RuleSet;
  avia?: AviaConfig;
  /** Design inputs that the facility was generated from */ inputs?: AirportInputs;
  site?: SiteConfig;
  iso?: Record<string, IsoEdit>;
  reviews?: Review[];
  /** Documents added to or left out of a phase */ scope?: Partial<Record<ProjectPhase, { add: string[]; drop: string[] }>>;
  /** True once valves or instruments have been edited by hand; rules then stop rewriting them */ rulesLocked?: boolean;
  updated: string;
}

/** Atmospheric storage, standing or lying */
export const isTank = (t: EqType) => t === 'tank' || t === 'tank_h';
/** Road tanker bays */
export const isIsland = (t: EqType) => t === 'load' || t === 'unload';
/** Lowest liquid level in a road tanker above the paving, m */
export const TANKER = 1.2;
export const isNode = (t: EqType) => t === 'bl_in' || t === 'bl_out' || t === 'tee';

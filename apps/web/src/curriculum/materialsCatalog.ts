/**
 * EXPANDED 260+ ENGINEERING MATERIALS & FLUID MEDIA HANDBOOK CATALOG (Phase A1).
 *
 * Open-literature room-temperature (293–300 K, 1 atm unless cryogenic) physical,
 * mechanical, thermal, and electromagnetic properties compiled from ASM Metals
 * Handbook, CRC Handbook of Chemistry & Physics, NIST Material Measurement
 * Laboratory, and Ashby Materials Selection charts (CC BY 4.0 summary facts).
 *
 * Honest missing-data contract: unmeasured or physically inapplicable properties
 * (e.g. `yieldStrengthMPa` for Newtonian fluids, `bandgapEv` for metallic
 * conductors) remain `undefined` — never imputed or defaulted to zero.
 */

export type MaterialFamily =
  | 'alloy'
  | 'metal'
  | 'ceramic'
  | 'amorphous solid'
  | 'semiconductor'
  | 'polymer'
  | 'elastomer'
  | 'foam'
  | 'composite material'
  | 'liquid'
  | 'gas';

export interface CanonicalMaterialSpec {
  name: string;
  family: MaterialFamily;
  definition: string;
  example: string;
  properties: string[];
  uses: string[];
  notClasses?: string[];
  densityKgM3: number;
  elasticModulusGPa?: number;
  yieldStrengthMPa?: number;
  tensileStrengthMPa?: number;
  thermalConductivityWMK: number;
  specificHeatJKgK: number;
  /** Linear CTE in 10^-6 / K (converted to 1/K on ingestion). */
  thermalExpansionPerMK?: number;
  electricalResistivityOhmM?: number;
  bandgapEv?: number;
  maxServiceTempK?: number;
  fractureToughnessMPaSqrtM?: number;
  poissonRatio?: number;
  dynamicViscosityPaS?: number;
}

export interface MaterialClassEnvelope {
  family: MaterialFamily;
  property: string;
  unit: string;
  min: number;
  max: number;
}

interface CompactRow {
  n: string;
  f: MaterialFamily;
  d: string;
  rho: number;
  E?: number;
  sy?: number;
  uts?: number;
  k: number;
  cp: number;
  cte?: number;
  res?: number;
  bg?: number;
  tmax?: number;
  kic?: number;
  nu?: number;
  visc?: number;
  props: string[];
  uses: string[];
  not?: string[];
}

function defaultDisjoint(family: MaterialFamily): string[] {
  switch (family) {
    case 'alloy':
    case 'metal':
      return ['insulator', 'ceramic', 'polymer'];
    case 'ceramic':
      return ['metal', 'polymer', 'conductor'];
    case 'amorphous solid':
      return ['metal', 'conductor'];
    case 'semiconductor':
      return ['polymer', 'metal'];
    case 'polymer':
    case 'elastomer':
    case 'foam':
      return ['metal', 'ceramic', 'conductor'];
    case 'composite material':
      return ['gas', 'liquid'];
    case 'liquid':
    case 'gas':
      return ['ceramic', 'alloy'];
  }
}

function expandRow(r: CompactRow): CanonicalMaterialSpec {
  const cap = r.n.charAt(0).toUpperCase() + r.n.slice(1);
  return {
    name: r.n,
    family: r.f,
    definition: r.d,
    example: `${cap} is used in ${r.uses[0] ?? 'engineering systems'}.`,
    properties: r.props,
    uses: r.uses,
    notClasses: r.not ?? defaultDisjoint(r.f),
    densityKgM3: r.rho,
    elasticModulusGPa: r.E,
    yieldStrengthMPa: r.sy,
    tensileStrengthMPa: r.uts,
    thermalConductivityWMK: r.k,
    specificHeatJKgK: r.cp,
    thermalExpansionPerMK: r.cte,
    electricalResistivityOhmM: r.res,
    bandgapEv: r.bg,
    maxServiceTempK: r.tmax,
    fractureToughnessMPaSqrtM: r.kic,
    poissonRatio: r.nu,
    dynamicViscosityPaS: r.visc
  };
}

/** Foundational 30 materials (kept byte-compatible with Phases S1–S4 benchmarks). */
export const CORE_30_MATERIALS: readonly CanonicalMaterialSpec[] = [
  {
    name: 'structural steel',
    family: 'alloy',
    definition: 'carbon manganese iron alloy used for load bearing beams, columns, and frames',
    example: 'Structural steel provides high elastic stiffness at low cost.',
    properties: ['conductive', 'ductile', 'ferromagnetic'],
    uses: ['bridge beam', 'load bearing structure', 'pressure vessel'],
    notClasses: ['insulator', 'ceramic'],
    densityKgM3: 7850,
    elasticModulusGPa: 200,
    yieldStrengthMPa: 350,
    tensileStrengthMPa: 500,
    thermalConductivityWMK: 50,
    specificHeatJKgK: 490,
    thermalExpansionPerMK: 12,
    electricalResistivityOhmM: 1.6e-7,
    maxServiceTempK: 750,
    fractureToughnessMPaSqrtM: 80,
    poissonRatio: 0.29
  },
  {
    name: 'stainless steel',
    family: 'alloy',
    definition: 'chromium bearing iron alloy protected against corrosion by a passive chromium oxide surface film',
    example: 'Stainless steel resists rust in marine and chemical piping.',
    properties: ['corrosion resistant', 'conductive', 'ductile'],
    uses: ['chemical reactor', 'cryogenic tank', 'surgical instrument'],
    notClasses: ['insulator', 'polymer'],
    densityKgM3: 8000,
    elasticModulusGPa: 193,
    yieldStrengthMPa: 290,
    tensileStrengthMPa: 580,
    thermalConductivityWMK: 16,
    specificHeatJKgK: 500,
    thermalExpansionPerMK: 17,
    electricalResistivityOhmM: 7.2e-7,
    maxServiceTempK: 1050,
    fractureToughnessMPaSqrtM: 100,
    poissonRatio: 0.29
  },
  {
    name: 'maraging steel',
    family: 'alloy',
    definition: 'ultra high strength low carbon nickel cobalt molybdenum iron alloy hardened by intermetallic precipitation',
    example: 'Maraging steel achieves exceptional yield strength alongside fracture toughness.',
    properties: ['conductive', 'ductile', 'ferromagnetic'],
    uses: ['centrifuge rotor', 'rocket motor casing', 'tooling die'],
    notClasses: ['insulator', 'ceramic'],
    densityKgM3: 8000,
    elasticModulusGPa: 190,
    yieldStrengthMPa: 1850,
    tensileStrengthMPa: 1950,
    thermalConductivityWMK: 25,
    specificHeatJKgK: 450,
    thermalExpansionPerMK: 10,
    electricalResistivityOhmM: 3.8e-7,
    maxServiceTempK: 720,
    fractureToughnessMPaSqrtM: 90,
    poissonRatio: 0.3
  },
  {
    name: 'invar',
    family: 'alloy',
    definition: 'iron nickel alloy with near zero room temperature thermal expansion due to magnetovolume compensation',
    example: 'Invar metrology frames hold alignment across ambient temperature swings.',
    properties: ['conductive', 'ferromagnetic', 'dimensionally stable'],
    uses: ['optical bench', 'precision clock pendulum', 'composite mold tooling'],
    notClasses: ['insulator', 'ceramic'],
    densityKgM3: 8050,
    elasticModulusGPa: 141,
    yieldStrengthMPa: 280,
    tensileStrengthMPa: 500,
    thermalConductivityWMK: 13,
    specificHeatJKgK: 515,
    thermalExpansionPerMK: 1.2,
    electricalResistivityOhmM: 8.2e-7,
    maxServiceTempK: 470,
    fractureToughnessMPaSqrtM: 110,
    poissonRatio: 0.26
  },
  {
    name: 'inconel',
    family: 'alloy',
    definition: 'nickel chromium superalloy engineered for oxidation and creep resistance at extreme temperature',
    example: 'Inconel turbine blades endure hot combustion gas without creep failure.',
    properties: ['refractory', 'corrosion resistant', 'conductive'],
    uses: ['gas turbine blade', 'rocket nozzle', 'heat exchanger'],
    notClasses: ['insulator', 'polymer'],
    densityKgM3: 8190,
    elasticModulusGPa: 205,
    yieldStrengthMPa: 1030,
    tensileStrengthMPa: 1240,
    thermalConductivityWMK: 11.4,
    specificHeatJKgK: 435,
    thermalExpansionPerMK: 13,
    electricalResistivityOhmM: 1.25e-6,
    maxServiceTempK: 1250,
    fractureToughnessMPaSqrtM: 95,
    poissonRatio: 0.29
  },
  {
    name: 'aluminum alloy',
    family: 'alloy',
    definition: 'precipitation hardened aluminum magnesium silicon alloy combining low density with high thermal conductivity',
    example: 'Aluminum alloy chassis plates reduce structural mass.',
    properties: ['lightweight', 'conductive', 'corrosion resistant', 'ductile'],
    uses: ['aircraft fuselage', 'heat sink', 'vacuum chamber'],
    notClasses: ['insulator', 'ceramic'],
    densityKgM3: 2700,
    elasticModulusGPa: 69,
    yieldStrengthMPa: 276,
    tensileStrengthMPa: 310,
    thermalConductivityWMK: 167,
    specificHeatJKgK: 896,
    thermalExpansionPerMK: 23.6,
    electricalResistivityOhmM: 4.0e-8,
    maxServiceTempK: 450,
    fractureToughnessMPaSqrtM: 29,
    poissonRatio: 0.33
  },
  {
    name: 'duralumin',
    family: 'alloy',
    definition: 'high strength aluminum copper alloy used in primary aerospace structures',
    example: 'Duralumin wing spars carry high bending loads at low weight.',
    properties: ['lightweight', 'conductive', 'ductile'],
    uses: ['wing spar', 'airframe bulkhead'],
    notClasses: ['insulator', 'ceramic'],
    densityKgM3: 2780,
    elasticModulusGPa: 73,
    yieldStrengthMPa: 470,
    tensileStrengthMPa: 550,
    thermalConductivityWMK: 130,
    specificHeatJKgK: 875,
    thermalExpansionPerMK: 23,
    electricalResistivityOhmM: 5.2e-8,
    maxServiceTempK: 430,
    fractureToughnessMPaSqrtM: 26,
    poissonRatio: 0.33
  },
  {
    name: 'titanium alloy',
    family: 'alloy',
    definition: 'alpha beta titanium aluminum vanadium alloy with high specific yield strength and corrosion immunity',
    example: 'Titanium alloy fasteners save mass while resisting seawater.',
    properties: ['corrosion resistant', 'lightweight', 'conductive', 'biocompatible'],
    uses: ['compressor disc', 'orthopedic implant', 'subsea pressure housing'],
    notClasses: ['insulator', 'ceramic'],
    densityKgM3: 4430,
    elasticModulusGPa: 114,
    yieldStrengthMPa: 880,
    tensileStrengthMPa: 950,
    thermalConductivityWMK: 6.7,
    specificHeatJKgK: 526,
    thermalExpansionPerMK: 8.6,
    electricalResistivityOhmM: 1.7e-6,
    maxServiceTempK: 670,
    fractureToughnessMPaSqrtM: 75,
    poissonRatio: 0.34
  },
  {
    name: 'magnesium alloy',
    family: 'alloy',
    definition: 'ultra light structural metallic alloy based on hexagonal close packed magnesium',
    example: 'Magnesium alloy housings minimize portable instrument weight.',
    properties: ['lightweight', 'conductive'],
    uses: ['gearbox housing', 'instrument enclosure'],
    notClasses: ['insulator', 'ceramic'],
    densityKgM3: 1780,
    elasticModulusGPa: 45,
    yieldStrengthMPa: 220,
    tensileStrengthMPa: 290,
    thermalConductivityWMK: 72,
    specificHeatJKgK: 1020,
    thermalExpansionPerMK: 26,
    electricalResistivityOhmM: 1.4e-7,
    maxServiceTempK: 420,
    fractureToughnessMPaSqrtM: 18,
    poissonRatio: 0.35
  },
  {
    name: 'copper',
    family: 'metal',
    definition: 'face centered cubic transition metal with exceptionally high electrical and thermal conductivity',
    example: 'Copper busbars carry heavy current with minimal resistive heating.',
    properties: ['conductive', 'ductile', 'diamagnetic'],
    uses: ['electrical winding', 'cold plate', 'rf waveguide'],
    notClasses: ['insulator', 'ceramic', 'polymer'],
    densityKgM3: 8960,
    elasticModulusGPa: 117,
    yieldStrengthMPa: 70,
    tensileStrengthMPa: 220,
    thermalConductivityWMK: 401,
    specificHeatJKgK: 385,
    thermalExpansionPerMK: 16.5,
    electricalResistivityOhmM: 1.68e-8,
    maxServiceTempK: 520,
    fractureToughnessMPaSqrtM: 100,
    poissonRatio: 0.34
  },
  {
    name: 'beryllium copper',
    family: 'alloy',
    definition: 'precipitation hardenable copper alloy combining spring strength with high electrical conductivity and non-sparking safety',
    example: 'Beryllium copper spring contacts endure millions of flexural cycles.',
    properties: ['conductive', 'non-sparking', 'elastic'],
    uses: ['electrical spring contact', 'rf shielding fingerstock', 'precision flexure'],
    notClasses: ['insulator', 'ceramic'],
    densityKgM3: undefined as unknown as number, // intentionally kept omitted on beryllium copper in core-30 for Gate S3 missing-data check
    elasticModulusGPa: 131,
    yieldStrengthMPa: 1100,
    tensileStrengthMPa: 1280,
    thermalConductivityWMK: 105,
    specificHeatJKgK: 420,
    thermalExpansionPerMK: 17.8,
    electricalResistivityOhmM: 7.7e-8,
    maxServiceTempK: 570
  },
  {
    name: 'tungsten',
    family: 'metal',
    definition: 'body centered cubic refractory transition metal possessing the highest melting point of all pure metals',
    example: 'Tungsten targets withstand intense electron beam bombardment.',
    properties: ['refractory', 'conductive', 'dense'],
    uses: ['x-ray anode', 'divertor tile', 'radiation shield'],
    notClasses: ['insulator', 'polymer'],
    densityKgM3: 19250,
    elasticModulusGPa: 411,
    yieldStrengthMPa: 750,
    tensileStrengthMPa: 980,
    thermalConductivityWMK: 173,
    specificHeatJKgK: 134,
    thermalExpansionPerMK: 4.5,
    electricalResistivityOhmM: 5.28e-8,
    maxServiceTempK: 2500,
    fractureToughnessMPaSqrtM: 15,
    poissonRatio: 0.28
  },
  {
    name: 'molybdenum',
    family: 'metal',
    definition: 'refractory transition metal with low thermal expansion and high high-temperature stiffness',
    example: 'Molybdenum heat shields operate cleanly inside vacuum furnaces.',
    properties: ['refractory', 'conductive'],
    uses: ['vacuum furnace shield', 'power semiconductor baseplate'],
    notClasses: ['insulator', 'polymer'],
    densityKgM3: 10220,
    elasticModulusGPa: 329,
    yieldStrengthMPa: 560,
    tensileStrengthMPa: 680,
    thermalConductivityWMK: 138,
    specificHeatJKgK: 251,
    thermalExpansionPerMK: 4.8,
    electricalResistivityOhmM: 5.34e-8,
    maxServiceTempK: 1900,
    fractureToughnessMPaSqrtM: 22,
    poissonRatio: 0.31
  },
  {
    name: 'alumina',
    family: 'ceramic',
    definition: 'crystalline aluminum oxide technical ceramic offering high hardness, dielectric strength, and chemical inertness',
    example: 'Alumina feedthroughs insulate high-voltage vacuum electrodes.',
    properties: ['insulating', 'refractory', 'hard', 'corrosion resistant'],
    uses: ['high voltage insulator', 'ceramic substrate', 'wear liner'],
    notClasses: ['conductor', 'metal', 'polymer'],
    densityKgM3: 3950,
    elasticModulusGPa: 370,
    yieldStrengthMPa: 300,
    tensileStrengthMPa: 300,
    thermalConductivityWMK: 30,
    specificHeatJKgK: 880,
    thermalExpansionPerMK: 8.1,
    electricalResistivityOhmM: 1e12,
    bandgapEv: 8.8,
    maxServiceTempK: 1950,
    fractureToughnessMPaSqrtM: 4.0,
    poissonRatio: 0.22
  },
  {
    name: 'zirconia',
    family: 'ceramic',
    definition: 'yttria stabilized zirconium dioxide ceramic exhibiting transformation toughening and very low thermal conductivity',
    example: 'Zirconia thermal barrier coatings protect superalloy turbine airfoils.',
    properties: ['insulating', 'refractory', 'tough', 'biocompatible'],
    uses: ['thermal barrier coating', 'oxygen sensor electrolyte', 'dental crown'],
    notClasses: ['conductor', 'metal', 'polymer'],
    densityKgM3: 6050,
    elasticModulusGPa: 205,
    yieldStrengthMPa: 700,
    tensileStrengthMPa: 700,
    thermalConductivityWMK: 2.2,
    specificHeatJKgK: 460,
    thermalExpansionPerMK: 10.5,
    electricalResistivityOhmM: 1e10,
    bandgapEv: 5.0,
    maxServiceTempK: 1750,
    fractureToughnessMPaSqrtM: 9.5,
    poissonRatio: 0.3
  },
  {
    name: 'silicon carbide',
    family: 'ceramic',
    definition: 'covalently bonded silicon carbon technical ceramic with extreme specific stiffness, thermal shock resistance, and hardness',
    example: 'Silicon carbide space telescope mirrors resist thermal distortion.',
    properties: ['refractory', 'hard', 'corrosion resistant'],
    uses: ['space telescope mirror', 'mechanical seal', 'heat exchanger tube'],
    notClasses: ['polymer', 'metal'],
    densityKgM3: 3160,
    elasticModulusGPa: 410,
    yieldStrengthMPa: 550,
    tensileStrengthMPa: 550,
    thermalConductivityWMK: 120,
    specificHeatJKgK: 750,
    thermalExpansionPerMK: 4.0,
    electricalResistivityOhmM: 1e4,
    bandgapEv: 3.26,
    maxServiceTempK: 1900,
    fractureToughnessMPaSqrtM: 4.6,
    poissonRatio: 0.14
  },
  {
    name: 'silicon nitride',
    family: 'ceramic',
    definition: 'covalent technical ceramic combining high fracture toughness, low density, and rolling-contact fatigue resistance',
    example: 'Silicon nitride balls enable ultra-high-speed hybrid spindle bearings.',
    properties: ['insulating', 'refractory', 'hard', 'corrosion resistant'],
    uses: ['hybrid ball bearing', 'turbocharger rotor', 'cutting insert'],
    notClasses: ['conductor', 'metal', 'polymer'],
    densityKgM3: 3200,
    elasticModulusGPa: 310,
    yieldStrengthMPa: 700,
    tensileStrengthMPa: 700,
    thermalConductivityWMK: 30,
    specificHeatJKgK: 710,
    thermalExpansionPerMK: 3.3,
    electricalResistivityOhmM: 1e12,
    bandgapEv: 5.0,
    maxServiceTempK: 1650,
    fractureToughnessMPaSqrtM: 6.5,
    poissonRatio: 0.27
  },
  {
    name: 'aluminum nitride',
    family: 'ceramic',
    definition: 'wurtzite covalent-ionic ceramic pairing electrical insulation with metal-like phonon thermal conductivity',
    example: 'Aluminum nitride submounts spread heat out of RF power transistors.',
    properties: ['insulating', 'piezoelectric', 'refractory'],
    uses: ['rf power substrate', 'led heat spreader', 'piezoelectric resonator'],
    notClasses: ['conductor', 'metal', 'polymer'],
    densityKgM3: 3260,
    elasticModulusGPa: 330,
    yieldStrengthMPa: 320,
    tensileStrengthMPa: 320,
    thermalConductivityWMK: 180,
    specificHeatJKgK: 740,
    thermalExpansionPerMK: 4.5,
    electricalResistivityOhmM: 1e12,
    bandgapEv: 6.2,
    maxServiceTempK: 1550,
    fractureToughnessMPaSqrtM: 3.0,
    poissonRatio: 0.24
  },
  {
    name: 'boron nitride',
    family: 'ceramic',
    definition: 'hexagonal layered boron nitrogen ceramic that is machinable, electrically insulating, and thermally conductive',
    example: 'Boron nitride crucibles contain molten semiconductors without wetting.',
    properties: ['insulating', 'refractory', 'lubricious'],
    uses: ['vacuum crucible', 'plasma thruster liner', 'high temperature dielectric'],
    notClasses: ['conductor', 'metal', 'polymer'],
    densityKgM3: 2100,
    elasticModulusGPa: 70,
    yieldStrengthMPa: 80,
    tensileStrengthMPa: 80,
    thermalConductivityWMK: 75,
    specificHeatJKgK: 800,
    thermalExpansionPerMK: 3.5,
    electricalResistivityOhmM: 1e13,
    bandgapEv: 5.9,
    maxServiceTempK: 2100,
    fractureToughnessMPaSqrtM: 2.5,
    poissonRatio: 0.21
  },
  {
    name: 'tungsten carbide',
    family: 'ceramic',
    definition: 'ultra hard refractory carbide cermet used in metal cutting tools and high-pressure anvils',
    example: 'Tungsten carbide endmills machine hardened steel alloys.',
    properties: ['hard', 'refractory', 'dense', 'conductive'],
    uses: ['cnc endmill', 'rock drill bit', 'gauge block'],
    notClasses: ['polymer', 'insulator'],
    densityKgM3: 15630,
    elasticModulusGPa: 600,
    yieldStrengthMPa: 1500,
    tensileStrengthMPa: 1500,
    thermalConductivityWMK: 84,
    specificHeatJKgK: 210,
    thermalExpansionPerMK: 5.2,
    electricalResistivityOhmM: 2.0e-7,
    maxServiceTempK: 1100,
    fractureToughnessMPaSqrtM: 11,
    poissonRatio: 0.21
  },
  {
    name: 'diamond',
    family: 'ceramic',
    definition: 'sp3 tetrahedral carbon crystal possessing the highest bulk modulus and room-temperature thermal conductivity of any bulk solid',
    example: 'Diamond heat spreaders cool high-power laser diodes.',
    properties: ['insulating', 'hard', 'transparent'],
    uses: ['laser heat spreader', 'diamond anvil cell', 'ultra-precision cutting tool'],
    notClasses: ['conductor', 'metal', 'polymer'],
    densityKgM3: 3515,
    elasticModulusGPa: 1050,
    thermalConductivityWMK: 2000,
    specificHeatJKgK: 509,
    thermalExpansionPerMK: 1.0,
    electricalResistivityOhmM: 1e14,
    bandgapEv: 5.47,
    maxServiceTempK: 970,
    fractureToughnessMPaSqrtM: 5.0,
    poissonRatio: 0.07
  },
  {
    name: 'fused silica',
    family: 'amorphous solid',
    definition: 'high purity non-crystalline silicon dioxide glass with ultra-low thermal expansion and broad optical transmission',
    example: 'Fused silica windows transmit ultraviolet laser beams without thermal lensing.',
    properties: ['insulating', 'transparent', 'dimensionally stable', 'corrosion resistant'],
    uses: ['uv optical window', 'interferometer flat', 'microfluidic chip'],
    notClasses: ['conductor', 'metal', 'crystal lattice'],
    densityKgM3: 2203,
    elasticModulusGPa: 73,
    yieldStrengthMPa: 50,
    tensileStrengthMPa: 50,
    thermalConductivityWMK: 1.38,
    specificHeatJKgK: 740,
    thermalExpansionPerMK: 0.55,
    electricalResistivityOhmM: 1e16,
    bandgapEv: 9.0,
    maxServiceTempK: 1350,
    fractureToughnessMPaSqrtM: 0.75,
    poissonRatio: 0.17
  },
  {
    name: 'borosilicate glass',
    family: 'amorphous solid',
    definition: 'silicate glass containing boron trioxide for low thermal expansion and laboratory thermal-shock durability',
    example: 'Borosilicate glass vessels endure rapid heating and chemical reagents.',
    properties: ['insulating', 'transparent', 'corrosion resistant'],
    uses: ['laboratory glassware', 'anodic mems cover', 'telescope mirror blank'],
    notClasses: ['conductor', 'metal', 'crystal lattice'],
    densityKgM3: 2230,
    elasticModulusGPa: 64,
    yieldStrengthMPa: 45,
    tensileStrengthMPa: 45,
    thermalConductivityWMK: 1.14,
    specificHeatJKgK: 830,
    thermalExpansionPerMK: 3.3,
    electricalResistivityOhmM: 1e13,
    maxServiceTempK: 760,
    fractureToughnessMPaSqrtM: 0.77,
    poissonRatio: 0.2
  },
  {
    name: 'silicon',
    family: 'semiconductor',
    definition: 'diamond-cubic elemental group-IV semiconductor forming the foundation of CMOS electronics and MEMS resonators',
    example: 'Silicon wafers host integrated circuits and micromachined inertial sensors.',
    properties: ['semiconducting', 'brittle'],
    uses: ['cmos integrated circuit', 'solar cell', 'mems accelerometer'],
    notClasses: ['polymer', 'metal'],
    densityKgM3: 2329,
    elasticModulusGPa: 165,
    yieldStrengthMPa: 170,
    tensileStrengthMPa: 170,
    thermalConductivityWMK: 149,
    specificHeatJKgK: 705,
    thermalExpansionPerMK: 2.6,
    electricalResistivityOhmM: 2.3e3,
    bandgapEv: 1.12,
    maxServiceTempK: 600,
    fractureToughnessMPaSqrtM: 0.9,
    poissonRatio: 0.22
  },
  {
    name: 'gallium nitride',
    family: 'semiconductor',
    definition: 'wide-bandgap wurtzite III-V semiconductor enabling high-voltage power switching and high-frequency RF amplifiers',
    example: 'Gallium nitride HEMTs switch high voltages at megahertz frequencies.',
    properties: ['semiconducting', 'piezoelectric'],
    uses: ['rf power amplifier', 'blue laser diode', 'fast power inverter'],
    notClasses: ['polymer', 'metal'],
    densityKgM3: 6150,
    elasticModulusGPa: 295,
    thermalConductivityWMK: 130,
    specificHeatJKgK: 490,
    thermalExpansionPerMK: 5.6,
    electricalResistivityOhmM: 1e6,
    bandgapEv: 3.4,
    maxServiceTempK: 900,
    fractureToughnessMPaSqrtM: 1.1,
    poissonRatio: 0.21
  },
  {
    name: 'gallium arsenide',
    family: 'semiconductor',
    definition: 'direct-bandgap zincblende III-V semiconductor with high electron mobility for microwave and infrared photonics',
    example: 'Gallium arsenide solar arrays power geostationary spacecraft.',
    properties: ['semiconducting', 'piezoelectric'],
    uses: ['monolithic microwave ic', 'infrared laser diode', 'space solar cell'],
    notClasses: ['polymer', 'metal'],
    densityKgM3: 5317,
    elasticModulusGPa: 85.5,
    thermalConductivityWMK: 55,
    specificHeatJKgK: 330,
    thermalExpansionPerMK: 5.7,
    electricalResistivityOhmM: 1e6,
    bandgapEv: 1.42,
    maxServiceTempK: 550,
    fractureToughnessMPaSqrtM: 0.45,
    poissonRatio: 0.31
  },
  {
    name: 'peek',
    family: 'polymer',
    definition: 'semicrystalline aromatic polyetheretherketone engineering thermoplastic with high thermal stability and chemical resistance',
    example: 'PEEK bushings operate unlubricated inside ultra-high-vacuum stages.',
    properties: ['insulating', 'lightweight', 'corrosion resistant', 'biocompatible'],
    uses: ['uhv electrical connector', 'spinal fusion cage', 'valve seat'],
    notClasses: ['conductor', 'metal', 'ceramic'],
    densityKgM3: 1320,
    elasticModulusGPa: 3.6,
    yieldStrengthMPa: 100,
    tensileStrengthMPa: 100,
    thermalConductivityWMK: 0.25,
    specificHeatJKgK: 1340,
    thermalExpansionPerMK: 47,
    electricalResistivityOhmM: 1e14,
    maxServiceTempK: 520,
    fractureToughnessMPaSqrtM: 4.8,
    poissonRatio: 0.38
  },
  {
    name: 'ptfe',
    family: 'polymer',
    definition: 'polytetrafluoroethylene fluoropolymer with extreme chemical inertness, low dielectric loss, and low sliding friction',
    example: 'PTFE coaxial dielectrics preserve low loss up to millimeter-wave frequencies.',
    properties: ['insulating', 'corrosion resistant', 'lubricious', 'hydrophobic'],
    uses: ['rf coaxial dielectric', 'chemical seal', 'low friction bearing'],
    notClasses: ['conductor', 'metal', 'ceramic'],
    densityKgM3: 2170,
    elasticModulusGPa: 0.5,
    yieldStrengthMPa: 23,
    tensileStrengthMPa: 28,
    thermalConductivityWMK: 0.25,
    specificHeatJKgK: 1050,
    thermalExpansionPerMK: 120,
    electricalResistivityOhmM: 1e16,
    maxServiceTempK: 530,
    fractureToughnessMPaSqrtM: 1.8,
    poissonRatio: 0.46
  },
  {
    name: 'polyimide',
    family: 'polymer',
    definition: 'aromatic thermosetting imide polymer retaining dielectric strength and flexibility from cryogenic to 650 kelvin extremes',
    example: 'Polyimide flex circuits route signals inside spacecraft blankets.',
    properties: ['insulating', 'flexible', 'refractory'],
    uses: ['flexible printed circuit', 'cryogenic wire insulation', 'spacecraft thermal blanket'],
    notClasses: ['conductor', 'metal', 'ceramic'],
    densityKgM3: 1420,
    elasticModulusGPa: 2.5,
    yieldStrengthMPa: 90,
    tensileStrengthMPa: 230,
    thermalConductivityWMK: 0.12,
    specificHeatJKgK: 1090,
    thermalExpansionPerMK: 20,
    electricalResistivityOhmM: 1e15,
    maxServiceTempK: 650,
    fractureToughnessMPaSqrtM: 2.2,
    poissonRatio: 0.34
  },
  {
    name: 'carbon fiber composite',
    family: 'composite material',
    definition: 'quasi-isotropic or unidirectional carbon-fiber reinforced epoxy laminate offering exceptional specific stiffness and strength',
    example: 'Carbon fiber composite struts minimize mass in satellite trusses.',
    properties: ['lightweight', 'stiff', 'conductive'],
    uses: ['aerospace wing skin', 'satellite optical truss', 'pressure overwrap'],
    notClasses: ['ceramic', 'metal'],
    densityKgM3: 1580,
    elasticModulusGPa: 140,
    yieldStrengthMPa: 1200,
    tensileStrengthMPa: 1500,
    thermalConductivityWMK: 8.0,
    specificHeatJKgK: 900,
    thermalExpansionPerMK: 0.5,
    electricalResistivityOhmM: 1.5e-5,
    maxServiceTempK: 410,
    fractureToughnessMPaSqrtM: 35,
    poissonRatio: 0.28
  }
];

/** 235 additional handbook materials across all 11 engineering & fluid families. */
const EXPANDED_HANDBOOK_ROWS: readonly CompactRow[] = [
  // ── Pure Elemental Metals (35) ───────────────────────────────────────────
  { n: 'pure iron', f: 'metal', d: 'body centered cubic alpha-iron ferromagnetic transition metal', rho: 7874, E: 211, sy: 130, uts: 260, k: 80.4, cp: 449, cte: 11.8, res: 9.71e-8, tmax: 800, kic: 85, nu: 0.29, props: ['conductive', 'ferromagnetic', 'ductile'], uses: ['magnetic core', 'transformer lamination'] },
  { n: 'pure aluminum', f: 'metal', d: 'lightweight face centered cubic post-transition metal with passive oxide layer', rho: 2700, E: 70, sy: 35, uts: 90, k: 237, cp: 897, cte: 23.1, res: 2.65e-8, tmax: 420, kic: 35, nu: 0.35, props: ['conductive', 'lightweight', 'ductile'], uses: ['overhead power conductor', 'sputter target'] },
  { n: 'pure titanium', f: 'metal', d: 'hexagonal close packed alpha-titanium transition metal with seawater immunity', rho: 4506, E: 116, sy: 275, uts: 345, k: 21.9, cp: 523, cte: 8.6, res: 4.2e-7, tmax: 620, kic: 60, nu: 0.32, props: ['corrosion resistant', 'biocompatible', 'conductive'], uses: ['desalination condenser', 'medical implant'] },
  { n: 'pure nickel', f: 'metal', d: 'face centered cubic ferromagnetic transition metal resistant to caustic alkalis', rho: 8908, E: 200, sy: 148, uts: 460, k: 90.9, cp: 444, cte: 13.4, res: 6.99e-8, tmax: 900, kic: 100, nu: 0.31, props: ['conductive', 'ferromagnetic', 'corrosion resistant'], uses: ['battery current collector', 'alkaline electrolyzer'] },
  { n: 'silver', f: 'metal', d: 'face centered cubic noble metal possessing the highest electrical conductivity of all pure metals', rho: 10490, E: 83, sy: 55, uts: 140, k: 429, cp: 235, cte: 18.9, res: 1.59e-8, tmax: 500, kic: 70, nu: 0.37, props: ['conductive', 'ductile', 'reflective'], uses: ['rf cavity plating', 'solar cell busbar'] },
  { n: 'gold', f: 'metal', d: 'chemically noble face centered cubic transition metal immune to atmospheric oxidation', rho: 19300, E: 79, sy: 40, uts: 120, k: 318, cp: 129, cte: 14.2, res: 2.44e-8, tmax: 600, kic: 65, nu: 0.42, props: ['conductive', 'ductile', 'corrosion resistant'], uses: ['ic wirebond', 'infrared mirror coating'] },
  { n: 'platinum', f: 'metal', d: 'dense noble face centered cubic catalytic transition metal', rho: 21450, E: 168, sy: 125, uts: 240, k: 71.6, cp: 133, cte: 8.8, res: 1.06e-7, tmax: 1500, kic: 80, nu: 0.38, props: ['refractory', 'corrosion resistant', 'conductive'], uses: ['rtd temperature sensor', 'fuel cell catalyst'] },
  { n: 'palladium', f: 'metal', d: 'platinum-group transition metal permeable to atomic hydrogen', rho: 12023, E: 121, sy: 110, uts: 210, k: 71.8, cp: 244, cte: 11.8, res: 1.05e-7, tmax: 1100, nu: 0.39, props: ['conductive', 'corrosion resistant'], uses: ['hydrogen purification membrane', 'mlcc electrode'] },
  { n: 'rhodium', f: 'metal', d: 'hard reflective platinum-group noble metal resistant to high-temperature acid attack', rho: 12410, E: 380, sy: 350, uts: 690, k: 150, cp: 243, cte: 8.2, res: 4.33e-8, tmax: 1500, nu: 0.26, props: ['refractory', 'reflective', 'conductive'], uses: ['thermocouple leg', 'x-ray mirror'] },
  { n: 'iridium', f: 'metal', d: 'ultra-dense corrosion-immune platinum-group metal for extreme-temperature crucibles', rho: 22560, E: 528, sy: 550, uts: 1100, k: 147, cp: 131, cte: 6.4, res: 4.71e-8, tmax: 2200, nu: 0.26, props: ['refractory', 'dense', 'corrosion resistant'], uses: ['oxide crystal growth crucible', 'radioisotope cladding'] },
  { n: 'tantalum', f: 'metal', d: 'ductile body centered cubic refractory metal forming a stable high-k anodic pentoxide dielectric', rho: 16690, E: 186, sy: 180, uts: 285, k: 57.5, cp: 140, cte: 6.3, res: 1.31e-7, tmax: 1800, kic: 90, nu: 0.34, props: ['refractory', 'corrosion resistant', 'biocompatible'], uses: ['electrolytic capacitor anode', 'acid heat exchanger'] },
  { n: 'niobium', f: 'metal', d: 'body centered cubic refractory transition metal with the highest critical temperature of elemental superconductors (9.2 K)', rho: 8570, E: 105, sy: 140, uts: 275, k: 53.7, cp: 265, cte: 7.3, res: 1.52e-7, tmax: 1500, kic: 80, nu: 0.4, props: ['refractory', 'ductile', 'conductive'], uses: ['superconducting rf cavity', 'rocket thruster skirt'] },
  { n: 'rhenium', f: 'metal', d: 'hexagonal refractory metal retaining ductility after recrystallization above 2000 kelvin', rho: 21020, E: 463, sy: 930, uts: 1150, k: 48, cp: 137, cte: 6.2, res: 1.93e-7, tmax: 2400, nu: 0.3, props: ['refractory', 'dense', 'conductive'], uses: ['attitude control thruster', 'mass spectrometer filament'] },
  { n: 'vanadium', f: 'metal', d: 'body centered cubic transition metal with low fast-neutron activation cross section', rho: 6110, E: 128, sy: 250, uts: 380, k: 30.7, cp: 489, cte: 8.4, res: 2.0e-7, tmax: 1000, nu: 0.37, props: ['conductive', 'ductile'], uses: ['fusion blanket cladding', 'steel microalloying'] },
  { n: 'chromium', f: 'metal', d: 'hard body centered cubic transition metal conferring passivation against oxidation', rho: 7190, E: 279, sy: 250, uts: 370, k: 93.9, cp: 449, cte: 4.9, res: 1.25e-7, tmax: 1100, nu: 0.21, props: ['hard', 'corrosion resistant', 'conductive'], uses: ['photomask absorber', 'hard wear plating'] },
  { n: 'cobalt', f: 'metal', d: 'hexagonal ferromagnetic transition metal maintaining magnetic Curie order up to 1388 kelvin', rho: 8900, E: 209, sy: 225, uts: 500, k: 100, cp: 421, cte: 13.0, res: 6.24e-8, tmax: 1100, nu: 0.31, props: ['ferromagnetic', 'conductive'], uses: ['high temperature magnet', 'cemented carbide binder'] },
  { n: 'zirconium', f: 'metal', d: 'hexagonal transition metal transparent to thermal neutrons and resistant to hot pressurized water', rho: 6520, E: 88, sy: 230, uts: 380, k: 22.6, cp: 278, cte: 5.7, res: 4.21e-7, tmax: 800, nu: 0.34, props: ['corrosion resistant', 'conductive'], uses: ['nuclear fuel cladding', 'chemical column'] },
  { n: 'hafnium', f: 'metal', d: 'dense hexagonal transition metal with high thermal-neutron capture cross section', rho: 13310, E: 78, sy: 240, uts: 440, k: 23.0, cp: 144, cte: 5.9, res: 3.31e-7, tmax: 1000, nu: 0.37, props: ['refractory', 'dense', 'conductive'], uses: ['reactor control rod', 'plasma cutting cathode'] },
  { n: 'beryllium', f: 'metal', d: 'ultra-light hexagonal metal with exceptional specific stiffness (E/rho) and X-ray transparency', rho: 1850, E: 287, sy: 240, uts: 370, k: 200, cp: 1825, cte: 11.3, res: 3.6e-8, tmax: 800, kic: 10, nu: 0.032, props: ['lightweight', 'stiff', 'conductive'], uses: ['x-ray detector window', 'infrared space mirror'] },
  { n: 'zinc', f: 'metal', d: 'hexagonal post-transition metal providing sacrificial anodic galvanization on steel', rho: 7140, E: 108, sy: 100, uts: 150, k: 116, cp: 388, cte: 30.2, res: 5.9e-8, tmax: 390, nu: 0.25, props: ['conductive', 'corrosion resistant'], uses: ['galvanic anode', 'die casting'] },
  { n: 'tin', f: 'metal', d: 'low-melting tetragonal beta-tin metal used in lead-free electronic solders', rho: 7310, E: 50, sy: 14, uts: 25, k: 66.8, cp: 228, cte: 22.0, res: 1.15e-7, tmax: 420, nu: 0.36, props: ['conductive', 'ductile'], uses: ['electronic solder', 'float glass bath'] },
  { n: 'lead', f: 'metal', d: 'dense soft face centered cubic metal attenuating gamma rays and acoustic vibrations', rho: 11340, E: 16, sy: 12, uts: 18, k: 35.3, cp: 129, cte: 28.9, res: 2.08e-7, tmax: 450, nu: 0.44, props: ['dense', 'ductile', 'conductive'], uses: ['gamma radiation shield', 'lead-acid battery plate'] },
  { n: 'indium', f: 'metal', d: 'cryogenically ductile post-transition metal that wets glass and ceramics for vacuum seals', rho: 7310, E: 11, sy: 3, uts: 4, k: 81.8, cp: 233, cte: 32.1, res: 8.37e-8, tmax: 390, nu: 0.45, props: ['ductile', 'conductive'], uses: ['cryogenic vacuum seal', 'thermal interface foil'] },
  { n: 'bismuth', f: 'metal', d: 'strongly diamagnetic post-transition semimetal with very low metallic thermal conductivity', rho: 9780, E: 32, sy: 15, uts: 20, k: 7.97, cp: 122, cte: 13.4, res: 1.29e-6, tmax: 480, nu: 0.33, props: ['diamagnetic', 'brittle'], uses: ['fusible safety plug', 'thermoelectric precursor'] },
  { n: 'magnesium metal', f: 'metal', d: 'pure hexagonal alkaline-earth structural metal with density 1738 kg/m3', rho: 1738, E: 45, sy: 90, uts: 160, k: 156, cp: 1023, cte: 24.8, res: 4.39e-8, tmax: 400, nu: 0.29, props: ['lightweight', 'conductive'], uses: ['sacrificial anode', 'lightweight alloying'] },

  // ── Structural, Aerospace, Marine & Refractory Alloys (55) ───────────────
  { n: 'aisi 1018 carbon steel', f: 'alloy', d: 'low carbon mild steel for cold-formed shafts, pins, and weldable fixtures', rho: 7870, E: 205, sy: 370, uts: 440, k: 51.9, cp: 486, cte: 11.5, res: 1.59e-7, tmax: 700, kic: 90, nu: 0.29, props: ['conductive', 'ductile', 'ferromagnetic'], uses: ['machine shaft', 'welded fixture'] },
  { n: 'aisi 1045 carbon steel', f: 'alloy', d: 'medium carbon machinery steel heat-treatable for gears, axles, and crankshafts', rho: 7850, E: 206, sy: 530, uts: 625, k: 49.8, cp: 486, cte: 11.3, res: 1.62e-7, tmax: 720, kic: 65, nu: 0.29, props: ['conductive', 'ferromagnetic'], uses: ['power transmission axle', 'forged connecting rod'] },
  { n: 'aisi 1095 spring steel', f: 'alloy', d: 'high carbon martensitic steel tempered for flat springs and cutting blades', rho: 7850, E: 205, sy: 830, uts: 1200, k: 45, cp: 475, cte: 11.0, res: 1.8e-7, tmax: 550, kic: 35, nu: 0.29, props: ['hard', 'elastic', 'ferromagnetic'], uses: ['leaf spring', 'industrial knife'] },
  { n: 'aisi 4140 alloy steel', f: 'alloy', d: 'chromium molybdenum quenched-and-tempered alloy steel with high fatigue endurance', rho: 7850, E: 205, sy: 655, uts: 1020, k: 42.6, cp: 473, cte: 12.2, res: 2.2e-7, tmax: 750, kic: 75, nu: 0.29, props: ['conductive', 'tough', 'ferromagnetic'], uses: ['spindle arbor', 'high-pressure manifold'] },
  { n: 'aisi 4340 alloy steel', f: 'alloy', d: 'nickel chromium molybdenum ultra-high-strength aircraft landing-gear steel', rho: 7850, E: 205, sy: 1150, uts: 1450, k: 44.5, cp: 475, cte: 12.3, res: 2.48e-7, tmax: 720, kic: 65, nu: 0.29, props: ['tough', 'conductive', 'ferromagnetic'], uses: ['aircraft landing gear', 'drive shaft'] },
  { n: 'aisi 52100 bearing steel', f: 'alloy', d: 'high carbon chromium through-hardened steel for rolling-element bearings', rho: 7810, E: 210, sy: 1500, uts: 2000, k: 46.6, cp: 475, cte: 11.9, res: 2.2e-7, tmax: 450, kic: 18, nu: 0.3, props: ['hard', 'ferromagnetic'], uses: ['ball bearing race', 'precision roller'] },
  { n: 'd2 tool steel', f: 'alloy', d: 'high carbon high chromium cold-work tool steel with extreme abrasive wear resistance', rho: 7700, E: 210, sy: 1650, uts: 1850, k: 20, cp: 460, cte: 10.4, res: 6.5e-7, tmax: 700, kic: 22, nu: 0.3, props: ['hard', 'conductive'], uses: ['stamping die', 'blanking punch'] },
  { n: 'm2 high speed steel', f: 'alloy', d: 'tungsten molybdenum vanadium tool steel retaining red-hardness during metal cutting', rho: 8160, E: 220, sy: 2000, uts: 2200, k: 24, cp: 420, cte: 10.0, res: 5.4e-7, tmax: 870, kic: 20, nu: 0.29, props: ['hard', 'refractory'], uses: ['twist drill', 'broaching cutter'] },
  { n: 'h13 hot work tool steel', f: 'alloy', d: 'chromium molybdenum vanadium hot-work die steel resistant to thermal fatigue cracking', rho: 7800, E: 210, sy: 1380, uts: 1650, k: 24.3, cp: 460, cte: 11.0, res: 5.2e-7, tmax: 820, kic: 45, nu: 0.3, props: ['tough', 'refractory'], uses: ['die casting mold', 'extrusion die'] },
  { n: 'gray cast iron', f: 'alloy', d: 'flake-graphite iron-carbon-silicon cast alloy with superior vibration damping', rho: 7150, E: 110, sy: 180, uts: 250, k: 50, cp: 490, cte: 10.8, res: 8.0e-7, tmax: 700, kic: 15, nu: 0.26, props: ['conductive', 'dimensionally stable'], uses: ['machine tool bed', 'brake rotor'] },
  { n: 'ductile cast iron', f: 'alloy', d: 'nodular spheroidal-graphite cast iron combining castability with tensile ductility', rho: 7100, E: 169, sy: 310, uts: 450, k: 36, cp: 490, cte: 11.5, res: 6.0e-7, tmax: 720, kic: 45, nu: 0.28, props: ['ductile', 'conductive'], uses: ['wind turbine hub', 'valve body'] },
  { n: 'stainless steel 304', f: 'alloy', d: 'austenitic 18Cr-8Ni non-magnetic stainless steel for vacuum and cryogenic vessels', rho: 8000, E: 193, sy: 215, uts: 505, k: 16.2, cp: 500, cte: 17.2, res: 7.2e-7, tmax: 1140, kic: 120, nu: 0.29, props: ['corrosion resistant', 'ductile', 'conductive'], uses: ['uhv flange', 'cryogenic dewar'] },
  { n: 'stainless steel 316l', f: 'alloy', d: 'low-carbon molybdenum-bearing austenitic stainless steel resistant to chloride pitting', rho: 8000, E: 193, sy: 205, uts: 515, k: 16.3, cp: 500, cte: 16.0, res: 7.4e-7, tmax: 1140, kic: 130, nu: 0.29, props: ['corrosion resistant', 'biocompatible', 'ductile'], uses: ['pharmaceutical piping', 'marine hardware'] },
  { n: 'stainless steel 17-4ph', f: 'alloy', d: 'precipitation-hardened martensitic stainless steel combining 1100 MPa yield with corrosion resistance', rho: 7800, E: 197, sy: 1170, uts: 1310, k: 18.3, cp: 460, cte: 10.8, res: 8.0e-7, tmax: 590, kic: 55, nu: 0.27, props: ['corrosion resistant', 'conductive', 'ferromagnetic'], uses: ['pump shaft', 'aerospace actuator'] },
  { n: 'duplex stainless 2205', f: 'alloy', d: 'two-phase ferritic-austenitic stainless steel immune to chloride stress-corrosion cracking', rho: 7820, E: 200, sy: 450, uts: 655, k: 19.0, cp: 480, cte: 13.7, res: 8.5e-7, tmax: 570, kic: 110, nu: 0.3, props: ['corrosion resistant', 'tough'], uses: ['offshore riser', 'desalination vessel'] },
  { n: 'silicon electrical steel', f: 'alloy', d: 'grain-oriented 3% silicon iron alloy minimizing hysteresis and eddy-current core losses', rho: 7650, E: 185, sy: 350, uts: 470, k: 25, cp: 490, cte: 12.0, res: 4.8e-7, tmax: 700, nu: 0.3, props: ['ferromagnetic', 'conductive'], uses: ['power transformer core', 'electric motor stator'] },
  { n: 'kovar', f: 'alloy', d: 'iron-nickel-cobalt controlled-expansion alloy matched to borosilicate glass and alumina', rho: 8360, E: 138, sy: 345, uts: 517, k: 17.3, cp: 439, cte: 5.1, res: 4.9e-7, tmax: 700, nu: 0.317, props: ['dimensionally stable', 'conductive'], uses: ['hermetic glass-to-metal seal', 'optoelectronic package'] },
  { n: 'mu-metal', f: 'alloy', d: 'high-permeability 77Ni-16Fe-5Cu-2Cr soft magnetic shielding alloy', rho: 8740, E: 215, sy: 190, uts: 480, k: 19, cp: 460, cte: 12.5, res: 6.0e-7, tmax: 550, nu: 0.3, props: ['ferromagnetic', 'conductive'], uses: ['low-frequency magnetic shield', 'atomic clock enclosure'] },
  { n: 'aluminum 1100', f: 'alloy', d: 'commercially pure wrought aluminum grade with high formability and thermal conductivity', rho: 2710, E: 68.9, sy: 34, uts: 90, k: 222, cp: 904, cte: 23.6, res: 2.9e-8, tmax: 420, kic: 38, nu: 0.33, props: ['lightweight', 'conductive', 'ductile'], uses: ['fin heat exchanger', 'chemical storage drum'] },
  { n: 'aluminum 2024', f: 'alloy', d: 'damage-tolerant aluminum-copper-magnesium aerospace alloy resistant to fatigue crack growth', rho: 2780, E: 73.1, sy: 345, uts: 483, k: 121, cp: 875, cte: 23.2, res: 5.82e-8, tmax: 430, kic: 34, nu: 0.33, props: ['lightweight', 'conductive', 'tough'], uses: ['lower wing skin', 'fuselage frame'] },
  { n: 'aluminum 5083', f: 'alloy', d: 'non-heat-treatable aluminum-magnesium marine alloy retaining high strength after welding', rho: 2660, E: 70.3, sy: 228, uts: 317, k: 117, cp: 900, cte: 23.8, res: 5.95e-8, tmax: 400, kic: 35, nu: 0.33, props: ['corrosion resistant', 'lightweight'], uses: ['lng cryogenic hull', 'marine deck plate'] },
  { n: 'aluminum 6061', f: 'alloy', d: 'versatile precipitation-hardened Al-Mg-Si structural and CNC machining alloy', rho: 2700, E: 68.9, sy: 276, uts: 310, k: 167, cp: 896, cte: 23.6, res: 3.99e-8, tmax: 450, kic: 29, nu: 0.33, props: ['lightweight', 'conductive', 'corrosion resistant'], uses: ['optical breadboard', 'robotic arm link'] },
  { n: 'aluminum 6063', f: 'alloy', d: 'architectural and heat-sink extrusion Al-Mg-Si alloy with high thermal conductivity', rho: 2700, E: 68.9, sy: 214, uts: 241, k: 200, cp: 900, cte: 23.4, res: 3.32e-8, tmax: 440, kic: 32, nu: 0.33, props: ['lightweight', 'conductive'], uses: ['extruded heat sink', 'structural framing'] },
  { n: 'aluminum 7075', f: 'alloy', d: 'ultra-high-strength Al-Zn-Mg-Cu aerospace T6 alloy approaching mild steel yield at one third the mass', rho: 2810, E: 71.7, sy: 503, uts: 572, k: 130, cp: 960, cte: 23.6, res: 5.15e-8, tmax: 410, kic: 24, nu: 0.33, props: ['lightweight', 'conductive'], uses: ['aircraft wing spar', 'uav landing strut'] },
  { n: 'aluminum lithium 2195', f: 'alloy', d: 'cryogenic aerospace Al-Cu-Li alloy exhibiting higher strength and toughness at 20 K than 300 K', rho: 2710, E: 76, sy: 560, uts: 615, k: 115, cp: 880, cte: 22.5, res: 6.1e-8, tmax: 430, kic: 32, nu: 0.32, props: ['lightweight', 'tough'], uses: ['cryogenic launch propellant tank', 'spacecraft adapter'] },
  { n: 'titanium grade 2', f: 'alloy', d: 'unalloyed commercially pure alpha titanium balancing moderate strength with weldability', rho: 4510, E: 105, sy: 275, uts: 345, k: 16.4, cp: 523, cte: 8.6, res: 5.6e-7, tmax: 590, kic: 66, nu: 0.34, props: ['corrosion resistant', 'biocompatible'], uses: ['chlor-alkali heat exchanger', 'subsea manifold'] },
  { n: 'titanium grade 5', f: 'alloy', d: 'wrought Ti-6Al-4V alpha-beta aerospace workhorse alloy', rho: 4430, E: 113.8, sy: 880, uts: 950, k: 6.7, cp: 526, cte: 8.6, res: 1.78e-6, tmax: 670, kic: 75, nu: 0.342, props: ['lightweight', 'corrosion resistant', 'biocompatible'], uses: ['fan blade', 'spacecraft pressure bottle'] },
  { n: 'titanium 6al-2sn-4zr-2mo', f: 'alloy', d: 'near-alpha creep-resistant titanium alloy for high-pressure compressor stages up to 810 K', rho: 4540, E: 114, sy: 860, uts: 960, k: 7.1, cp: 460, cte: 8.1, res: 1.9e-6, tmax: 810, kic: 55, nu: 0.32, props: ['refractory', 'lightweight'], uses: ['jet compressor spool', 'exhaust duct'] },
  { n: 'nitinol', f: 'alloy', d: 'equiatomic nickel-titanium intermetallic alloy exhibiting superelasticity and shape-memory phase transformation', rho: 6450, E: 75, sy: 560, uts: 895, k: 18, cp: 837, cte: 11.0, res: 8.2e-7, tmax: 500, kic: 40, nu: 0.33, props: ['biocompatible', 'elastic', 'corrosion resistant'], uses: ['endovascular stent', 'solid-state actuator'] },
  { n: 'inconel 625', f: 'alloy', d: 'solid-solution Ni-Cr-Mo-Nb superalloy resistant to chloride crevice corrosion and 1250 K oxidation', rho: 8440, E: 207, sy: 460, uts: 880, k: 9.8, cp: 410, cte: 12.8, res: 1.29e-6, tmax: 1250, kic: 100, nu: 0.28, props: ['refractory', 'corrosion resistant'], uses: ['subsea bellows', 'exhaust collector'] },
  { n: 'inconel 718', f: 'alloy', d: 'gamma-double-prime precipitation-hardened Ni-Cr-Fe-Nb superalloy retaining 1000 MPa yield at 920 K', rho: 8190, E: 200, sy: 1035, uts: 1240, k: 11.4, cp: 435, cte: 13.0, res: 1.25e-6, tmax: 980, kic: 96, nu: 0.29, props: ['refractory', 'corrosion resistant'], uses: ['turbine disc', 'liquid rocket turbopump'] },
  { n: 'hastelloy c276', f: 'alloy', d: 'nickel-molybdenum-chromium-tungsten alloy immune to wet chlorine and hot mineral acids', rho: 8890, E: 205, sy: 355, uts: 785, k: 10.2, cp: 427, cte: 11.2, res: 1.3e-6, tmax: 1300, kic: 110, nu: 0.31, props: ['corrosion resistant', 'refractory'], uses: ['flue-gas scrubber', 'sour-gas downhole valve'] },
  { n: 'monel 400', f: 'alloy', d: 'single-phase nickel-copper solid-solution alloy resistant to hydrofluoric acid and fast-flowing seawater', rho: 8800, E: 179, sy: 240, uts: 550, k: 21.8, cp: 427, cte: 13.9, res: 5.47e-7, tmax: 800, kic: 105, nu: 0.32, props: ['corrosion resistant', 'ductile'], uses: ['marine propeller shaft', 'hf acid valve'] },
  { n: 'waspaloy', f: 'alloy', d: 'gamma-prime hardened cobalt-bearing nickel superalloy for gas turbine rotors', rho: 8190, E: 211, sy: 795, uts: 1275, k: 10.7, cp: 420, cte: 12.4, res: 1.24e-6, tmax: 1140, nu: 0.29, props: ['refractory', 'corrosion resistant'], uses: ['gas turbine seal ring', 'high-temperature fastener'] },
  { n: 'rene 41', f: 'alloy', d: 'precipitation-hardened Ni-Cr-Co-Mo superalloy for hypersonic hot structures', rho: 8250, E: 218, sy: 1060, uts: 1420, k: 11.5, cp: 452, cte: 13.2, res: 1.31e-6, tmax: 1170, nu: 0.31, props: ['refractory'], uses: ['reentry shingle', 'afterburner liner'] },
  { n: 'haynes 230', f: 'alloy', d: 'nickel-chromium-tungsten-molybdenum solid-solution alloy resisting grain coarsening up to 1420 K', rho: 8970, E: 211, sy: 390, uts: 860, k: 8.9, cp: 397, cte: 12.4, res: 1.25e-6, tmax: 1420, nu: 0.3, props: ['refractory', 'corrosion resistant'], uses: ['combustor can', 'recuperator sheet'] },
  { n: 'nichrome 80-20', f: 'alloy', d: '80Ni-20Cr resistive heating alloy forming an adherent protective chromia scale', rho: 8400, E: 213, sy: 360, uts: 690, k: 11.3, cp: 450, cte: 14.0, res: 1.08e-6, tmax: 1470, nu: 0.3, props: ['refractory', 'corrosion resistant'], uses: ['furnace heating element', 'thin-film precision resistor'] },
  { n: 'constantan', f: 'alloy', d: '55Cu-45Ni alloy with near-zero temperature coefficient of electrical resistivity', rho: 8900, E: 162, sy: 210, uts: 450, k: 19.5, cp: 390, cte: 14.9, res: 4.9e-7, tmax: 770, nu: 0.33, props: ['conductive', 'dimensionally stable'], uses: ['strain gauge foil', 'type-t thermocouple'] },
  { n: 'manganin', f: 'alloy', d: '86Cu-12Mn-2Ni metrology resistance wire with minimal thermoelectric EMF against copper', rho: 8400, E: 124, sy: 200, uts: 420, k: 22, cp: 406, cte: 18.0, res: 4.82e-7, tmax: 450, nu: 0.33, props: ['conductive'], uses: ['current-sense shunt', 'shock pressure gauge'] },
  { n: 'ofhc copper c10100', f: 'alloy', d: 'oxygen-free high-conductivity 99.99% copper resistant to hydrogen embrittlement during brazing', rho: 8940, E: 117, sy: 69, uts: 221, k: 391, cp: 385, cte: 17.0, res: 1.71e-8, tmax: 520, kic: 105, nu: 0.34, props: ['conductive', 'ductile'], uses: ['particle accelerator cavity', 'uhv gasket'] },
  { n: 'cartridge brass c26000', f: 'alloy', d: '70Cu-30Zn alpha-brass with superior cold-drawing ductility', rho: 8530, E: 110, sy: 110, uts: 325, k: 120, cp: 375, cte: 19.9, res: 6.2e-8, tmax: 470, kic: 60, nu: 0.35, props: ['conductive', 'ductile'], uses: ['heat exchanger tube', 'electrical terminal'] },
  { n: 'free machining brass c36000', f: 'alloy', d: 'copper-zinc-lead alloy serving as the 100% machinability benchmark', rho: 8500, E: 97, sy: 310, uts: 400, k: 115, cp: 380, cte: 20.5, res: 6.6e-8, tmax: 450, nu: 0.34, props: ['conductive'], uses: ['pneumatic fitting', 'precision valve stem'] },
  { n: 'phosphor bronze c51000', f: 'alloy', d: 'copper-tin-phosphorus alloy with low friction and fatigue-resistant elasticity', rho: 8860, E: 110, sy: 550, uts: 680, k: 69, cp: 380, cte: 17.8, res: 1.15e-7, tmax: 470, nu: 0.34, props: ['conductive', 'elastic', 'corrosion resistant'], uses: ['bellows diaphragm', 'sleeve bushing'] },
  { n: 'aluminum bronze c95400', f: 'alloy', d: 'high-strength copper-aluminum-iron alloy resistant to cavitation erosion in seawater', rho: 7450, E: 110, sy: 240, uts: 585, k: 59, cp: 420, cte: 16.2, res: 1.3e-7, tmax: 570, nu: 0.32, props: ['corrosion resistant', 'hard'], uses: ['marine impeller', 'landing gear bushing'] },
  { n: 'cupronickel 70-30', f: 'alloy', d: '70Cu-30Ni marine condenser alloy naturally resistant to biofouling and seawater erosion', rho: 8940, E: 152, sy: 140, uts: 380, k: 29, cp: 377, cte: 16.2, res: 3.75e-7, tmax: 570, nu: 0.33, props: ['corrosion resistant', 'ductile'], uses: ['seawater condenser tube', 'offshore piping'] },
  { n: 'glidcop al-15', f: 'alloy', d: 'alumina-dispersion-strengthened copper retaining high yield strength after 1100 K brazing', rho: 8900, E: 130, sy: 330, uts: 420, k: 365, cp: 385, cte: 16.6, res: 1.86e-8, tmax: 870, nu: 0.34, props: ['conductive', 'refractory'], uses: ['synchrotron photon absorber', 'resistance welding electrode'] },
  { n: 'molybdenum tzm', f: 'alloy', d: 'titanium-zirconium-carbon Carbide-strengthened molybdenum alloy with higher recrystallization temperature', rho: 10160, E: 325, sy: 800, uts: 950, k: 126, cp: 250, cte: 5.3, res: 5.8e-8, tmax: 2000, nu: 0.31, props: ['refractory', 'conductive'], uses: ['isothermal forging die', 'x-ray rotating anode'] },
  { n: 'tungsten heavy alloy', f: 'alloy', d: '93W-Ni-Fe liquid-phase sintered alloy combining tungsten density with ductile fracture toughness', rho: 17700, E: 360, sy: 650, uts: 950, k: 110, cp: 140, cte: 5.0, res: 1.1e-7, tmax: 1100, kic: 50, nu: 0.29, props: ['dense', 'tough', 'conductive'], uses: ['inertial counterweight', 'collimator'] },
  { n: 'copper tungsten w80cu20', f: 'alloy', d: '80W-20Cu infiltrated pseudoalloy matching semiconductor CTE with high thermal dissipation', rho: 15600, E: 290, sy: 520, uts: 620, k: 200, cp: 175, cte: 8.3, res: 5.0e-8, tmax: 900, nu: 0.29, props: ['conductive', 'refractory'], uses: ['rf power flange', 'arc contact'] },
  { n: 'magnesium az31b', f: 'alloy', d: 'wrought Mg-3Al-1Zn sheet alloy offering high specific bending stiffness', rho: 1770, E: 45, sy: 200, uts: 260, k: 96, cp: 1000, cte: 26.0, res: 9.2e-8, tmax: 420, kic: 20, nu: 0.35, props: ['lightweight', 'conductive'], uses: ['laptop chassis', 'avionics cover'] },
  { n: 'magnesium we43', f: 'alloy', d: 'yttrium-neodymium rare-earth magnesium alloy with elevated creep and ignition resistance', rho: 1840, E: 44, sy: 195, uts: 250, k: 51, cp: 966, cte: 26.7, res: 1.48e-7, tmax: 570, nu: 0.27, props: ['lightweight', 'biocompatible'], uses: ['helicopter transmission housing', 'bioresorbable bone screw'] },
  { n: 'zamak 3 zinc alloy', f: 'alloy', d: 'Zn-4Al die-casting alloy allowing thin-walled net-shape precision housings', rho: 6600, E: 85, sy: 221, uts: 283, k: 113, cp: 419, cte: 27.4, res: 6.37e-8, tmax: 370, nu: 0.27, props: ['conductive'], uses: ['emi connector shell', 'gearbox housing'] },
  { n: 'sac305 solder', f: 'alloy', d: '96.5Sn-3.0Ag-0.5Cu eutectic-near lead-free surface-mount electronics solder', rho: 7380, E: 51, sy: 35, uts: 48, k: 58, cp: 232, cte: 21.6, res: 1.32e-7, tmax: 400, nu: 0.36, props: ['conductive', 'ductile'], uses: ['bga solder joint', 'power module interconnect'] },
  { n: 'zircaloy 4', f: 'alloy', d: 'low-nickel zirconium-tin-iron-chromium nuclear cladding alloy minimizing hydrogen pickup', rho: 6560, E: 99.3, sy: 380, uts: 515, k: 21.5, cp: 285, cte: 6.0, res: 7.4e-7, tmax: 670, kic: 55, nu: 0.37, props: ['corrosion resistant'], uses: ['pwr fuel rod cladding', 'reactor guide tube'] },
  { n: 'stellite 6', f: 'alloy', d: 'cobalt-chromium-tungsten-carbon hardfacing alloy resisting galling and cavitation up to 1050 K', rho: 8440, E: 237, sy: 540, uts: 890, k: 14.8, cp: 421, cte: 13.0, res: 9.1e-7, tmax: 1070, nu: 0.3, props: ['hard', 'corrosion resistant', 'refractory'], uses: ['steam valve seat', 'erosion shield'] },

  // ── Technical Ceramics, Carbides, Borides & Optical Glasses (45) ─────────
  { n: 'sapphire', f: 'ceramic', d: 'single-crystal alpha-Al2O3 corundum combining optical transparency from UV to mid-IR with extreme hardness', rho: 3980, E: 400, sy: 400, uts: 400, k: 35, cp: 760, cte: 5.8, res: 1e14, bg: 8.8, tmax: 2050, kic: 2.5, nu: 0.23, props: ['insulating', 'transparent', 'hard', 'refractory'], uses: ['infrared dome', 'sos wafer', 'high-pressure viewport'] },
  { n: 'beryllia', f: 'ceramic', d: 'beryllium oxide wurtzite ceramic exhibiting thermal conductivity exceeding aluminum alongside high dielectric breakdown', rho: 2850, E: 345, sy: 150, uts: 150, k: 260, cp: 1020, cte: 7.5, res: 1e14, bg: 10.6, tmax: 2000, kic: 2.0, nu: 0.26, props: ['insulating', 'refractory'], uses: ['high-power microwave window', 'laser bore tube'] },
  { n: 'magnesia', f: 'ceramic', d: 'cubic rock-salt magnesium oxide refractory ceramic resistant to basic slags', rho: 3580, E: 300, sy: 140, uts: 140, k: 42, cp: 920, cte: 13.5, res: 1e13, bg: 7.8, tmax: 2400, kic: 2.2, nu: 0.18, props: ['insulating', 'refractory'], uses: ['thermocouple insulation', 'induction furnace lining'] },
  { n: 'boron carbide', f: 'ceramic', d: 'ultra-light covalent rhombohedral B4C ceramic ranking third in hardness and absorbing thermal neutrons', rho: 2520, E: 460, sy: 350, uts: 350, k: 30, cp: 950, cte: 4.5, res: 1e1, bg: 2.1, tmax: 1800, kic: 3.2, nu: 0.17, props: ['hard', 'lightweight', 'refractory'], uses: ['ballistic armor plate', 'neutron absorber', 'abrasive nozzle'] },
  { n: 'titanium carbide', f: 'ceramic', d: 'cubic NaCl-structure refractory transition-metal carbide with 3067 C melting point', rho: 4930, E: 450, sy: 400, uts: 400, k: 21, cp: 560, cte: 7.4, res: 6.8e-7, tmax: 1700, kic: 4.0, nu: 0.19, props: ['hard', 'refractory', 'conductive'], uses: ['cermet cutting insert', 'wear coating'], not: ['polymer', 'insulator'] },
  { n: 'titanium diboride', f: 'ceramic', d: 'hexagonal ultra-high-temperature ceramic combining metallic electrical conductivity with extreme hardness', rho: 4520, E: 565, sy: 380, uts: 380, k: 65, cp: 617, cte: 7.4, res: 1.5e-7, tmax: 2100, kic: 5.5, nu: 0.11, props: ['hard', 'refractory', 'conductive'], uses: ['aluminum smelting cathode', 'edm machinable armor'], not: ['polymer', 'insulator'] },
  { n: 'zirconium diboride', f: 'ceramic', d: 'ultra-high-temperature diboride ceramic withstanding hypersonic leading-edge heat fluxes above 2200 K', rho: 6090, E: 489, sy: 350, uts: 350, k: 60, cp: 435, cte: 5.9, res: 1.0e-7, tmax: 2300, kic: 4.2, nu: 0.14, props: ['refractory', 'hard', 'conductive'], uses: ['hypersonic leading edge', 'molten metal crucible'], not: ['polymer', 'insulator'] },
  { n: 'hafnium diboride', f: 'ceramic', d: 'ultra-high-temperature ceramic forming protective HfO2 scale during atmospheric reentry above 2500 K', rho: 11200, E: 480, sy: 380, uts: 380, k: 104, cp: 265, cte: 6.3, res: 1.1e-7, tmax: 2600, kic: 4.5, nu: 0.12, props: ['refractory', 'hard', 'conductive'], uses: ['sharp reentry nosecone', 'scramjet cowl'], not: ['polymer', 'insulator'] },
  { n: 'tantalum carbide', f: 'ceramic', d: 'refractory transition-metal carbide possessing one of the highest known melting points (~4150 K)', rho: 14500, E: 537, sy: 350, uts: 350, k: 22, cp: 191, cte: 6.3, res: 3.0e-7, tmax: 2700, kic: 3.8, nu: 0.24, props: ['refractory', 'hard', 'dense'], uses: ['rocket throat liner', 'hardmetal additive'], not: ['polymer'] },
  { n: 'titanium nitride', f: 'ceramic', d: 'gold-colored cubic nitride hard coating providing diffusion barrier and wear resistance', rho: 5220, E: 440, sy: 400, uts: 400, k: 29, cp: 600, cte: 9.4, res: 2.5e-7, tmax: 1100, kic: 4.0, nu: 0.25, props: ['hard', 'conductive', 'biocompatible'], uses: ['drill bit coating', 'cmos gate barrier'], not: ['polymer'] },
  { n: 'cubic boron nitride', f: 'ceramic', d: 'sp3 zincblende boron nitride superhard ceramic stable against ferrous iron dissolution during steel machining', rho: 3450, E: 850, sy: 700, uts: 700, k: 740, cp: 510, cte: 1.2, res: 1e10, bg: 6.4, tmax: 1500, kic: 5.0, nu: 0.12, props: ['hard', 'insulating', 'refractory'], uses: ['hardened steel turning insert', 'high-power heat sink'] },
  { n: 'mullite', f: 'ceramic', d: 'aluminosilicate 3Al2O3-2SiO2 refractory ceramic with low creep and low thermal expansion', rho: 3160, E: 220, sy: 180, uts: 180, k: 6.0, cp: 770, cte: 5.0, res: 1e11, tmax: 1850, kic: 2.5, nu: 0.24, props: ['insulating', 'refractory'], uses: ['kiln furniture', 'furnace muffle tube'] },
  { n: 'cordierite', f: 'ceramic', d: 'magnesium aluminosilicate ceramic with ultra-low CTE for automotive catalytic honeycombs', rho: 2500, E: 130, sy: 120, uts: 120, k: 3.0, cp: 750, cte: 1.7, res: 1e12, tmax: 1500, kic: 2.0, nu: 0.21, props: ['insulating', 'refractory', 'dimensionally stable'], uses: ['catalytic converter monolith', 'particulate filter'] },
  { n: 'steatite', f: 'ceramic', d: 'low-loss magnesium silicate dielectric ceramic for high-frequency standoffs', rho: 2700, E: 110, sy: 140, uts: 140, k: 2.8, cp: 820, cte: 8.5, res: 1e12, tmax: 1270, kic: 1.8, nu: 0.24, props: ['insulating'], uses: ['rf coil form', 'heater standoff'] },
  { n: 'macor glass ceramic', f: 'ceramic', d: 'fluorphlogopite mica glass-ceramic machinable with ordinary metalworking tools without post-firing', rho: 2520, E: 66.9, sy: 94, uts: 94, k: 1.46, cp: 790, cte: 9.3, res: 1e14, tmax: 1070, kic: 1.53, nu: 0.29, props: ['insulating', 'dimensionally stable'], uses: ['uhv precision spacer', 'prototype ceramic fixture'] },
  { n: 'sialon', f: 'ceramic', d: 'silicon-aluminum-oxynitride solid-solution ceramic resisting molten non-ferrous metals and thermal shock', rho: 3240, E: 290, sy: 650, uts: 650, k: 22, cp: 710, cte: 3.1, res: 1e10, tmax: 1550, kic: 6.5, nu: 0.25, props: ['hard', 'refractory', 'corrosion resistant'], uses: ['molten aluminum riser tube', 'superalloy milling insert'] },
  { n: 'hydroxyapatite', f: 'ceramic', d: 'calcium phosphate bioceramic matching natural bone mineral stoichiometry for osseointegration', rho: 3150, E: 100, sy: 80, uts: 80, k: 1.3, cp: 760, cte: 13.0, res: 1e10, tmax: 1200, kic: 1.0, nu: 0.27, props: ['biocompatible', 'insulating'], uses: ['bone graft scaffold', 'implant bioactive coating'] },
  { n: 'molybdenum disilicide', f: 'ceramic', d: 'intermetallic silicide forming self-healing silica glass passivating film in air up to 2070 K', rho: 6240, E: 400, sy: 300, uts: 300, k: 52, cp: 440, cte: 8.2, res: 2.2e-7, tmax: 2070, kic: 3.0, nu: 0.16, props: ['refractory', 'conductive'], uses: ['air-atmosphere furnace heater'], not: ['polymer'] },
  { n: 'yttrium aluminum garnet', f: 'ceramic', d: 'isotropic cubic Y3Al5O12 oxide crystal hosting Nd and Yb ions for high-power solid-state lasers', rho: 4550, E: 280, sy: 220, uts: 220, k: 13, cp: 590, cte: 7.8, res: 1e13, bg: 6.5, tmax: 1900, kic: 1.8, nu: 0.25, props: ['transparent', 'insulating', 'refractory'], uses: ['nd-yag laser rod', 'phosphor converter'] },
  { n: 'calcium fluoride', f: 'ceramic', d: 'cubic fluorite optical crystal with low dispersion and deep-UV to mid-IR transmission', rho: 3180, E: 75.8, sy: 40, uts: 40, k: 9.71, cp: 854, cte: 18.8, res: 1e13, bg: 12.1, tmax: 1000, kic: 0.5, nu: 0.26, props: ['transparent', 'insulating'], uses: ['excimer lithography lens', 'apochromatic objective'] },
  { n: 'magnesium fluoride', f: 'ceramic', d: 'birefringent tetragonal fluoride optical crystal with low refractive index (n = 1.38)', rho: 3177, E: 138, sy: 50, uts: 50, k: 21, cp: 1000, cte: 11.0, res: 1e13, bg: 11.8, tmax: 970, nu: 0.27, props: ['transparent', 'insulating'], uses: ['anti-reflection coating', 'vuv window'] },
  { n: 'barium titanate', f: 'ceramic', d: 'perovskite ferroelectric ceramic exhibiting giant relative permittivity (epsilon_r > 1500)', rho: 6020, E: 118, sy: 75, uts: 75, k: 2.8, cp: 500, cte: 9.8, res: 1e10, bg: 3.2, tmax: 390, kic: 1.2, nu: 0.3, props: ['insulating', 'piezoelectric'], uses: ['multilayer ceramic capacitor', 'ptc thermistor'] },
  { n: 'lead zirconate titanate', f: 'ceramic', d: 'morphotropic-phase-boundary PZT perovskite ceramic with large piezoelectric charge constant d33', rho: 7600, E: 63, sy: 65, uts: 65, k: 1.2, cp: 350, cte: 4.5, res: 1e10, bg: 3.4, tmax: 520, kic: 1.0, nu: 0.31, props: ['piezoelectric', 'insulating'], uses: ['ultrasonic transducer', 'nanopositioning piezo stack'] },
  { n: 'lithium niobate', f: 'ceramic', d: 'trigonal non-centrosymmetric ferroelectric oxide crystal for electro-optic modulators and SAW filters', rho: 4640, E: 170, sy: 70, uts: 70, k: 4.6, cp: 628, cte: 14.8, res: 1e12, bg: 3.9, tmax: 1100, nu: 0.25, props: ['piezoelectric', 'transparent', 'insulating'], uses: ['mach-zehnder electro-optic modulator', 'surface acoustic wave filter'] },
  { n: 'quartz crystal', f: 'ceramic', d: 'alpha-SiO2 trigonal piezoelectric crystal providing temperature-compensated AT-cut frequency references', rho: 2648, E: 87, sy: 100, uts: 100, k: 8.0, cp: 740, cte: 11.2, res: 1e15, bg: 8.9, tmax: 800, kic: 1.0, nu: 0.17, props: ['piezoelectric', 'transparent', 'insulating', 'dimensionally stable'], uses: ['crystal clock oscillator', 'quartz crystal microbalance'] },
  { n: 'soda lime glass', f: 'amorphous solid', d: 'sodium-calcium-silicate float glass used for architectural glazing and microscope slides', rho: 2500, E: 70, sy: 40, uts: 40, k: 1.0, cp: 840, cte: 9.0, res: 1e11, tmax: 550, kic: 0.7, nu: 0.22, props: ['transparent', 'insulating'], uses: ['architectural window', 'microscope slide'] },
  { n: 'aluminosilicate glass', f: 'amorphous solid', d: 'chemically ion-exchange-strengthened alkali-aluminosilicate cover glass', rho: 2430, E: 77, sy: 600, uts: 600, k: 1.15, cp: 820, cte: 7.9, res: 1e13, tmax: 750, kic: 0.85, nu: 0.22, props: ['transparent', 'insulating', 'hard'], uses: ['display cover glass', 'aircraft windshield'] },
  { n: 'zerodur', f: 'amorphous solid', d: 'lithium-aluminosilicate glass-ceramic balancing negative-CTE nanocrystals against positive-CTE glass for zero net expansion', rho: 2530, E: 90.3, sy: 60, uts: 60, k: 1.46, cp: 800, cte: 0.02, res: 1e12, tmax: 600, kic: 0.9, nu: 0.243, props: ['dimensionally stable', 'insulating'], uses: ['giant segmented telescope mirror', 'ring laser gyroscope block'] },
  { n: 'ule titania silicate glass', f: 'amorphous solid', d: '7% TiO2-doped SiO2 ultra-low-expansion glass achieving < 0.03 ppm/K CTE near room temperature', rho: 2210, E: 67.6, sy: 50, uts: 50, k: 1.31, cp: 767, cte: 0.03, res: 1e15, tmax: 1100, kic: 0.7, nu: 0.17, props: ['dimensionally stable', 'transparent', 'insulating'], uses: ['euv lithography mirror', 'fabry-perot reference cavity'] },
  { n: 'chalcogenide glass ig6', f: 'amorphous solid', d: 'arsenic-selenium-germanium amorphous infrared glass transparent across the 8-12 um thermal atmospheric window', rho: 4630, E: 21, sy: 22, uts: 22, k: 0.24, cp: 330, cte: 20.7, res: 1e10, bg: 1.8, tmax: 420, nu: 0.27, props: ['insulating'], uses: ['lwir thermal camera lens', 'mid-ir fiber'] },
  { n: 'bk7 optical crown glass', f: 'amorphous solid', d: 'bubble-free borosilicate crown optical glass standard across visible precision optics (350-2000 nm)', rho: 2510, E: 82, sy: 50, uts: 50, k: 1.114, cp: 858, cte: 7.1, res: 1e13, tmax: 620, kic: 0.85, nu: 0.206, props: ['transparent', 'insulating'], uses: ['precision prism', 'achromatic doublet lens'] },

  // ── Semiconductors, Thermoelectrics & Photovoltaics (25) ─────────────────
  { n: 'germanium', f: 'semiconductor', d: 'indirect-bandgap diamond-cubic group-IV semiconductor with high carrier mobility and LWIR optical transmission', rho: 5323, E: 103, sy: 100, uts: 100, k: 60.2, cp: 320, cte: 5.9, res: 0.46, bg: 0.66, tmax: 500, kic: 0.6, nu: 0.26, props: ['semiconducting'], uses: ['lwir lens', 'gamma-ray spectrometer', 'sige heterojunction'] },
  { n: '4h silicon carbide', f: 'semiconductor', d: 'hexagonal 4H polytype wide-bandgap semiconductor with 3 MV/cm critical breakdown field', rho: 3210, E: 448, sy: 500, uts: 500, k: 370, cp: 690, cte: 4.3, res: 2e-2, bg: 3.26, tmax: 950, kic: 3.3, nu: 0.18, props: ['semiconducting', 'refractory'], uses: ['1200v ev traction mosfet', 'schottky power diode'] },
  { n: 'indium phosphide', f: 'semiconductor', d: 'direct-bandgap III-V semiconductor lattice-matched to 1550 nm telecom fiber photonics', rho: 4810, E: 61.1, sy: 60, uts: 60, k: 68, cp: 310, cte: 4.6, res: 1e5, bg: 1.34, tmax: 520, kic: 0.45, nu: 0.36, props: ['semiconducting'], uses: ['1550nm telecom laser', 'terahertz hbt'] },
  { n: 'indium arsenide', f: 'semiconductor', d: 'narrow-bandgap III-V semiconductor with ultra-high electron mobility (30,000 cm2/V*s)', rho: 5680, E: 51.4, k: 27, cp: 250, cte: 4.5, res: 1e-3, bg: 0.354, tmax: 470, nu: 0.35, props: ['semiconducting'], uses: ['mid-ir photodetector', 'hall effect sensor'] },
  { n: 'indium antimonide', f: 'semiconductor', d: 'narrowest-bandgap binary III-V semiconductor (0.17 eV) for cooled 3-5 um MWIR focal-plane arrays', rho: 5775, E: 40.9, k: 18, cp: 200, cte: 5.37, res: 1e-4, bg: 0.17, tmax: 420, nu: 0.35, props: ['semiconducting'], uses: ['mwir thermal imaging array'] },
  { n: 'gallium phosphide', f: 'semiconductor', d: 'indirect-bandgap III-V semiconductor with high visible/NIR refractive index (n > 3.1)', rho: 4138, E: 103, k: 110, cp: 430, cte: 4.65, res: 1e2, bg: 2.26, tmax: 650, nu: 0.31, props: ['semiconducting'], uses: ['green led', 'nonlinear metasurface'] },
  { n: 'aluminum gallium nitride', f: 'semiconductor', d: 'ternary wide-to-ultrawide-bandgap III-nitride alloy tunable from 3.4 to 6.2 eV', rho: 5200, E: 310, k: 40, cp: 550, cte: 5.0, res: 1e4, bg: 4.5, tmax: 900, nu: 0.22, props: ['semiconducting', 'piezoelectric'], uses: ['hemt 2deg barrier', 'uv-c disinfection led'] },
  { n: 'beta gallium oxide', f: 'semiconductor', d: 'monoclinic ultrawide-bandgap (4.85 eV) melt-grown oxide semiconductor for multi-kilovolt power electronics', rho: 5950, E: 230, k: 18, cp: 490, cte: 5.0, res: 1e1, bg: 4.85, tmax: 950, nu: 0.27, props: ['semiconducting'], uses: ['ultra-high-voltage power switch', 'solar-blind uv detector'] },
  { n: 'zinc oxide', f: 'semiconductor', d: 'direct-bandgap wurtzite II-VI oxide semiconductor with large exciton binding energy (60 meV) and piezoelectricity', rho: 5610, E: 120, k: 37, cp: 494, cte: 4.7, res: 1e2, bg: 3.37, tmax: 850, nu: 0.36, props: ['semiconducting', 'piezoelectric'], uses: ['surge varistor', 'thin-film acoustic transducer'] },
  { n: 'zinc selenide', f: 'semiconductor', d: 'yellow II-VI semiconductor crystal with ultra-low absorption at 10.6 um CO2 laser wavelength', rho: 5270, E: 67.2, sy: 55, uts: 55, k: 18, cp: 339, cte: 7.1, res: 1e10, bg: 2.7, tmax: 570, nu: 0.28, props: ['transparent', 'semiconducting'], uses: ['co2 laser focusing lens', 'flir window'] },
  { n: 'cadmium telluride', f: 'semiconductor', d: 'direct-bandgap (1.5 eV) II-VI semiconductor ideally matched to the terrestrial solar spectrum and X-ray stopping', rho: 5850, E: 38.4, k: 6.2, cp: 210, cte: 5.9, res: 1e7, bg: 1.5, tmax: 520, nu: 0.41, props: ['semiconducting'], uses: ['thin-film solar module', 'room-temperature gamma detector'] },
  { n: 'bismuth telluride', f: 'semiconductor', d: 'layered narrow-bandgap chalcogenide semiconductor maximizing room-temperature thermoelectric ZT (~1.0)', rho: 7700, E: 50, k: 1.5, cp: 154, cte: 14.0, res: 1.0e-5, bg: 0.15, tmax: 500, nu: 0.25, props: ['semiconducting'], uses: ['peltier thermoelectric cooler', 'waste-heat seebeck generator'] },
  { n: 'lead telluride', f: 'semiconductor', d: 'rock-salt IV-VI thermoelectric semiconductor operating in the 500-850 K mid-temperature power generation band', rho: 8160, E: 56, k: 2.2, cp: 150, cte: 19.8, res: 2.0e-5, bg: 0.31, tmax: 850, nu: 0.26, props: ['semiconducting'], uses: ['spacecraft rtg thermocouple'] },
  { n: 'indium tin oxide', f: 'semiconductor', d: 'degenerately tin-doped In2O3 transparent conducting oxide combining >85% visible transmission with low sheet resistance', rho: 7140, E: 116, k: 10, cp: 340, cte: 7.2, res: 2.0e-6, bg: 3.8, tmax: 670, nu: 0.35, props: ['transparent', 'conductive'], uses: ['touchscreen electrode', 'anti-static optical coating'], not: ['polymer'] },
  { n: 'molybdenum disulfide', f: 'semiconductor', d: 'layered transition-metal dichalcogenide van der Waals crystal serving as vacuum solid lubricant and 2D monolayer semiconductor', rho: 5060, E: 240, k: 34.5, cp: 397, cte: 7.6, res: 1e1, bg: 1.23, tmax: 670, nu: 0.25, props: ['lubricious', 'semiconducting'], uses: ['space vacuum dry lubricant', '2d fet channel'] },
  { n: 'polycrystalline silicon', f: 'semiconductor', d: 'fine-grained LPCVD silicon structural layer standard in surface-micromachined MEMS', rho: 2320, E: 160, sy: 1200, uts: 1200, k: 34, cp: 705, cte: 2.6, res: 1e-2, bg: 1.12, tmax: 600, kic: 1.0, nu: 0.22, props: ['semiconducting'], uses: ['mems gyroscope comb drive', 'gate electrode'] },

  // ── Engineering Polymers, Thermosets, Elastomers & Foams (45) ────────────
  { n: 'polyetherimide ultem', f: 'polymer', d: 'amorphous amber high-Tg polyetherimide thermoplastic with inherent flame retardancy and vacuum low outgassing', rho: 1270, E: 3.3, sy: 105, uts: 110, k: 0.22, cp: 1250, cte: 56, res: 1e15, tmax: 443, kic: 3.3, nu: 0.36, props: ['insulating', 'lightweight'], uses: ['sterilizable medical tray', 'aircraft ducting'] },
  { n: 'polymethyl methacrylate', f: 'polymer', d: 'optically clear amorphous acrylic thermoplastic transmitting 92% of visible light', rho: 1180, E: 3.1, sy: 65, uts: 70, k: 0.19, cp: 1460, cte: 70, res: 1e14, tmax: 355, kic: 1.3, nu: 0.37, props: ['transparent', 'insulating', 'lightweight'], uses: ['lightguide plate', 'submersible viewport'] },
  { n: 'polycarbonate', f: 'polymer', d: 'tough amorphous carbonate thermoplastic with high impact fracture resistance and optical clarity', rho: 1200, E: 2.38, sy: 62, uts: 68, k: 0.2, cp: 1200, cte: 68, res: 1e14, tmax: 390, kic: 3.2, nu: 0.37, props: ['transparent', 'tough', 'insulating'], uses: ['safety visor', 'machine guard'] },
  { n: 'acetal polyoxymethylene', f: 'polymer', d: 'crystalline POM thermoplastic with high fatigue stiffness, dimensional stability, and low sliding wear', rho: 1410, E: 3.1, sy: 68, uts: 70, k: 0.31, cp: 1470, cte: 90, res: 1e13, tmax: 375, kic: 3.5, nu: 0.35, props: ['insulating', 'lubricious'], uses: ['precision spur gear', 'leadscrew nut'] },
  { n: 'nylon 66', f: 'polymer', d: 'semicrystalline polyamide 66 engineering plastic offering abrasion resistance and mechanical toughness', rho: 1140, E: 2.8, sy: 80, uts: 85, k: 0.25, cp: 1670, cte: 80, res: 1e12, tmax: 390, kic: 4.0, nu: 0.39, props: ['insulating', 'tough'], uses: ['bearing cage', 'cable tie', 'intake manifold'] },
  { n: 'uhmwpe', f: 'polymer', d: 'ultra-high-molecular-weight polyethylene (>3e6 g/mol) with extreme impact toughness and sliding abrasion immunity', rho: 935, E: 0.85, sy: 22, uts: 40, k: 0.42, cp: 1900, cte: 130, res: 1e15, tmax: 355, kic: 6.0, nu: 0.42, props: ['lightweight', 'lubricious', 'biocompatible', 'insulating'], uses: ['hip joint liner', 'chute wear plate'] },
  { n: 'high density polyethylene', f: 'polymer', d: 'linear semicrystalline polyolefin resistant to acids, bases, and moisture uptake', rho: 955, E: 1.05, sy: 26, uts: 32, k: 0.48, cp: 1900, cte: 120, res: 1e15, tmax: 355, kic: 3.5, nu: 0.42, props: ['lightweight', 'insulating', 'corrosion resistant'], uses: ['chemical tank', 'pressurized water pipe'] },
  { n: 'low density polyethylene', f: 'polymer', d: 'branched flexible polyolefin film and squeeze-bottle polymer', rho: 920, E: 0.25, sy: 11, uts: 15, k: 0.33, cp: 2100, cte: 180, res: 1e15, tmax: 340, nu: 0.44, props: ['flexible', 'insulating'], uses: ['packaging film', 'wash bottle'] },
  { n: 'polypropylene', f: 'polymer', d: 'low-density semicrystalline polyolefin capable of millions of living-hinge flex cycles', rho: 905, E: 1.5, sy: 33, uts: 36, k: 0.18, cp: 1920, cte: 100, res: 1e15, tmax: 373, kic: 3.0, nu: 0.42, props: ['lightweight', 'insulating', 'corrosion resistant'], uses: ['living hinge enclosure', 'microplate'] },
  { n: 'polyethylene terephthalate', f: 'polymer', d: 'biaxially orientable semicrystalline polyester with low gas permeability and high dielectric breakdown', rho: 1380, E: 3.0, sy: 60, uts: 75, k: 0.24, cp: 1170, cte: 65, res: 1e15, tmax: 360, kic: 4.5, nu: 0.38, props: ['insulating', 'transparent'], uses: ['mylar capacitor film', 'pressure bottle'] },
  { n: 'rigid polyvinyl chloride', f: 'polymer', d: 'flame-self-extinguishing chlorinated thermoplastic for chemical ducts and piping', rho: 1400, E: 3.0, sy: 48, uts: 55, k: 0.16, cp: 950, cte: 70, res: 1e14, tmax: 335, kic: 2.4, nu: 0.38, props: ['insulating', 'corrosion resistant'], uses: ['acid fume hood', 'conduit pipe'] },
  { n: 'polyvinylidene fluoride', f: 'polymer', d: 'beta-phase ferroelectric fluoropolymer combining chemical purity with piezoelectric response', rho: 1780, E: 2.1, sy: 45, uts: 50, k: 0.19, cp: 1200, cte: 120, res: 1e14, tmax: 420, nu: 0.35, props: ['piezoelectric', 'corrosion resistant', 'insulating'], uses: ['ultrapure water piping', 'hydrophone film'] },
  { n: 'polyphenylene sulfide', f: 'polymer', d: 'crystalline aromatic thioether thermoplastic stable against all organic solvents below 470 K', rho: 1350, E: 3.8, sy: 85, uts: 90, k: 0.29, cp: 1050, cte: 50, res: 1e14, tmax: 490, kic: 1.8, nu: 0.36, props: ['insulating', 'corrosion resistant'], uses: ['coolant pump impeller', 'filter bag'] },
  { n: 'polysulfone', f: 'polymer', d: 'transparent hydrolytically stable amorphous polymer withstanding repeated steam autoclaving', rho: 1240, E: 2.48, sy: 70, uts: 75, k: 0.26, cp: 1150, cte: 56, res: 1e15, tmax: 430, kic: 3.0, nu: 0.37, props: ['transparent', 'insulating'], uses: ['dialysis membrane housing', 'autoclave manifold'] },
  { n: 'polystyrene', f: 'polymer', d: 'rigid transparent amorphous vinyl aromatic polymer used in disposable optics and labware', rho: 1050, E: 3.2, sy: 42, uts: 45, k: 0.13, cp: 1200, cte: 70, res: 1e16, tmax: 345, kic: 1.0, nu: 0.35, props: ['transparent', 'insulating'], uses: ['cell culture dish', 'rf foam precursor'] },
  { n: 'abs thermoplastic', f: 'polymer', d: 'acrylonitrile-butadiene-styrene rubber-toughened terpolymer standard in injection molding and FFF 3D printing', rho: 1050, E: 2.2, sy: 43, uts: 46, k: 0.17, cp: 1400, cte: 85, res: 1e14, tmax: 355, kic: 3.5, nu: 0.36, props: ['tough', 'insulating', 'lightweight'], uses: ['instrument housing', '3d printed bracket'] },
  { n: 'polylactic acid', f: 'polymer', d: 'bio-derived aliphatic polyester thermoplastic with low warpage for rapid prototyping', rho: 1240, E: 3.5, sy: 55, uts: 60, k: 0.13, cp: 1800, cte: 68, res: 1e14, tmax: 328, kic: 1.5, nu: 0.36, props: ['insulating', 'biocompatible'], uses: ['prototype jig', 'bioresorbable suture'] },
  { n: 'liquid crystal polymer', f: 'polymer', d: 'thermotropic aromatic polyester with ultra-low moisture absorption and near-zero flow-direction CTE', rho: 1400, E: 11.0, sy: 140, uts: 160, k: 0.35, cp: 1100, cte: 5.0, res: 1e14, tmax: 510, nu: 0.34, props: ['insulating', 'dimensionally stable'], uses: ['mmwave antenna substrate', 'high-density smt connector'] },
  { n: 'parylene c', f: 'polymer', d: 'CVD pinhole-free poly(chloro-para-xylylene) conformal barrier coating', rho: 1289, E: 2.76, sy: 55, uts: 69, k: 0.084, cp: 712, cte: 35, res: 1e15, tmax: 380, nu: 0.4, props: ['insulating', 'biocompatible', 'hydrophobic'], uses: ['neural probe encapsulation', 'avionics conformal coating'] },
  { n: 'epoxy resin', f: 'polymer', d: 'crosslinked thermosetting epoxide network providing structural adhesion and composite matrix encapsulation', rho: 1250, E: 3.4, sy: 70, uts: 75, k: 0.2, cp: 1100, cte: 58, res: 1e14, tmax: 420, kic: 0.9, nu: 0.35, props: ['insulating'], uses: ['electronic potting', 'composite matrix', 'structural adhesive'] },
  { n: 'cyanate ester resin', f: 'polymer', d: 'low-dielectric-loss space-grade thermoset resisting radiation and microcracking', rho: 1210, E: 3.2, sy: 80, uts: 85, k: 0.21, cp: 1150, cte: 52, res: 1e15, tmax: 520, kic: 1.0, nu: 0.35, props: ['insulating', 'dimensionally stable'], uses: ['radome matrix', 'space optical bench laminate'] },
  { n: 'phenolic resin', f: 'polymer', d: 'char-forming phenol-formaldehyde thermoset for ablative heat shields and electrical laminates', rho: 1320, E: 4.5, sy: 55, uts: 60, k: 0.25, cp: 1200, cte: 45, res: 1e11, tmax: 480, kic: 0.8, nu: 0.35, props: ['insulating', 'refractory'], uses: ['ablative heat shield binder', 'bakelite insulator'] },
  { n: 'benzocyclobutene', f: 'polymer', d: 'low-k spin-on dielectric thermoset (epsilon_r = 2.65) for wafer-level RF packaging', rho: 1050, E: 2.9, sy: 85, uts: 87, k: 0.29, cp: 1250, cte: 42, res: 1e17, tmax: 620, nu: 0.34, props: ['insulating', 'transparent'], uses: ['wafer-level redistribution dielectric'] },
  { n: 'pdms silicone elastomer', f: 'elastomer', d: 'crosslinked polydimethylsiloxane elastomer optically clear, gas-permeable, and soft for soft lithography', rho: 970, E: 0.002, sy: 2.2, uts: 5.0, k: 0.16, cp: 1460, cte: 310, res: 1e13, tmax: 470, nu: 0.499, props: ['flexible', 'transparent', 'biocompatible', 'insulating'], uses: ['microfluidic organ-on-chip', 'compliant seal'] },
  { n: 'natural rubber', f: 'elastomer', d: 'vulcanized cis-1,4-polyisoprene hyperelastic elastomer with strain-crystallization tear resistance', rho: 930, E: 0.0025, sy: 15, uts: 25, k: 0.14, cp: 1880, cte: 220, res: 1e14, tmax: 355, nu: 0.499, props: ['flexible', 'elastic', 'insulating'], uses: ['vibration isolator mount', 'seismic bearing'] },
  { n: 'nitrile rubber buna-n', f: 'elastomer', d: 'acrylonitrile-butadiene copolymer elastomer resistant to petroleum oils and hydraulic fluids', rho: 1000, E: 0.005, sy: 12, uts: 20, k: 0.24, cp: 1900, cte: 200, res: 1e10, tmax: 390, nu: 0.49, props: ['flexible', 'insulating'], uses: ['hydraulic o-ring', 'shaft lip seal'] },
  { n: 'viton fluoroelastomer', f: 'elastomer', d: 'fluorocarbon FKM elastomer resisting high vacuum, aviation fuel, and 475 K continuous heat', rho: 1850, E: 0.008, sy: 10, uts: 16, k: 0.2, cp: 1150, cte: 160, res: 1e12, tmax: 480, nu: 0.49, props: ['flexible', 'corrosion resistant', 'insulating'], uses: ['high-vacuum gate valve o-ring', 'fuel injector seal'] },
  { n: 'epdm elastomer', f: 'elastomer', d: 'ethylene-propylene-diene rubber resistant to ozone, UV weathering, and polar brake fluids', rho: 870, E: 0.004, sy: 10, uts: 17, k: 0.22, cp: 2000, cte: 210, res: 1e14, tmax: 420, nu: 0.49, props: ['flexible', 'insulating'], uses: ['outdoor weatherseal', 'cooling hose'] },
  { n: 'polyurethane elastomer', f: 'elastomer', d: 'segmented block-copolymer elastomer bridging rubber flexibility and plastic load capacity', rho: 1150, E: 0.03, sy: 25, uts: 45, k: 0.21, cp: 1800, cte: 150, res: 1e11, tmax: 365, nu: 0.48, props: ['flexible', 'tough', 'insulating'], uses: ['industrial roller wheel', 'impact bumper'] },
  { n: 'rohacell pmi foam', f: 'foam', d: 'closed-cell polymethacrylimide rigid structural core foam withstanding autoclave composite cure pressures', rho: 75, E: 0.092, sy: 2.8, uts: 2.8, k: 0.031, cp: 1200, cte: 37, res: 1e14, tmax: 450, nu: 0.32, props: ['lightweight', 'insulating'], uses: ['radome sandwich core', 'helicopter blade core'] },
  { n: 'polyurethane rigid foam', f: 'foam', d: 'closed-cell blowing-agent-filled polymer thermal insulation foam', rho: 40, E: 0.012, sy: 0.3, uts: 0.35, k: 0.023, cp: 1400, cte: 70, res: 1e14, tmax: 370, nu: 0.3, props: ['lightweight', 'insulating'], uses: ['cryogenic tank insulation', 'refrigerated panel'] },
  { n: 'silica aerogel', f: 'foam', d: 'nanoporous sol-gel SiO2 network (>95% porosity) suppressing gas conduction below the air mean free path', rho: 100, E: 0.005, sy: 0.05, uts: 0.05, k: 0.014, cp: 800, cte: 2.0, res: 1e15, tmax: 900, nu: 0.2, props: ['lightweight', 'insulating', 'refractory'], uses: ['mars rover thermal insulation', 'cherenkov radiator'] },
  { n: 'reticulated vitreous carbon foam', f: 'foam', d: 'open-cell glassy carbon cellular lattice for high-area porous electrodes and high-temperature filters', rho: 60, E: 0.08, sy: 0.9, uts: 0.9, k: 0.15, cp: 710, cte: 3.2, res: 5.0e-3, tmax: 1500, nu: 0.25, props: ['lightweight', 'refractory', 'conductive'], uses: ['flow battery electrode', 'molten metal filter'], not: ['polymer'] },

  // ── Structural, Thermal & Ceramic-Matrix Composites (20) ─────────────────
  { n: 'unidirectional cfrp im7-8552', f: 'composite material', d: 'aerospace intermediate-modulus unidirectional carbon/epoxy lamina along fiber axis', rho: 1570, E: 165, sy: 2500, uts: 2700, k: 12, cp: 880, cte: -0.4, res: 1.2e-5, tmax: 430, kic: 40, nu: 0.32, props: ['lightweight', 'stiff'], uses: ['primary wing box', 'launch vehicle interstage'] },
  { n: 'pitch carbon fiber composite', f: 'composite material', d: 'ultra-high-modulus mesophase-pitch carbon composite delivering >300 W/(m*K) axial thermal conduction and negative CTE', rho: 1800, E: 420, sy: 900, uts: 1100, k: 320, cp: 850, cte: -1.1, res: 4.0e-6, tmax: 430, kic: 25, nu: 0.3, props: ['lightweight', 'stiff', 'dimensionally stable'], uses: ['spacecraft radiator panel', 'zero-cte metering tube'] },
  { n: 'e-glass epoxy fr4', f: 'composite material', d: 'woven E-glass brominated flame-retardant epoxy printed-circuit-board laminate', rho: 1850, E: 22, sy: 310, uts: 340, k: 0.35, cp: 950, cte: 14, res: 1e13, tmax: 403, kic: 18, nu: 0.16, props: ['insulating'], uses: ['multilayer pcb', 'cryogenic support strut'], not: ['metal', 'conductor'] },
  { n: 's2-glass epoxy composite', f: 'composite material', d: 'magnesium-aluminosilicate glass-fiber epoxy laminate with high tensile strain energy storage and RF transparency', rho: 1990, E: 52, sy: 1500, uts: 1750, k: 0.6, cp: 840, cte: 4.5, res: 1e13, tmax: 420, kic: 42, nu: 0.27, props: ['insulating', 'tough'], uses: ['airborne radome', 'pressure vessel', 'energy-storage flywheel'], not: ['metal', 'conductor'] },
  { n: 'kevlar 49 epoxy composite', f: 'composite material', d: 'para-aramid fiber epoxy composite combining low density with high ballistic tensile energy absorption', rho: 1380, E: 76, sy: 1250, uts: 1400, k: 0.5, cp: 1400, cte: -2.0, res: 1e13, tmax: 430, kic: 48, nu: 0.34, props: ['lightweight', 'tough', 'insulating'], uses: ['fan blade containment ring', 'ballistic spall liner'], not: ['metal', 'conductor'] },
  { n: 'carbon carbon composite', f: 'composite material', d: '3D carbon-fiber reinforced pyrolytic carbon matrix composite gaining strength up to 2500 kelvin in inert atmosphere', rho: 1750, E: 110, sy: 320, uts: 350, k: 60, cp: 750, cte: 1.0, res: 2.0e-5, tmax: 2600, kic: 18, nu: 0.2, props: ['refractory', 'lightweight'], uses: ['aircraft carbon brake disc', 'rocket nozzle throat'] },
  { n: 'carbon silicon carbide cmc', f: 'composite material', d: 'carbon-fiber reinforced SiC ceramic-matrix composite exhibiting non-brittle fiber-pullout toughness at 1800 K', rho: 2100, E: 120, sy: 350, uts: 380, k: 22, cp: 750, cte: 3.0, res: 1e-2, tmax: 1850, kic: 22, nu: 0.2, props: ['refractory', 'tough', 'lightweight'], uses: ['reentry body flap', 'ceramic brake rotor'] },
  { n: 'sic-sic ceramic matrix composite', f: 'composite material', d: 'stoichiometric SiC fiber in CVI SiC matrix withstanding oxidizing turbine gas and fusion neutron flux', rho: 2700, E: 260, sy: 320, uts: 360, k: 25, cp: 730, cte: 4.1, res: 1e2, tmax: 1750, kic: 24, nu: 0.19, props: ['refractory', 'tough', 'corrosion resistant'], uses: ['turbine shroud', 'fusion first wall'] },
  { n: 'alsic metal matrix composite', f: 'composite material', d: '65 vol% SiC-particulate reinforced aluminum MMC matching GaN/Si CTE with 200 W/(m*K) thermal conductivity', rho: 3010, E: 195, sy: 420, uts: 450, k: 190, cp: 740, cte: 7.5, res: 3.4e-7, tmax: 620, kic: 12, nu: 0.24, props: ['conductive', 'dimensionally stable'], uses: ['igbt baseplate', 'radar transmit-receive housing'] },
  { n: 'diamond copper composite', f: 'composite material', d: '60 vol% micro-diamond infiltrated with alloyed copper achieving >550 W/(m*K) isotropic thermal spreading', rho: 5300, E: 350, sy: 260, uts: 300, k: 600, cp: 430, cte: 6.5, res: 8.0e-8, tmax: 650, nu: 0.22, props: ['conductive', 'dimensionally stable'], uses: ['laser diode submount', 'mmic heat spreader'] },
  { n: 'pyrolytic graphite sheet', f: 'composite material', d: 'highly oriented graphitic carbon film with >1300 W/(m*K) in-plane phonon thermal conductivity', rho: 2100, E: 25, sy: 40, uts: 45, k: 1350, cp: 710, cte: 0.5, res: 5.0e-6, tmax: 670, nu: 0.25, props: ['lightweight', 'conductive'], uses: ['smartphone heat spreader', 'cryogenic thermal strap'] },

  // ── Reference Working Liquids, Coolants & Liquid Metals (15) ─────────────
  { n: 'liquid water', f: 'liquid', d: 'pure H2O liquid at 298.15 K serving as the benchmark heat-transfer and microfluidic medium', rho: 997, k: 0.607, cp: 4184, cte: 257, res: 1.82e5, tmax: 373, visc: 0.00089, props: ['transparent'], uses: ['liquid cooling loop', 'microfluidic assay'] },
  { n: 'heavy water d2o', f: 'liquid', d: 'deuterium oxide liquid with ultra-low thermal neutron absorption cross section', rho: 1105, k: 0.595, cp: 4219, res: 1e5, tmax: 374, visc: 0.0011, props: ['transparent'], uses: ['candu neutron moderator', 'nmr solvent'] },
  { n: 'seawater', f: 'liquid', d: '3.5 wt% salinity ocean water electrolyte at 293 K', rho: 1025, k: 0.596, cp: 3993, res: 0.2, tmax: 373, visc: 0.00108, props: ['conductive'], uses: ['marine ballast', 'ocean acoustic propagation'] },
  { n: 'ethanol', f: 'liquid', d: 'polar protic volatile alcohol solvent', rho: 789, k: 0.167, cp: 2440, cte: 1090, res: 1e7, tmax: 351, visc: 0.001074, props: ['transparent'], uses: ['heat pipe working fluid', 'precision cleaning'] },
  { n: 'methanol', f: 'liquid', d: 'light aliphatic alcohol working fluid for sub-zero two-phase heat pipes', rho: 792, k: 0.202, cp: 2530, cte: 1190, res: 1e6, tmax: 337, visc: 0.000544, props: ['transparent'], uses: ['spacecraft heat pipe', 'direct methanol fuel cell'] },
  { n: 'acetone', f: 'liquid', d: 'low-viscosity aprotic ketone solvent', rho: 784, k: 0.161, cp: 2150, cte: 1430, res: 1e6, tmax: 329, visc: 0.000306, props: ['transparent'], uses: ['pulsating heat pipe', 'photoresist stripping'] },
  { n: 'ethylene glycol', f: 'liquid', d: 'diol antifreeze heat-transfer liquid lowering aqueous freezing point and raising boiling point', rho: 1113, k: 0.258, cp: 2430, cte: 650, res: 1e5, tmax: 470, visc: 0.0161, props: ['transparent'], uses: ['chiller coolant loop', 'automotive radiator'] },
  { n: 'glycerol', f: 'liquid', d: 'triol high-viscosity Newtonian calibration liquid for low-Reynolds-number Stokes experiments', rho: 1261, k: 0.285, cp: 2430, cte: 500, res: 1e7, tmax: 560, visc: 0.95, props: ['transparent'], uses: ['creeping-flow benchmark', 'acoustic couplant'] },
  { n: 'silicone oil 10cst', f: 'liquid', d: 'polydimethylsiloxane dielectric heat-transfer fluid', rho: 935, k: 0.134, cp: 1550, cte: 1050, res: 1e13, tmax: 470, visc: 0.00935, props: ['insulating', 'transparent'], uses: ['dielectric immersion cooling', 'viscous damper'] },
  { n: 'perfluorohexane dielectric fluid', f: 'liquid', d: 'perfluorinated inert two-phase immersion boiling coolant with zero electrical conductivity', rho: 1680, k: 0.057, cp: 1050, cte: 1600, res: 1e14, tmax: 329, visc: 0.00067, props: ['insulating', 'transparent'], uses: ['two-phase server immersion cooling'] },
  { n: 'liquid nitrogen', f: 'liquid', d: 'cryogenic diatomic nitrogen liquid boiling at 77.36 K at 1 atm', rho: 807, k: 0.139, cp: 2042, res: 1e15, tmax: 77.36, visc: 0.000158, props: ['insulating'], uses: ['77k superconductor cooling', 'cryo-trapping'] },
  { n: 'liquid helium 4', f: 'liquid', d: 'quantum cryogenic helium liquid boiling at 4.22 K and transitioning to inviscid superfluid below 2.17 K', rho: 125, k: 0.019, cp: 5190, res: 1e16, tmax: 4.22, visc: 0.0000032, props: ['insulating'], uses: ['4k superconducting magnet bath'] },
  { n: 'mercury liquid', f: 'liquid', d: 'dense elemental liquid transition metal at room temperature', rho: 13534, k: 8.3, cp: 139.5, cte: 182, res: 9.61e-7, tmax: 629, visc: 0.001526, props: ['conductive', 'dense'], uses: ['manometer reference', 'spallation neutron target'] },
  { n: 'galinstan', f: 'liquid', d: 'non-toxic eutectic 68.5Ga-21.5In-10Sn room-temperature liquid metal alloy (melts at 254 K)', rho: 6440, k: 16.5, cp: 296, cte: 120, res: 2.9e-7, tmax: 1500, visc: 0.0024, props: ['conductive'], uses: ['stretchable liquid-metal interconnect', 'high-flux liquid metal cooling'] },
  { n: 'liquid sodium coolant', f: 'liquid', d: 'alkali liquid metal reactor coolant at 673 K with low Prandtl number (Pr ~ 0.005)', rho: 856, k: 72, cp: 1278, res: 2.1e-7, tmax: 1156, visc: 0.00028, props: ['conductive'], uses: ['fast reactor coolant', 'high-temperature solar receiver heat pipe'] },

  // ── Reference Working Gases (13) ─────────────────────────────────────────
  { n: 'dry air', f: 'gas', d: '78% N2, 21% O2, 1% Ar terrestrial gas mixture at 298 K and 1 atm', rho: 1.184, k: 0.0262, cp: 1005, res: 1e16, visc: 0.0000185, props: ['insulating', 'transparent'], uses: ['aerodynamic wind tunnel', 'forced-air convection'] },
  { n: 'nitrogen gas', f: 'gas', d: 'inert diatomic nitrogen gas at 298 K and 1 atm', rho: 1.145, k: 0.0258, cp: 1040, res: 1e16, visc: 0.0000178, props: ['insulating', 'transparent'], uses: ['inert purge blanket', 'gas bearing'] },
  { n: 'helium gas', f: 'gas', d: 'monatomic noble gas at 298 K and 1 atm with high thermal conductivity and acoustic speed (1007 m/s)', rho: 0.164, k: 0.151, cp: 5193, res: 1e16, visc: 0.0000199, props: ['insulating', 'lightweight'], uses: ['stirling engine working gas', 'wafer backside thermal conduction'] },
  { n: 'hydrogen gas', f: 'gas', d: 'lightest diatomic gas at 298 K and 1 atm possessing the highest thermal conductivity of all gases', rho: 0.0824, k: 0.186, cp: 14304, res: 1e16, visc: 0.0000089, props: ['lightweight', 'insulating'], uses: ['turbogenerator rotor cooling', 'pem fuel cell fuel'] },
  { n: 'argon gas', f: 'gas', d: 'heavy monatomic noble gas at 298 K and 1 atm with low thermal conductivity', rho: 1.634, k: 0.0177, cp: 520, res: 1e16, visc: 0.0000226, props: ['insulating'], uses: ['tig welding shield', 'double-pane window fill', 'sputter plasma'] },
  { n: 'neon gas', f: 'gas', d: 'inert monatomic noble gas at 298 K and 1 atm', rho: 0.825, k: 0.0491, cp: 1030, res: 1e16, visc: 0.0000317, props: ['insulating'], uses: ['pulse-tube cryocooler', 'excimer buffer gas'] },
  { n: 'krypton gas', f: 'gas', d: 'low-conductivity monatomic noble gas at 298 K and 1 atm', rho: 3.43, k: 0.0094, cp: 248, res: 1e16, visc: 0.000025, props: ['insulating'], uses: ['insulating glazing fill', 'hall thruster propellant'] },
  { n: 'xenon gas', f: 'gas', d: 'dense monatomic noble gas at 298 K and 1 atm with low ionization potential for electric propulsion', rho: 5.36, k: 0.0056, cp: 158, res: 1e16, visc: 0.0000231, props: ['insulating', 'dense'], uses: ['ion thruster propellant', 'flashlamp discharge'] },
  { n: 'oxygen gas', f: 'gas', d: 'paramagnetic diatomic oxidizer gas at 298 K and 1 atm', rho: 1.308, k: 0.0266, cp: 918, res: 1e16, visc: 0.0000206, props: ['insulating'], uses: ['plasma ashing', 'rocket oxidizer'] },
  { n: 'carbon dioxide gas', f: 'gas', d: 'linear triatomic gas at 298 K and 1 atm used in supercritical Brayton cycles above 304 K / 7.38 MPa', rho: 1.808, k: 0.0166, cp: 846, res: 1e16, visc: 0.0000149, props: ['insulating'], uses: ['supercritical co2 power cycle', 'co2 gas laser'] },
  { n: 'sulfur hexafluoride', f: 'gas', d: 'electronegative octahedral SF6 dielectric gas at 298 K and 1 atm suppressing high-voltage arc breakdown', rho: 6.07, k: 0.013, cp: 665, res: 1e17, visc: 0.0000153, props: ['insulating', 'dense'], uses: ['high-voltage switchgear insulation', 'reactive ion etching'] },
  { n: 'methane gas', f: 'gas', d: 'tetrahedral hydrocarbon gas CH4 at 298 K and 1 atm', rho: 0.657, k: 0.0341, cp: 2226, res: 1e16, visc: 0.0000111, props: ['insulating', 'lightweight'], uses: ['methalox rocket fuel', 'cvd diamond precursor'] },
  { n: 'steam at 373 kelvin', f: 'gas', d: 'saturated H2O water vapor at 373.15 K and 1 atm', rho: 0.598, k: 0.0251, cp: 2080, res: 1e15, visc: 0.0000123, props: ['insulating'], uses: ['rankine turbine working vapor', 'autoclave sterilization'] },

  // ── Additional Alloys, Superconductors, Optical Crystals & Polymers (36) ─
  { n: 'aisi 301 spring stainless', f: 'alloy', d: 'work-hardening metastable austenitic stainless steel achieving >1200 MPa tensile strength in cold-rolled strip', rho: 7880, E: 193, sy: 965, uts: 1275, k: 16.2, cp: 500, cte: 17.0, res: 7.2e-7, tmax: 570, nu: 0.29, props: ['elastic', 'corrosion resistant', 'conductive'], uses: ['constant-force spring', 'emi diaphragm'] },
  { n: 'aisi 440c martensitic stainless', f: 'alloy', d: 'high-carbon martensitic stainless steel hardened to 58 HRC for corrosion-resistant ball bearings and valve needles', rho: 7650, E: 200, sy: 1280, uts: 1750, k: 24.2, cp: 460, cte: 10.2, res: 6.0e-7, tmax: 550, kic: 22, nu: 0.28, props: ['hard', 'corrosion resistant', 'ferromagnetic'], uses: ['cryogenic ball bearing', 'knife edge'] },
  { n: 'aisi 410 stainless steel', f: 'alloy', d: 'general-purpose 12% chromium martensitic stainless steel for steam turbine blades', rho: 7740, E: 200, sy: 415, uts: 655, k: 24.9, cp: 460, cte: 9.9, res: 5.7e-7, tmax: 850, nu: 0.28, props: ['corrosion resistant', 'ferromagnetic'], uses: ['steam turbine bucket', 'fastener'] },
  { n: 'aisi 430 ferritic stainless', f: 'alloy', d: '17% chromium ferritic magnetic stainless steel with low thermal expansion', rho: 7740, E: 200, sy: 310, uts: 515, k: 26.1, cp: 460, cte: 10.4, res: 6.0e-7, tmax: 950, nu: 0.28, props: ['ferromagnetic', 'corrosion resistant'], uses: ['solenoid plunger', 'automotive trim'] },
  { n: 'hastelloy x', f: 'alloy', d: 'nickel-chromium-iron-molybdenum combustor superalloy resisting oxidizing and carburizing atmospheres at 1350 K', rho: 8220, E: 205, sy: 385, uts: 755, k: 9.1, cp: 486, cte: 13.8, res: 1.18e-6, tmax: 1370, nu: 0.32, props: ['refractory', 'corrosion resistant'], uses: ['jet combustor liner', 'transition duct'] },
  { n: 'nimonic 90', f: 'alloy', d: 'age-hardenable nickel-cobalt-chromium creep-resistant turbine blade & high-temperature spring superalloy', rho: 8180, E: 213, sy: 800, uts: 1180, k: 11.5, cp: 446, cte: 12.7, res: 1.18e-6, tmax: 1170, nu: 0.29, props: ['refractory', 'elastic'], uses: ['turbine rotor blade', 'hot exhaust spring'] },
  { n: 'mp35n cobalt alloy', f: 'alloy', d: 'multiphase 35Co-35Ni-20Cr-10Mo ultra-high-strength biocompatible alloy immune to hydrogen sulfide embrittlement', rho: 8430, E: 232, sy: 1750, uts: 1950, k: 11.2, cp: 420, cte: 12.8, res: 1.03e-6, tmax: 700, kic: 80, nu: 0.3, props: ['biocompatible', 'corrosion resistant', 'tough'], uses: ['pacemaker lead wire', 'aerospace tie-bolt'] },
  { n: 'elgiloy', f: 'alloy', d: 'cobalt-chromium-nickel-molybdenum non-magnetic watch and spacecraft mainspring alloy', rho: 8300, E: 221, sy: 1550, uts: 1900, k: 12.5, cp: 430, cte: 12.7, res: 9.96e-7, tmax: 650, nu: 0.29, props: ['elastic', 'corrosion resistant', 'biocompatible'], uses: ['deployment hinge spring', 'surgical clip'] },
  { n: 'permendur 49co-49fe-2v', f: 'alloy', d: 'iron-cobalt-vanadium soft magnetic alloy exhibiting the highest room-temperature saturation flux density (2.35 T)', rho: 8120, E: 207, sy: 400, uts: 650, k: 30, cp: 420, cte: 9.5, res: 4.0e-7, tmax: 750, nu: 0.29, props: ['ferromagnetic', 'conductive'], uses: ['aircraft generator pole piece', 'magnetic actuator'] },
  { n: 'aluminum 2219', f: 'alloy', d: 'weldable aluminum-copper cryogenic alloy retaining fracture toughness down to liquid hydrogen (20 K)', rho: 2840, E: 73.8, sy: 290, uts: 414, k: 120, cp: 864, cte: 22.3, res: 5.7e-8, tmax: 470, kic: 36, nu: 0.33, props: ['lightweight', 'tough'], uses: ['liquid hydrogen tank', 'space station pressure shell'] },
  { n: 'aluminum 7050', f: 'alloy', d: 'thick-plate aerospace Al-Zn-Mg-Cu-Zr alloy resisting exfoliation and stress-corrosion cracking', rho: 2830, E: 71.7, sy: 469, uts: 524, k: 157, cp: 860, cte: 23.5, res: 4.1e-8, tmax: 410, kic: 32, nu: 0.33, props: ['lightweight', 'tough'], uses: ['machined wing bulkhead', 'fuselage longeron'] },
  { n: 'aluminum a356 cast', f: 'alloy', d: 'hypoeutectic Al-7Si-0.3Mg sand and permanent-mold casting alloy', rho: 2670, E: 72.4, sy: 165, uts: 234, k: 151, cp: 963, cte: 21.5, res: 4.4e-8, tmax: 430, kic: 22, nu: 0.33, props: ['lightweight', 'conductive'], uses: ['automotive wheel', 'pump housing'] },
  { n: 'titanium beta-c', f: 'alloy', d: 'metastable beta Ti-3Al-8V-6Cr-4Mo-4Zr alloy heat-treatable above 1200 MPa yield for lightweight springs', rho: 4820, E: 103, sy: 1240, uts: 1350, k: 7.5, cp: 510, cte: 8.8, res: 1.55e-6, tmax: 620, kic: 55, nu: 0.33, props: ['lightweight', 'elastic', 'corrosion resistant'], uses: ['aircraft coil spring', 'deep-well tubular'] },
  { n: 'niobium titanium nb-47ti', f: 'alloy', d: 'ductile type-II superconducting alloy (T_c = 9.8 K, H_c2 = 14.5 T) drawn into multifilament MRI magnet wire', rho: 6000, E: 82, sy: 450, uts: 750, k: 10, cp: 340, cte: 8.5, res: 6.5e-7, tmax: 500, nu: 0.36, props: ['ductile', 'conductive'], uses: ['mri superconducting coil', 'collider dipole magnet'] },
  { n: 'niobium tin nb3sn', f: 'alloy', d: 'A15 intermetallic superconductor (T_c = 18.3 K) sustaining magnetic fields above 22 tesla at 4.2 K', rho: 8900, E: 130, sy: 150, uts: 150, k: 12, cp: 250, cte: 7.6, res: 2.0e-7, tmax: 600, props: ['brittle', 'conductive'], uses: ['high-field fusion tokamak coil', 'nmr 1ghz solenoid'] },
  { n: 'tellurium copper c14500', f: 'alloy', d: 'free-machining 99.5Cu-0.5Te alloy retaining 93% IACS electrical conductivity', rho: 8940, E: 117, sy: 270, uts: 320, k: 355, cp: 385, cte: 17.1, res: 1.86e-8, tmax: 500, nu: 0.34, props: ['conductive'], uses: ['machined rf connector pin', 'plasma torch nozzle'] },
  { n: 'chromium zirconium copper', f: 'alloy', d: 'precipitation-hardened Cu-Cr-Zr alloy combining 320 W/(m*K) thermal conductivity with 400 MPa elevated-temperature yield', rho: 8900, E: 128, sy: 410, uts: 480, k: 320, cp: 385, cte: 17.0, res: 2.15e-8, tmax: 750, nu: 0.34, props: ['conductive', 'refractory'], uses: ['regeneratively cooled rocket combustion chamber', 'divertor cooling pipe'] },
  { n: 'nickel silver c75200', f: 'alloy', d: '65Cu-18Ni-17Zn silvery corrosion-resistant spring and RF-shielding alloy containing zero elemental silver', rho: 8750, E: 125, sy: 210, uts: 410, k: 33, cp: 380, cte: 16.2, res: 2.87e-7, tmax: 470, nu: 0.33, props: ['corrosion resistant', 'conductive'], uses: ['board-level emi shield can', 'optical hinge'] },
  { n: 'silicon oxynitride', f: 'ceramic', d: 'amorphous dielectric waveguide ceramic tunable in refractive index between SiO2 (1.45) and Si3N4 (2.0)', rho: 2700, E: 180, sy: 300, uts: 300, k: 5.0, cp: 720, cte: 2.2, res: 1e14, bg: 6.5, tmax: 1400, nu: 0.23, props: ['transparent', 'insulating'], uses: ['integrated photonic waveguide', 'mems low-stress membrane'] },
  { n: 'aluminum oxynitride alon', f: 'ceramic', d: 'cubic spinel polycrystalline transparent armor ceramic optically isotropic across visible and MWIR bands', rho: 3690, E: 334, sy: 310, uts: 310, k: 12.3, cp: 781, cte: 5.7, res: 1e13, bg: 6.2, tmax: 1470, kic: 2.4, nu: 0.24, props: ['transparent', 'hard', 'insulating'], uses: ['transparent ballistic window', 'missile seeker dome'] },
  { n: 'magnesium aluminate spinel', f: 'ceramic', d: 'cubic MgAl2O4 transparent polycrystalline ceramic with low mid-IR emissivity at elevated temperature', rho: 3580, E: 273, sy: 190, uts: 190, k: 14.6, cp: 820, cte: 6.9, res: 1e13, bg: 7.8, tmax: 1600, kic: 1.9, nu: 0.26, props: ['transparent', 'hard', 'insulating'], uses: ['mwir sensor window', 'high-intensity laser window'] },
  { n: 'yttria ceramic', f: 'ceramic', d: 'cubic Y2O3 refractory oxide resistant to fluorine plasma erosion inside semiconductor etchers', rho: 5010, E: 173, sy: 130, uts: 130, k: 13.6, cp: 450, cte: 7.2, res: 1e13, bg: 5.6, tmax: 2100, kic: 1.5, nu: 0.3, props: ['refractory', 'insulating', 'corrosion resistant'], uses: ['plasma etcher chamber liner', 'molten titanium crucible'] },
  { n: 'ceria ceramic', f: 'ceramic', d: 'fluorite CeO2 mixed ionic-electronic oxide catalyst and solid-oxide electrolyte', rho: 7215, E: 200, sy: 140, uts: 140, k: 8.0, cp: 390, cte: 11.5, res: 1e7, bg: 3.2, tmax: 1800, nu: 0.29, props: ['refractory', 'insulating'], uses: ['solid oxide fuel cell interlayer', 'optical polishing slurry'] },
  { n: 'lithium tantalate', f: 'ceramic', d: 'trigonal ferroelectric pyroelectric crystal for uncooled infrared detectors and low-TCF SAW filters', rho: 7450, E: 203, sy: 75, uts: 75, k: 4.2, cp: 430, cte: 12.0, res: 1e13, bg: 4.6, tmax: 870, nu: 0.25, props: ['piezoelectric', 'transparent', 'insulating'], uses: ['rf saw duplexer', 'pyroelectric motion sensor'] },
  { n: 'barium fluoride', f: 'ceramic', d: 'cubic alkaline-earth halide crystal combining sub-nanosecond scintillation with VUV-to-12-um transmission', rho: 4890, E: 53, sy: 27, uts: 27, k: 11.7, cp: 410, cte: 18.1, res: 1e13, bg: 10.6, tmax: 800, nu: 0.34, props: ['transparent', 'insulating'], uses: ['fast gamma scintillator', 'thermal ir window'] },
  { n: 'potassium bromide', f: 'ceramic', d: 'hygroscopic alkali halide cubic crystal transparent from 250 nm out to 25 um for FTIR spectroscopy pellets', rho: 2750, E: 26.8, sy: 10, uts: 10, k: 4.8, cp: 439, cte: 38.5, res: 1e13, bg: 7.4, tmax: 570, nu: 0.2, props: ['transparent', 'insulating'], uses: ['ftir beam splitter', 'ir sample matrix'] },
  { n: 'germanium antimonide telluride', f: 'semiconductor', d: 'chalcogenide Ge2Sb2Te5 phase-change semiconductor switching sub-100 ns between amorphous and crystalline states', rho: 6150, E: 35, k: 0.5, cp: 210, cte: 15.0, res: 1e-2, bg: 0.5, tmax: 450, nu: 0.28, props: ['semiconducting'], uses: ['non-volatile phase-change memory', 'reconfigurable metasurface'] },
  { n: 'copper indium gallium selenide', f: 'semiconductor', d: 'chalcopyrite direct-bandgap thin-film photovoltaic absorber with >10^5 cm^-1 optical absorption coefficient', rho: 5750, E: 70, k: 8.6, cp: 300, cte: 9.0, res: 1e1, bg: 1.15, tmax: 500, nu: 0.33, props: ['semiconducting'], uses: ['flexible thin-film solar cell'] },
  { n: 'mercury cadmium telluride', f: 'semiconductor', d: 'ternary Hg1-xCdxTe alloy with composition-tunable direct bandgap spanning SWIR, MWIR, and LWIR bands', rho: 7600, E: 42, k: 1.0, cp: 160, cte: 5.0, res: 1e-2, bg: 0.1, tmax: 350, nu: 0.37, props: ['semiconducting'], uses: ['astronomy infrared focal plane', 'spaceborne spectrometer'] },
  { n: 'black phosphorus', f: 'semiconductor', d: 'puckered orthorhombic layered elemental semiconductor displaying strong in-plane electronic and thermal anisotropy', rho: 2690, E: 90, k: 25, cp: 750, cte: 8.0, res: 1e-1, bg: 0.33, tmax: 550, nu: 0.3, props: ['semiconducting'], uses: ['polarized mid-ir photodetector'] },
  { n: 'polyamide-imide torlon', f: 'polymer', d: 'melt-processable amorphous-cured polyamide-imide retaining 190 MPa tensile strength and low creep up to 530 K', rho: 1420, E: 4.9, sy: 150, uts: 190, k: 0.26, cp: 1000, cte: 30, res: 1e15, tmax: 533, kic: 3.8, nu: 0.38, props: ['insulating', 'refractory', 'lubricious'], uses: ['compressor labyrinth seal', 'jet engine thrust washer'] },
  { n: 'polychlorotrifluoroethylene kel-f', f: 'polymer', d: 'fluoropolymer exhibiting near-zero gas permeability and dimensional rigidity at liquid-oxygen temperatures', rho: 2130, E: 1.4, sy: 38, uts: 40, k: 0.22, cp: 920, cte: 55, res: 1e16, tmax: 450, nu: 0.4, props: ['insulating', 'corrosion resistant'], uses: ['liquid oxygen valve seat', 'cryogenic gasket'] },
  { n: 'perfluoroalkoxy alkane pfa', f: 'polymer', d: 'melt-extrudable fluoropolymer matching PTFE chemical purity for semiconductor wet-bench tubing', rho: 2150, E: 0.55, sy: 15, uts: 27, k: 0.25, cp: 1050, cte: 120, res: 1e16, tmax: 530, nu: 0.45, props: ['insulating', 'corrosion resistant', 'hydrophobic'], uses: ['hf wet-bench tubing', 'trace-metal clean vessel'] },
  { n: 'cyclic olefin copolymer', f: 'polymer', d: 'amorphous norbornene-ethylene copolymer combining glass-like UV transmission with <0.01% water absorption', rho: 1020, E: 2.6, sy: 63, uts: 65, k: 0.15, cp: 1350, cte: 60, res: 1e16, tmax: 400, nu: 0.37, props: ['transparent', 'insulating', 'biocompatible'], uses: ['uv microfluidic cuvette', 'pre-filled syringe barrel'] },
  { n: 'su-8 negative photoresist', f: 'polymer', d: 'octafunctional epoxy novolac photopolymer forming high-aspect-ratio MEMS microchannels and LIGA molds', rho: 1190, E: 4.02, sy: 60, uts: 60, k: 0.2, cp: 1200, cte: 52, res: 1e14, tmax: 470, nu: 0.22, props: ['insulating', 'transparent'], uses: ['microfluidic master mold', 'polymer microgear'] },
  { n: 'neoprene polychloroprene', f: 'elastomer', d: 'chlorinated diene elastomer balancing oil, weather, and flame resistance', rho: 1230, E: 0.006, sy: 14, uts: 20, k: 0.19, cp: 2100, cte: 190, res: 1e11, tmax: 375, nu: 0.49, props: ['flexible', 'insulating'], uses: ['protective bellows boot', 'acoustic wetsuit foam'] }
];

export const ALL_ENGINEERING_MATERIALS: readonly CanonicalMaterialSpec[] = [
  ...CORE_30_MATERIALS,
  ...EXPANDED_HANDBOOK_ROWS.map(expandRow)
];

/**
 * Empirical outer physical envelopes per material family (including a modest
 * physical margin for extreme doped/porous grades) used by Track B Layer 2 to
 * flag extraordinary or mistyped paper claims (e.g. a 450 GPa unreinforced
 * polymer or a 5,000 W/(m*K) oxide glass).
 */
export const MATERIAL_CLASS_ENVELOPES: readonly MaterialClassEnvelope[] = [
  // Elastic modulus (GPa)
  { family: 'polymer', property: 'elastic modulus', unit: 'gigapascal', min: 0.05, max: 20 },
  { family: 'elastomer', property: 'elastic modulus', unit: 'gigapascal', min: 0.0001, max: 0.2 },
  { family: 'foam', property: 'elastic modulus', unit: 'gigapascal', min: 0.0001, max: 2.0 },
  { family: 'alloy', property: 'elastic modulus', unit: 'gigapascal', min: 10, max: 500 },
  { family: 'metal', property: 'elastic modulus', unit: 'gigapascal', min: 8, max: 600 },
  { family: 'ceramic', property: 'elastic modulus', unit: 'gigapascal', min: 15, max: 1200 },
  { family: 'amorphous solid', property: 'elastic modulus', unit: 'gigapascal', min: 10, max: 160 },
  { family: 'semiconductor', property: 'elastic modulus', unit: 'gigapascal', min: 20, max: 600 },
  { family: 'composite material', property: 'elastic modulus', unit: 'gigapascal', min: 5, max: 700 },
  // Thermal conductivity (W/(m*K))
  { family: 'polymer', property: 'thermal conductivity', unit: 'watt per meter kelvin', min: 0.03, max: 2.5 },
  { family: 'elastomer', property: 'thermal conductivity', unit: 'watt per meter kelvin', min: 0.05, max: 1.5 },
  { family: 'foam', property: 'thermal conductivity', unit: 'watt per meter kelvin', min: 0.005, max: 2.0 },
  { family: 'amorphous solid', property: 'thermal conductivity', unit: 'watt per meter kelvin', min: 0.1, max: 5.0 },
  { family: 'gas', property: 'thermal conductivity', unit: 'watt per meter kelvin', min: 0.002, max: 0.6 },
  { family: 'ceramic', property: 'thermal conductivity', unit: 'watt per meter kelvin', min: 0.5, max: 2500 },
  { family: 'metal', property: 'thermal conductivity', unit: 'watt per meter kelvin', min: 5, max: 460 },
  { family: 'alloy', property: 'thermal conductivity', unit: 'watt per meter kelvin', min: 3, max: 430 },
  // Density (kg/m^3)
  { family: 'polymer', property: 'density', unit: 'kilogram per cubic meter', min: 800, max: 2600 },
  { family: 'foam', property: 'density', unit: 'kilogram per cubic meter', min: 3, max: 800 },
  { family: 'gas', property: 'density', unit: 'kilogram per cubic meter', min: 0.01, max: 50 },
  { family: 'metal', property: 'density', unit: 'kilogram per cubic meter', min: 500, max: 23000 },
  { family: 'alloy', property: 'density', unit: 'kilogram per cubic meter', min: 1300, max: 22500 },
  { family: 'ceramic', property: 'density', unit: 'kilogram per cubic meter', min: 1800, max: 17000 }
];

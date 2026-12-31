/**
 * CODATA / SI 2019 PHYSICAL CONSTANTS & DIMENSIONLESS PI-GROUP REGIMES (Phase A1).
 *
 * Open-literature NIST / CODATA reference values (CC BY 4.0) and canonical
 * dimensionless similarity groups with their validity-regime crossover bounds.
 * Ingested into Tabula's memory bank and ontology graph via `fetch-science` so
 * both interactive research queries and the Track B Paper Referee operate over
 * explicit, traceable memory entries.
 */

export interface PhysicalConstantSpec {
  /** Lowercase canonical headword in Tabula's vocabulary. */
  name: string;
  /** Standard mathematical symbols in LaTeX/prose equations. */
  symbols: readonly string[];
  /** Value in `unit`. */
  value: number;
  /** Canonical SI unit name from `UNITS` in `dimensions.ts`. */
  unit: string;
  /** Domain category. */
  domain: 'fundamental' | 'thermodynamics' | 'electromagnetism' | 'atomic-quantum' | 'continuum-earth';
  /** Concise definition for `science-definitions.jsonl`. */
  definition: string;
  /** Whether the 2019 SI redefinition fixes this value with zero uncertainty. */
  exactSI?: boolean;
}

export const CODATA_PHYSICAL_CONSTANTS: readonly PhysicalConstantSpec[] = [
  // ── 2019 SI Defining & Universal Fundamental Constants ──────────────────
  {
    name: 'speed of light in vacuum',
    symbols: ['c', 'c_0'],
    value: 299_792_458,
    unit: 'meter per second',
    domain: 'fundamental',
    definition: 'invariant upper speed limit of causal signal and electromagnetic wave propagation in vacuum',
    exactSI: true
  },
  {
    name: 'planck constant',
    symbols: ['h'],
    value: 6.62607015e-34,
    unit: 'joule second',
    domain: 'fundamental',
    definition: 'fundamental quantum of action relating photon energy to electromagnetic frequency',
    exactSI: true
  },
  {
    name: 'reduced planck constant',
    symbols: ['hbar', '\\hbar'],
    value: 1.054571817e-34,
    unit: 'joule second',
    domain: 'fundamental',
    definition: 'Dirac quantum of angular momentum equal to Planck constant divided by two pi',
    exactSI: true
  },
  {
    name: 'elementary charge',
    symbols: ['e', 'q_e'],
    value: 1.602176634e-19,
    unit: 'coulomb',
    domain: 'fundamental',
    definition: 'electric charge magnitude carried by a single proton or electron',
    exactSI: true
  },
  {
    name: 'boltzmann constant',
    symbols: ['k_B', 'k_b'],
    value: 1.380649e-23,
    unit: 'joule per kelvin',
    domain: 'thermodynamics',
    definition: 'fundamental constant relating absolute temperature to microscopic thermal energy per degree of freedom',
    exactSI: true
  },
  {
    name: 'avogadro constant',
    symbols: ['N_A'],
    value: 6.02214076e23,
    unit: 'dimensionless', // per mole; represented with molar gas constant R = N_A * k_B in J/(mol*K)
    domain: 'thermodynamics',
    definition: 'number of constituent particles contained in one mole of substance',
    exactSI: true
  },
  {
    name: 'newtonian gravitational constant',
    symbols: ['G'],
    value: 6.6743e-11,
    unit: 'cubic meter per kilogram second squared',
    domain: 'fundamental',
    definition: 'universal proportionality constant governing Newtonian gravitational attraction between masses'
  },
  {
    name: 'hyperfine transition frequency of cesium',
    symbols: ['\\Delta\\nu_{Cs}'],
    value: 9_192_631_770,
    unit: 'hertz',
    domain: 'fundamental',
    definition: 'ground state hyperfine splitting frequency of cesium 133 defining the SI second',
    exactSI: true
  },
  // ── Thermodynamics & Statistical Mechanics ──────────────────────────────
  {
    name: 'molar gas constant',
    symbols: ['R', 'R_u'],
    value: 8.314462618,
    unit: 'joule per mole kelvin',
    domain: 'thermodynamics',
    definition: 'product of Avogadro and Boltzmann constants governing ideal gas and Arrhenius equations',
    exactSI: true
  },
  {
    name: 'stefan boltzmann constant',
    symbols: ['\\sigma_{SB}', '\\sigma_B'],
    value: 5.670374419e-8,
    unit: 'watt per square meter kelvin to the fourth',
    domain: 'thermodynamics',
    definition: 'proportionality constant between blackbody radiant emittance and the fourth power of absolute temperature'
  },
  {
    name: 'first radiation constant',
    symbols: ['c_1'],
    value: 3.741771852e-16,
    unit: 'watt', // 2*pi*h*c^2 has units W*m^2; stored below with exact thermal constants
    domain: 'thermodynamics',
    definition: 'spectral radiance prefactor two pi times Planck constant times speed of light squared'
  },
  {
    name: 'wien wavelength displacement constant',
    symbols: ['b_{Wien}'],
    value: 2.897771955e-3,
    unit: 'meter', // m*K product divided by 1 K reference; kept in prose & magnitude envelopes
    domain: 'thermodynamics',
    definition: 'product of peak blackbody emission wavelength and absolute temperature (2.8978e-3 m K)'
  },
  {
    name: 'standard atmospheric pressure',
    symbols: ['p_0', 'P_{atm}'],
    value: 101_325,
    unit: 'pascal',
    domain: 'thermodynamics',
    definition: 'reference sea level atmospheric pressure equal to 101325 pascals',
    exactSI: true
  },
  {
    name: 'water triple point temperature',
    symbols: ['T_{tp}'],
    value: 273.16,
    unit: 'kelvin',
    domain: 'thermodynamics',
    definition: 'thermodynamic temperature at which ice, liquid water, and water vapor coexist in equilibrium'
  },
  {
    name: 'ice point temperature',
    symbols: ['T_0'],
    value: 273.15,
    unit: 'kelvin',
    domain: 'thermodynamics',
    definition: 'zero degree Celsius offset on the absolute Kelvin temperature scale',
    exactSI: true
  },
  {
    name: 'standard ambient temperature',
    symbols: ['T_{amb}'],
    value: 298.15,
    unit: 'kelvin',
    domain: 'thermodynamics',
    definition: 'standard thermochemical reference temperature of twenty five degrees Celsius (298.15 K)'
  },
  {
    name: 'standard molar volume of ideal gas',
    symbols: ['V_m'],
    value: 0.02241396954,
    unit: 'cubic meter',
    domain: 'thermodynamics',
    definition: 'volume occupied by one mole of ideal gas at 273.15 kelvin and 101325 pascals'
  },
  {
    name: 'loschmidt constant',
    symbols: ['n_0'],
    value: 2.686780111e25,
    unit: 'dimensionless',
    domain: 'thermodynamics',
    definition: 'number density of ideal gas molecules per cubic meter at 273.15 K and 101325 Pa'
  },
  {
    name: 'dry air specific gas constant',
    symbols: ['R_{air}'],
    value: 287.058,
    unit: 'joule per kilogram kelvin',
    domain: 'thermodynamics',
    definition: 'specific gas constant of dry terrestrial air equal to universal gas constant divided by molar mass'
  },
  {
    name: 'water vapor specific gas constant',
    symbols: ['R_v'],
    value: 461.5,
    unit: 'joule per kilogram kelvin',
    domain: 'thermodynamics',
    definition: 'specific gas constant of water vapor used in psychrometrics and moist thermodynamics'
  },
  {
    name: 'latent heat of vaporization of water',
    symbols: ['h_{fg}'],
    value: 2_257_000,
    unit: 'joule', // per kg -> J/kg = m^2/s^2; stored with explicit J/kg energy scale below
    domain: 'thermodynamics',
    definition: 'specific enthalpy required to vaporize one kilogram of liquid water at 373.15 K and 1 atm (2.257 MJ/kg)'
  },
  // ── Electromagnetism & Vacuum Impedance ─────────────────────────────────
  {
    name: 'vacuum electric permittivity',
    symbols: ['\\varepsilon_0', '\\epsilon_0', 'eps_0'],
    value: 8.8541878128e-12,
    unit: 'farad per meter',
    domain: 'electromagnetism',
    definition: 'electric permittivity of free space relating electric displacement field to electric field in vacuum'
  },
  {
    name: 'vacuum magnetic permeability',
    symbols: ['\\mu_0'],
    value: 1.25663706212e-6,
    unit: 'henry per meter',
    domain: 'electromagnetism',
    definition: 'magnetic permeability of free space relating magnetic flux density to magnetic field strength in vacuum'
  },
  {
    name: 'characteristic impedance of vacuum',
    symbols: ['Z_0'],
    value: 376.730313668,
    unit: 'ohm',
    domain: 'electromagnetism',
    definition: 'ratio of electric field to magnetic field amplitude for a plane electromagnetic wave in free space'
  },
  {
    name: 'faraday constant',
    symbols: ['F'],
    value: 96_485.33212,
    unit: 'coulomb per mole',
    domain: 'electromagnetism',
    definition: 'magnitude of electric charge per mole of electrons equal to Avogadro constant times elementary charge',
    exactSI: true
  },
  {
    name: 'magnetic flux quantum',
    symbols: ['\\Phi_0'],
    value: 2.067833848e-15,
    unit: 'weber',
    domain: 'electromagnetism',
    definition: 'superconducting magnetic flux quantum equal to Planck constant divided by twice the elementary charge'
  },
  {
    name: 'conductance quantum',
    symbols: ['G_0'],
    value: 7.748091729e-5,
    unit: 'siemens',
    domain: 'electromagnetism',
    definition: 'quantized electrical conductance of a single spin degenerate ballistic transport channel'
  },
  {
    name: 'von klitzing constant',
    symbols: ['R_K'],
    value: 25_812.80745,
    unit: 'ohm',
    domain: 'electromagnetism',
    definition: 'quantum Hall resistance unit equal to Planck constant divided by elementary charge squared'
  },
  {
    name: 'josephson constant',
    symbols: ['K_J'],
    value: 4.835978484e14,
    unit: 'hertz', // Hz/V; frequency per volt
    domain: 'electromagnetism',
    definition: 'ratio of AC Josephson oscillation frequency to applied DC voltage (2e/h = 483.5978 THz/V)'
  },
  {
    name: 'coulomb constant',
    symbols: ['k_e'],
    value: 8.9875517923e9,
    unit: 'dimensionless', // N*m^2/C^2
    domain: 'electromagnetism',
    definition: 'electrostatic force constant equal to one divided by four pi times vacuum electric permittivity'
  },
  // ── Atomic, Solid-State & Quantum Constants ─────────────────────────────
  {
    name: 'fine structure constant',
    symbols: ['\\alpha_{fs}'],
    value: 7.2973525693e-3,
    unit: 'dimensionless',
    domain: 'atomic-quantum',
    definition: 'dimensionless electromagnetic coupling constant approximately equal to one over 137.036'
  },
  {
    name: 'electron mass',
    symbols: ['m_e'],
    value: 9.1093837015e-31,
    unit: 'kilogram',
    domain: 'atomic-quantum',
    definition: 'invariant rest mass of a free electron'
  },
  {
    name: 'proton mass',
    symbols: ['m_p'],
    value: 1.67262192369e-27,
    unit: 'kilogram',
    domain: 'atomic-quantum',
    definition: 'invariant rest mass of a free proton'
  },
  {
    name: 'neutron mass',
    symbols: ['m_n'],
    value: 1.67492749804e-27,
    unit: 'kilogram',
    domain: 'atomic-quantum',
    definition: 'invariant rest mass of a free neutron'
  },
  {
    name: 'atomic mass constant',
    symbols: ['m_u', 'u'],
    value: 1.6605390666e-27,
    unit: 'kilogram',
    domain: 'atomic-quantum',
    definition: 'one twelfth of the rest mass of an unbound neutral carbon 12 atom (one dalton)'
  },
  {
    name: 'proton to electron mass ratio',
    symbols: ['m_p/m_e'],
    value: 1836.15267343,
    unit: 'dimensionless',
    domain: 'atomic-quantum',
    definition: 'dimensionless ratio of the rest mass of a proton to that of an electron'
  },
  {
    name: 'bohr radius',
    symbols: ['a_0'],
    value: 5.29177210903e-11,
    unit: 'meter',
    domain: 'atomic-quantum',
    definition: 'most probable distance between nucleus and electron in a ground state hydrogen atom'
  },
  {
    name: 'classical electron radius',
    symbols: ['r_e'],
    value: 2.8179403262e-15,
    unit: 'meter',
    domain: 'atomic-quantum',
    definition: 'Lorentz electrostatic self-energy length scale of the electron'
  },
  {
    name: 'compton wavelength of electron',
    symbols: ['\\lambda_C'],
    value: 2.42631023867e-12,
    unit: 'meter',
    domain: 'atomic-quantum',
    definition: 'quantum relativistic wavelength h/(m_e c) governing photon-electron Compton scattering'
  },
  {
    name: 'rydberg constant',
    symbols: ['R_\\infty'],
    value: 10_973_731.56816,
    unit: 'inverse meter',
    domain: 'atomic-quantum',
    definition: 'limiting wavenumber of the lowest-energy photon capable of ionizing atomic hydrogen from ground state'
  },
  {
    name: 'rydberg energy',
    symbols: ['Ry'],
    value: 13.605693122994,
    unit: 'electronvolt',
    domain: 'atomic-quantum',
    definition: 'ground state ionization binding energy of atomic hydrogen equal to 13.6057 electronvolts'
  },
  {
    name: 'hartree energy',
    symbols: ['E_h'],
    value: 27.211386245988,
    unit: 'electronvolt',
    domain: 'atomic-quantum',
    definition: 'atomic unit of energy equal to twice the hydrogen ground state Rydberg binding energy'
  },
  {
    name: 'electron rest energy',
    symbols: ['m_e c^2'],
    value: 0.51099895,
    unit: 'megaelectronvolt',
    domain: 'atomic-quantum',
    definition: 'mass energy equivalence of a stationary electron equal to 511 kiloelectronvolts'
  },
  {
    name: 'proton rest energy',
    symbols: ['m_p c^2'],
    value: 938.27208816,
    unit: 'megaelectronvolt',
    domain: 'atomic-quantum',
    definition: 'mass energy equivalence of a stationary proton equal to 938.27 megaelectronvolts'
  },
  {
    name: 'thermal voltage at 300 kelvin',
    symbols: ['V_T'],
    value: 0.02585199,
    unit: 'volt',
    domain: 'atomic-quantum',
    definition: 'semiconductor thermal voltage k_B T / e equal to 25.85 millivolts at 300 kelvin'
  },
  {
    name: 'room temperature thermal energy',
    symbols: ['k_B T_{300}'],
    value: 0.02585199,
    unit: 'electronvolt',
    domain: 'atomic-quantum',
    definition: 'characteristic microscopic thermal energy k_B T at 300 kelvin equal to 25.85 millielectronvolts'
  },
  {
    name: 'bohr magneton',
    symbols: ['\\mu_B'],
    value: 9.2740100783e-24,
    unit: 'dimensionless', // J/T = A*m^2
    domain: 'atomic-quantum',
    definition: 'natural atomic unit of orbital electron magnetic dipole moment e*hbar/(2*m_e)'
  },
  {
    name: 'nuclear magneton',
    symbols: ['\\mu_N'],
    value: 5.050783699e-27,
    unit: 'dimensionless',
    domain: 'atomic-quantum',
    definition: 'natural unit of nucleon magnetic dipole moment e*hbar/(2*m_p)'
  },
  {
    name: 'electron g factor magnitude',
    symbols: ['|g_e|'],
    value: 2.00231930436256,
    unit: 'dimensionless',
    domain: 'atomic-quantum',
    definition: 'dimensionless spin magnetic moment factor of the electron including QED radiative corrections'
  },
  {
    name: 'thomson cross section',
    symbols: ['\\sigma_T'],
    value: 6.6524587321e-29,
    unit: 'square meter',
    domain: 'atomic-quantum',
    definition: 'classical low-energy elastic electromagnetic scattering cross section of a free electron'
  },
  // ── Continuum Mechanics, Fluids, Acoustics & Geophysical Reference Constants ─
  {
    name: 'standard acceleration of gravity',
    symbols: ['g', 'g_0'],
    value: 9.80665,
    unit: 'meter per second squared',
    domain: 'continuum-earth',
    definition: 'conventional standard gravitational acceleration at Earth sea level',
    exactSI: true
  },
  {
    name: 'solar irradiance constant',
    symbols: ['G_{sc}'],
    value: 1361,
    unit: 'watt per square meter',
    domain: 'continuum-earth',
    definition: 'mean total solar electromagnetic irradiance incident outside Earth atmosphere at one astronomical unit'
  },
  {
    name: 'air mean free path at stp',
    symbols: ['\\lambda_{air}'],
    value: 6.8e-8,
    unit: 'meter',
    domain: 'continuum-earth',
    definition: 'average distance traveled by an air molecule between collisions at ambient pressure and temperature (68 nm)'
  },
  {
    name: 'speed of sound in dry air at 293 kelvin',
    symbols: ['c_{air}'],
    value: 343.2,
    unit: 'meter per second',
    domain: 'continuum-earth',
    definition: 'adiabatic acoustic phase speed in dry air at 293.15 kelvin (343.2 m/s)'
  },
  {
    name: 'speed of sound in pure water at 298 kelvin',
    symbols: ['c_{water}'],
    value: 1497,
    unit: 'meter per second',
    domain: 'continuum-earth',
    definition: 'longitudinal acoustic wave speed in pure liquid water at 298.15 kelvin'
  },
  {
    name: 'acoustic impedance of air at 293 kelvin',
    symbols: ['Z_{air}'],
    value: 413.3,
    unit: 'pascal second per meter',
    domain: 'continuum-earth',
    definition: 'characteristic plane-wave acoustic impedance of dry air at 293.15 kelvin and 1 atm'
  },
  {
    name: 'acoustic impedance of water at 298 kelvin',
    symbols: ['Z_{water}'],
    value: 1_492_000,
    unit: 'pascal second per meter',
    domain: 'continuum-earth',
    definition: 'characteristic plane-wave acoustic impedance of liquid water at 298.15 kelvin (1.492 MRayl)'
  },
  {
    name: 'surface tension of water at 293 kelvin',
    symbols: ['\\gamma_{water}'],
    value: 0.0728,
    unit: 'newton per meter',
    domain: 'continuum-earth',
    definition: 'air-water interfacial surface tension at 293.15 kelvin (72.8 mN/m)'
  },
  {
    name: 'specific heat capacity of liquid water',
    symbols: ['c_{p,water}'],
    value: 4184,
    unit: 'joule per kilogram kelvin',
    domain: 'continuum-earth',
    definition: 'isobaric specific heat capacity of liquid water near ambient room temperature'
  },
  {
    name: 'specific heat capacity of dry air',
    symbols: ['c_{p,air}'],
    value: 1005,
    unit: 'joule per kilogram kelvin',
    domain: 'continuum-earth',
    definition: 'isobaric specific heat capacity of dry diatomic terrestrial air at 300 kelvin'
  },
  {
    name: 'adiabatic index of diatomic gas',
    symbols: ['\\gamma_{diatomic}'],
    value: 1.4,
    unit: 'dimensionless',
    domain: 'continuum-earth',
    definition: 'heat capacity ratio c_p / c_v equal to seven fifths for an ideal diatomic gas at room temperature'
  },
  {
    name: 'adiabatic index of monatomic gas',
    symbols: ['\\gamma_{monatomic}'],
    value: 1.6666667,
    unit: 'dimensionless',
    domain: 'continuum-earth',
    definition: 'heat capacity ratio c_p / c_v equal to five thirds for an ideal monatomic noble gas'
  },
  {
    name: 'molar mass of dry air',
    symbols: ['M_{air}'],
    value: 0.0289647,
    unit: 'kilogram per mole',
    domain: 'continuum-earth',
    definition: 'mean molar mass of dry terrestrial air equal to 28.9647 grams per mole'
  },
  {
    name: 'molar mass of water',
    symbols: ['M_{water}'],
    value: 0.01801528,
    unit: 'kilogram per mole',
    domain: 'continuum-earth',
    definition: 'molar mass of H2O equal to 18.01528 grams per mole'
  },
  {
    name: 'earth mean radius',
    symbols: ['R_E'],
    value: 6_371_000,
    unit: 'meter',
    domain: 'continuum-earth',
    definition: 'volumetric mean radius of Earth equal to 6371 kilometers'
  },
  {
    name: 'astronomical unit',
    symbols: ['au', 'AU'],
    value: 149_597_870_700,
    unit: 'meter',
    domain: 'continuum-earth',
    definition: 'IAU exact Earth-Sun reference distance equal to 149,597,870,700 meters',
    exactSI: true
  }
];

export interface DimensionlessPiGroupSpec {
  id: string;
  name: string;
  symbol: string;
  formulaText: string;
  definition: string;
  /** Physical regimes partitioned by this dimensionless group, used by Track B Layer 4. */
  regimes: ReadonlyArray<{
    label: string;
    min?: number;
    max?: number;
    validModels: readonly string[];
    invalidModels: readonly string[];
  }>;
}

export const DIMENSIONLESS_PI_GROUPS: readonly DimensionlessPiGroupSpec[] = [
  {
    id: 'reynolds',
    name: 'reynolds number',
    symbol: 'Re',
    formulaText: 'Re = rho * v * L / mu',
    definition: 'ratio of fluid inertial forces to viscous shear forces governing laminar-to-turbulent transition',
    regimes: [
      {
        label: 'creeping Stokes flow (Re < 1)',
        max: 1,
        validModels: ['stokes drag', 'stokes law', 'creeping flow', 'hele-shaw'],
        invalidModels: ['turbulent log-law']
      },
      {
        label: 'laminar internal pipe flow (Re < 2300)',
        max: 2300,
        validModels: ['hagen-poiseuille', 'poiseuille law', 'poiseuille flow', 'laminar pipe flow'],
        invalidModels: []
      },
      {
        label: 'fully turbulent pipe flow (Re > 4000)',
        min: 4000,
        validModels: ['colebrook', 'darcy-weisbach turbulent', 'blasius turbulent', 'k-epsilon', 'rans'],
        invalidModels: ['stokes drag', 'stokes law', 'hagen-poiseuille', 'poiseuille law', 'poiseuille flow', 'creeping flow']
      }
    ]
  },
  {
    id: 'knudsen',
    name: 'knudsen number',
    symbol: 'Kn',
    formulaText: 'Kn = lambda / L',
    definition: 'ratio of molecular or phonon mean free path to characteristic geometric length scale',
    regimes: [
      {
        label: 'continuum regime (Kn < 0.01)',
        max: 0.01,
        validModels: ['navier-stokes', 'no-slip boundary', 'fourier heat conduction'],
        invalidModels: ['free molecular effusion']
      },
      {
        label: 'transitional / ballistic / free-molecular regime (Kn > 0.1)',
        min: 0.1,
        validModels: ['boltzmann transport', 'casimir phonon', 'knudsen effusion', 'dsmc', 'ballistic transport'],
        invalidModels: ['no-slip navier-stokes', 'continuum navier-stokes', 'bulk fourier law']
      }
    ]
  },
  {
    id: 'mach',
    name: 'mach number',
    symbol: 'Ma',
    formulaText: 'Ma = v / c_s',
    definition: 'ratio of local flow speed to speed of sound governing compressibility and shock-wave formation',
    regimes: [
      {
        label: 'incompressible flow regime (Ma < 0.3)',
        max: 0.3,
        validModels: ['incompressible bernoulli', 'incompressible navier-stokes'],
        invalidModels: ['normal shock rankine-hugoniot']
      },
      {
        label: 'compressible / supersonic regime (Ma > 0.3)',
        min: 0.3,
        validModels: ['compressible euler', 'isentropic compressible', 'rankine-hugoniot', 'prandtl-meyer'],
        invalidModels: ['incompressible bernoulli', 'constant-density flow']
      }
    ]
  },
  {
    id: 'biot',
    name: 'biot number',
    symbol: 'Bi',
    formulaText: 'Bi = h * L_c / k',
    definition: 'ratio of internal conductive thermal resistance to surface convective resistance',
    regimes: [
      {
        label: 'thermally thin lumped-capacitance regime (Bi <= 0.1)',
        max: 0.1,
        validModels: ['lumped capacitance', 'lumped thermal model'],
        invalidModels: []
      },
      {
        label: 'internally gradient-dominated regime (Bi > 0.1)',
        min: 0.1,
        validModels: ['transient heat diffusion pde', 'heisler chart'],
        invalidModels: ['lumped capacitance', 'uniform internal temperature assumption']
      }
    ]
  },
  {
    id: 'fourier',
    name: 'fourier number',
    symbol: 'Fo',
    formulaText: 'Fo = alpha * t / L^2',
    definition: 'dimensionless thermal diffusion time comparing elapsed time to diffusive relaxation time L^2/alpha',
    regimes: [
      { label: 'short-time penetration layer (Fo < 0.05)', max: 0.05, validModels: ['semi-infinite erfc'], invalidModels: ['steady-state conduction'] },
      { label: 'quasi-steady thermal equilibrium (Fo > 1)', min: 1, validModels: ['steady-state conduction'], invalidModels: [] }
    ]
  },
  {
    id: 'prandtl',
    name: 'prandtl number',
    symbol: 'Pr',
    formulaText: 'Pr = nu / alpha = c_p * mu / k',
    definition: 'fluid property ratio comparing momentum diffusivity (kinematic viscosity) to thermal diffusivity',
    regimes: [
      { label: 'liquid-metal thermal-boundary dominance (Pr << 1)', max: 0.1, validModels: ['liquid metal convection'], invalidModels: [] },
      { label: 'viscous-boundary dominance in oils/water (Pr >= 0.7)', min: 0.7, validModels: ['dittus-boelter', 'colburn analogy'], invalidModels: [] }
    ]
  },
  {
    id: 'nusselt',
    name: 'nusselt number',
    symbol: 'Nu',
    formulaText: 'Nu = h * L / k_f',
    definition: 'ratio of convective to pure conductive heat transfer across a fluid boundary',
    regimes: [
      { label: 'pure conduction floor (Nu = 1)', min: 1, validModels: ['convective enhancement'], invalidModels: [] }
    ]
  },
  {
    id: 'peclet',
    name: 'peclet number',
    symbol: 'Pe',
    formulaText: 'Pe = v * L / D',
    definition: 'ratio of advective transport rate to diffusive transport rate for heat or mass',
    regimes: [
      { label: 'diffusion-dominated (Pe < 1)', max: 1, validModels: ['fickian diffusion', 'pure conduction'], invalidModels: [] },
      { label: 'advection-dominated (Pe > 10)', min: 10, validModels: ['advection-diffusion boundary layer'], invalidModels: ['pure static diffusion'] }
    ]
  },
  {
    id: 'grashof',
    name: 'grashof number',
    symbol: 'Gr',
    formulaText: 'Gr = g * beta * dT * L^3 / nu^2',
    definition: 'ratio of thermal buoyancy forces to viscous forces in natural convection',
    regimes: [
      { label: 'laminar natural convection (Gr < 1e8)', max: 1e8, validModels: ['laminar free convection'], invalidModels: [] },
      { label: 'turbulent natural convection (Gr > 1e9)', min: 1e9, validModels: ['turbulent free convection'], invalidModels: ['laminar free convection'] }
    ]
  },
  {
    id: 'weber',
    name: 'weber number',
    symbol: 'We',
    formulaText: 'We = rho * v^2 * L / gamma',
    definition: 'ratio of fluid inertia to interfacial surface tension governing droplet breakup and atomization',
    regimes: [
      { label: 'capillary-stabilized droplet (We < 1)', max: 1, validModels: ['capillary spherical droplet'], invalidModels: [] },
      { label: 'inertial breakup / atomization (We > 12)', min: 12, validModels: ['aerodynamic droplet breakup'], invalidModels: ['static young-laplace equilibrium'] }
    ]
  },
  {
    id: 'capillary',
    name: 'capillary number',
    symbol: 'Ca',
    formulaText: 'Ca = mu * v / gamma',
    definition: 'ratio of viscous drag forces to surface tension forces across a two-phase fluid interface',
    regimes: [
      { label: 'surface-tension-dominated microfluidic meniscus (Ca < 0.01)', max: 0.01, validModels: ['taylor slug flow', 'bretherton law'], invalidModels: [] }
    ]
  },
  {
    id: 'poisson',
    name: 'poisson ratio',
    symbol: 'nu',
    formulaText: 'nu = -epsilon_trans / epsilon_axial',
    definition: 'negative ratio of transverse contraction strain to axial extension strain under uniaxial elastic stress',
    regimes: [
      { label: 'thermodynamically stable isotropic 3D solid (-1 <= nu <= 0.5)', min: -1, max: 0.5, validModels: ['isotropic hooke elasticity'], invalidModels: [] }
    ]
  }
];

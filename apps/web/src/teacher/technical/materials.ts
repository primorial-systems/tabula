import type { AuthoredRelation, TechnicalConcept, TechnicalStrand } from './types';

type MaterialsRow = readonly [
  word: string,
  definition: string,
  example: string,
  dependsOn?: readonly string[],
  relations?: readonly AuthoredRelation[]
];

const isA = (object: string): AuthoredRelation => ({ predicate: 'is-a', object });
const hasPart = (object: string): AuthoredRelation => ({ predicate: 'has-part', object });
const madeOf = (object: string): AuthoredRelation => ({ predicate: 'made-of', object });
const measuredIn = (object: string): AuthoredRelation => ({ predicate: 'measured-in', object });
const hasProp = (object: string): AuthoredRelation => ({ predicate: 'has-property', object });
const usedFor = (object: string): AuthoredRelation => ({ predicate: 'used-for', object });
const causes = (object: string): AuthoredRelation => ({ predicate: 'causes', object });

function strand(strandName: TechnicalStrand, rows: readonly MaterialsRow[]): TechnicalConcept[] {
  return rows.map(([word, definition, example, dependsOn = [], relations]) => ({
    word,
    definition,
    example,
    strand: strandName,
    dependsOn,
    relations
  }));
}

/**
 * CONTINUUM MECHANICS, MATERIALS SCIENCE & ENGINEERING TRANSPORT.
 *
 * Every concept depends strictly on earlier concepts in MEASUREMENT_CONCEPTS,
 * SCIENCE_CONCEPTS, or earlier rows in this module, uses clean lowercase
 * space-separated names (`^[a-z]+( [a-z]+)*$`), and attaches `measured-in`
 * edges so `quantitiesFromGraph` and `conj.dim` immediately reason over
 * elasticity, plasticity, thermal transport, electromagnetism, and acoustics.
 */
const CONTINUUM_AND_ELASTICITY = strand('engineering', [
  ['mechanical stress', 'internal force divided by cross sectional area inside a loaded solid', 'Pulling a rod creates mechanical stress across its cross section.', ['force', 'area', 'pressure'], [isA('pressure'), measuredIn('pascal')]],
  ['tensile stress', 'mechanical stress that pulls a material apart along an axis', 'A cable under a hanging load experiences tensile stress.', ['mechanical stress'], [isA('mechanical stress'), measuredIn('pascal')]],
  ['compressive stress', 'mechanical stress that squeezes a material shorter along an axis', 'A stone column supports weight through compressive stress.', ['mechanical stress'], [isA('mechanical stress'), measuredIn('pascal')]],
  ['shear stress', 'mechanical stress acting parallel to a material cross section', 'Scissors apply shear stress across a sheet.', ['mechanical stress'], [isA('mechanical stress'), measuredIn('pascal')]],
  ['mechanical strain', 'dimensionless ratio of change in length to original length under load', 'Stretching a one meter bar by one millimeter produces mechanical strain.', ['length', 'ratio'], [isA('ratio')]],
  ['elastic deformation', 'reversible change in shape that disappears when the applied load is removed', 'A steel spring undergoes elastic deformation within its working range.', ['mechanical stress', 'mechanical strain']],
  ['plastic deformation', 'permanent change in shape that remains after the applied load is removed', 'Bending a paperclip too far produces plastic deformation.', ['mechanical stress', 'mechanical strain']],
  ['hooke law', 'within the elastic limit, mechanical stress is proportional to mechanical strain', 'Hooke law relates spring extension and elastic bar stretching to force.', ['elastic deformation', 'scientific law', 'proportion'], [isA('scientific law')]],
  ['elastic modulus', 'ratio of tensile stress to mechanical strain in the linear elastic regime', 'A high elastic modulus makes a beam resist bending deflection.', ['hooke law', 'tensile stress', 'mechanical strain'], [measuredIn('pascal')]],
  ['shear modulus', 'ratio of shear stress to shear strain in an elastic solid', 'Shear modulus governs torsional stiffness of a drive shaft.', ['shear stress', 'elastic modulus'], [measuredIn('pascal')]],
  ['bulk modulus', 'resistance of a substance to uniform compression under hydrostatic pressure', 'Low compressibility corresponds to a large bulk modulus.', ['pressure', 'volume', 'elastic modulus'], [measuredIn('pascal')]],
  ['poisson ratio', 'negative ratio of transverse strain to axial strain in a stretched body', 'Most structural metals have a poisson ratio near one third.', ['mechanical strain', 'ratio'], [isA('ratio')]],
  ['yield strength', 'the mechanical stress at which a material begins irreversible plastic deformation', 'Designers keep structural loads safely below the yield strength.', ['mechanical stress', 'plastic deformation'], [measuredIn('pascal')]],
  ['tensile strength', 'the maximum tensile stress a material withstands before necking or fracture', 'High carbon wire achieves a large tensile strength.', ['tensile stress', 'yield strength'], [measuredIn('pascal')]],
  ['stiffness', 'resistance of an elastic structure to deflection under an applied force', 'Doubling beam thickness sharply increases bending stiffness.', ['force', 'length', 'elastic deformation'], [measuredIn('newton per meter')]],
  ['torque', 'rotational moment equal to lever arm distance multiplied by perpendicular force', 'A wrench applies torque to tighten a bolt.', ['force', 'length', 'rotation'], [measuredIn('newton meter')]],
  ['fracture', 'separation of a solid body into pieces under mechanical stress', 'Sudden overload can cause brittle fracture in glass.', ['mechanical stress']],
  ['toughness', 'ability of a material to absorb mechanical energy and deform plastically without fracturing', 'Structural alloys combine high yield strength with high toughness.', ['energy', 'volume', 'fracture', 'plastic deformation']],
  ['brittleness', 'tendency of a material to fracture with very little prior plastic deformation', 'Ceramic tiles exhibit brittleness under impact.', ['fracture', 'plastic deformation']],
  ['ductility', 'ability of a solid material to sustain large tensile plastic deformation before fracture', 'Copper shows high ductility when drawn into thin wire.', ['plastic deformation', 'tensile stress']],
  ['hardness', 'resistance of a solid surface to localized plastic indentation or scratching', 'Diamond and silicon carbide exhibit extreme hardness.', ['plastic deformation', 'solid']],
  ['fatigue', 'progressive localized structural damage caused by repeated cyclic loading', 'Aircraft wings are inspected regularly to prevent metal fatigue.', ['mechanical stress', 'fracture']],
  ['creep', 'slow time dependent plastic deformation of a solid under sustained stress at elevated temperature', 'Turbine blades resist creep at high operating temperatures.', ['plastic deformation', 'temperature', 'time']]
]);

const TRANSPORT_AND_DIMENSIONLESS = strand('engineering', [
  ['thermal conductivity', 'rate of heat conduction per unit thickness and temperature gradient', 'Copper has high thermal conductivity whereas fused silica has low thermal conductivity.', ['conduction', 'heat', 'temperature', 'length', 'power'], [measuredIn('watt per meter kelvin')]],
  ['specific heat capacity', 'heat energy required to raise the temperature of one kilogram of a substance by one kelvin', 'Water has a high specific heat capacity compared with metals.', ['heat', 'mass', 'temperature', 'energy'], [measuredIn('joule per kilogram kelvin')]],
  ['heat flux', 'thermal power transferred per unit cross sectional area', 'Solar irradiance delivers heat flux to a collector plate.', ['power', 'area', 'heat'], [measuredIn('watt per square meter')]],
  ['fourier law', 'conductive heat flux is proportional to thermal conductivity and the negative temperature gradient', 'Fourier law governs steady heat flow through an insulated wall.', ['thermal conductivity', 'heat flux', 'scientific law'], [isA('scientific law')]],
  ['thermal diffusivity', 'ratio of thermal conductivity to density times specific heat capacity governing how fast temperature equalizes', 'High thermal diffusivity lets aluminum spread heat pulses rapidly.', ['thermal conductivity', 'density', 'specific heat capacity'], [measuredIn('square meter per second')]],
  ['thermal expansion coefficient', 'fractional change in linear dimension per kelvin change in temperature', 'Low thermal expansion coefficient keeps optical mirrors dimensionally stable.', ['thermal expansion', 'temperature', 'length'], [measuredIn('inverse kelvin')]],
  ['dynamic viscosity', 'internal resistance of a fluid to shear flow relating shear stress to velocity gradient', 'Honey has a much larger dynamic viscosity than liquid water.', ['liquid', 'gas', 'shear stress', 'velocity'], [measuredIn('pascal second')]],
  ['kinematic viscosity', 'ratio of dynamic viscosity to fluid density', 'Kinematic viscosity has dimensions of area divided by time.', ['dynamic viscosity', 'density'], [measuredIn('square meter per second')]],
  ['laminar flow', 'smooth layered fluid motion with little lateral mixing between adjacent streamlines', 'Low speed oil in a narrow tube exhibits laminar flow.', ['dynamic viscosity', 'velocity']],
  ['turbulent flow', 'chaotic eddy dominated fluid motion with strong momentum and heat mixing', 'Fast air over an aircraft fuselage develops turbulent flow.', ['dynamic viscosity', 'velocity']],
  ['reynolds number', 'dimensionless ratio of inertial fluid forces to viscous forces', 'A small reynolds number indicates viscosity dominated laminar flow.', ['density', 'velocity', 'length', 'dynamic viscosity', 'ratio'], [isA('ratio')]],
  ['mach number', 'dimensionless ratio of flow speed to the local speed of sound', 'Supersonic flight occurs when the mach number exceeds one.', ['speed', 'sound', 'ratio'], [isA('ratio')]],
  ['fourier number', 'dimensionless ratio of diffusive heat conduction rate to thermal energy storage rate over time', 'Transient cooling curves collapse when plotted against the fourier number.', ['thermal diffusivity', 'time', 'length', 'ratio'], [isA('ratio')]],
  ['biot number', 'dimensionless ratio of internal conductive thermal resistance to surface convective resistance', 'A small biot number justifies a lumped uniform temperature model.', ['thermal conductivity', 'length', 'convection', 'ratio'], [isA('ratio')]],
  ['prandtl number', 'dimensionless ratio of kinematic viscosity to thermal diffusivity in a fluid', 'Liquid metals have very small prandtl number values.', ['kinematic viscosity', 'thermal diffusivity', 'ratio'], [isA('ratio')]],
  ['acoustic impedance', 'product of medium density and acoustic wave speed governing wave reflection at boundaries', 'Impedance matching minimizes reflection across an acoustic interface.', ['density', 'speed', 'sound', 'wave'], [measuredIn('pascal second per meter')]],
  ['electrical resistivity', 'intrinsic material property measuring how strongly a substance opposes electric current per unit geometry', 'Metals have low electrical resistivity whereas ceramics have high electrical resistivity.', ['resistance', 'area', 'length'], [measuredIn('ohm meter')]],
  ['electrical conductivity', 'reciprocal of electrical resistivity measuring ease of charge transport in a material', 'Silver and copper possess high room temperature electrical conductivity.', ['electrical resistivity', 'electric current'], [measuredIn('siemens per meter')]],
  ['capacitance', 'electric charge stored on conductors per unit electric potential difference', 'Parallel plates separated by a dielectric store energy via capacitance.', ['electric charge', 'voltage'], [measuredIn('farad')]],
  ['inductance', 'magnetic flux linked by a circuit per unit electric current', 'A coiled conductor exhibits inductance that opposes rapid current changes.', ['magnetic field', 'electric current', 'voltage'], [measuredIn('henry')]],
  ['permittivity', 'measure of electric polarizability of a dielectric medium per unit electric field', 'High permittivity ceramics shrink capacitor volume.', ['capacitance', 'electric field', 'length'], [measuredIn('farad per meter')]],
  ['magnetic flux density', 'strength of a magnetic field measured in force per unit current length', 'Superconducting coils generate high magnetic flux density.', ['magnetic field', 'force', 'electric current', 'length'], [measuredIn('tesla')]],
  ['quality factor', 'dimensionless ratio of stored oscillation energy to energy dissipated per radian cycle', 'A quartz resonator achieves a high mechanical quality factor.', ['energy', 'frequency', 'wave', 'ratio'], [isA('ratio')]]
]);

const MICROSTRUCTURE_AND_MATERIALS = strand('materials', [
  ['crystal lattice', 'periodic three dimensional arrangement of atoms or ions in a crystalline solid', 'Metals and semiconductors form an ordered crystal lattice.', ['solid', 'atom']],
  ['unit cell', 'smallest repeating geometric building block that generates a crystal lattice by translation', 'A cubic unit cell characterizes copper and silicon.', ['crystal lattice'], [isA('matter')]],
  ['amorphous solid', 'solid lacking long range periodic atomic order', 'Silica glass is an amorphous solid.', ['solid', 'atom'], [isA('solid')]],
  ['grain boundary', 'interface separating two differently oriented crystal grains in a polycrystalline solid', 'Refining grain size increases grain boundary area and raises yield strength.', ['crystal lattice', 'yield strength'], [causes('yield strength')]],
  ['dislocation', 'line defect in a crystal lattice whose motion enables plastic slip in metals', 'Blocking dislocation motion strengthens structural alloys.', ['crystal lattice', 'plastic deformation'], [causes('plastic deformation')]],
  ['alloy', 'metallic solid solution or compound combining a base metal with one or more alloying elements', 'Steel and bronze are engineering alloys.', ['solid', 'element', 'mixture'], [isA('solid'), hasProp('conductive')]],
  ['ceramic', 'inorganic nonmetallic solid typically bonded by strong ionic and covalent bonds', 'Technical ceramics retain stiffness and strength at high temperature.', ['solid', 'ionic bond', 'covalent bond'], [isA('solid'), hasProp('refractory'), hasProp('insulating')]],
  ['polymer', 'macromolecular material composed of long chains of repeating covalent monomer units', 'Polymers offer low density and corrosion resistance.', ['molecule', 'covalent bond', 'solid'], [isA('solid'), hasProp('lightweight')]],
  ['composite material', 'engineered material combining a reinforcing phase and a matrix phase with distinct interfaces', 'Carbon fiber reinforced epoxy is a high stiffness composite material.', ['solid', 'mixture'], [isA('solid'), hasPart('matrix phase')]],
  ['matrix phase', 'continuous phase in a composite material that binds and transfers load to reinforcements', 'Epoxy resin serves as the matrix phase in structural laminates.', ['solid']],
  ['semiconductor', 'crystalline solid whose electrical conductivity lies between conductors and insulators and is tunable by doping', 'Silicon is the foundational semiconductor of integrated electronics.', ['crystal lattice', 'electrical conductivity', 'conductor', 'insulator'], [isA('solid')]],
  ['bandgap', 'minimum energy difference between the top of the valence band and bottom of the conduction band', 'Wide bandgap semiconductors withstand high breakdown electric fields.', ['semiconductor', 'energy level', 'photon'], [measuredIn('electronvolt')]],
  ['dielectric', 'electrical insulator that becomes polarized when placed in an electric field', 'Fused silica and alumina act as low loss dielectrics.', ['insulator', 'electric field', 'permittivity'], [isA('insulator')]],
  ['piezoelectricity', 'reversible linear coupling between mechanical stress and electric polarization in noncentrosymmetric crystals', 'Quartz resonators transduce voltage into vibration through piezoelectricity.', ['crystal lattice', 'mechanical stress', 'electric field']],
  ['structural steel', 'iron carbon alloy engineered for high elastic modulus and weldable load bearing frames', 'Bridges and building columns use structural steel.', ['alloy', 'elastic modulus', 'yield strength'], [isA('alloy'), usedFor('load bearing structure')]],
  ['stainless steel', 'iron chromium alloy resistant to oxidation and corrosion through a passive oxide film', 'Chemical vessels and surgical tools are machined from stainless steel.', ['alloy'], [isA('alloy'), hasProp('corrosion resistant')]],
  ['aluminum alloy', 'lightweight metallic alloy combining low density with high thermal conductivity and machinability', 'Aerospace skins and heat sinks use aluminum alloy.', ['alloy', 'density', 'thermal conductivity'], [isA('alloy'), hasProp('lightweight')]],
  ['titanium alloy', 'metallic alloy offering exceptional specific yield strength, biocompatibility, and corrosion resistance', 'Compressor rotors and implants rely on titanium alloy.', ['alloy', 'yield strength', 'density'], [isA('alloy'), hasProp('corrosion resistant')]],
  ['tungsten', 'refractory transition metal element with very high melting temperature, density, and elastic modulus', 'Tungsten resists softening under extreme thermal loads.', ['element', 'solid', 'elastic modulus'], [isA('element'), hasProp('refractory')]],
  ['fused silica', 'high purity amorphous silicon dioxide glass with ultra low thermal expansion and optical transparency', 'Precision interferometers and UV optics use fused silica.', ['amorphous solid', 'dielectric', 'thermal expansion coefficient'], [isA('amorphous solid'), isA('dielectric')]],
  ['silicon carbide', 'covalent ceramic compound with extreme elastic modulus, hardness, and high thermal conductivity', 'Silicon carbide excels in high temperature mirrors and power electronics.', ['ceramic', 'compound', 'elastic modulus', 'thermal conductivity'], [isA('ceramic'), isA('semiconductor')]],
  ['alumina', 'crystalline aluminum oxide ceramic widely used for electrical insulation, wear resistance, and refractory linings', 'High voltage substrates and bearings are sintered from alumina.', ['ceramic', 'compound', 'dielectric'], [isA('ceramic'), isA('dielectric')]],
  ['gallium nitride', 'wide bandgap compound semiconductor used in high frequency power transistors and blue solid state emitters', 'Gallium nitride switches high voltages at megahertz frequencies.', ['semiconductor', 'compound', 'bandgap'], [isA('semiconductor')]],
  ['carbon fiber', 'graphitic filament reinforcement possessing ultra high tensile strength and axial elastic modulus at low density', 'Aerospace spars embed carbon fiber in polymer matrices.', ['solid', 'composite material', 'tensile strength', 'elastic modulus'], [isA('solid'), hasProp('lightweight')]],
  ['polytetrafluoroethylene', 'fluoropolymer solid exhibiting very low friction coefficient, chemical inertness, and dielectric stability', 'Low friction seals and coaxial insulators use polytetrafluoroethylene.', ['polymer', 'dielectric', 'friction'], [isA('polymer'), isA('dielectric')]]
]);

export const MATERIALS_CONCEPTS: readonly TechnicalConcept[] = [
  ...CONTINUUM_AND_ELASTICITY,
  ...TRANSPORT_AND_DIMENSIONLESS,
  ...MICROSTRUCTURE_AND_MATERIALS
];

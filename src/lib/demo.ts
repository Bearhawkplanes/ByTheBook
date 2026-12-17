// The demo checklist: a made-up engine build with pictures and a manual, to look around the app with.
// The pictures and the PDF are built into the app (src-tauri/demo) and added by `add_demo_media`.
import { mkDoc, mkItem, mkSection, type Doc, type Item, type Media } from './model';

/** Order the files come back from `add_demo_media`. */
export const DEMO_FILES = ['manual.pdf', 'block.png', 'crank.png', 'piston.png', 'head.png', 'torque.png'] as const;

type Got = { id: string; name: string; mime: string };

export function demoDoc(files: Got[], who = 'Demo'): Doc {
  const by = (n: (typeof DEMO_FILES)[number]) => files[DEMO_FILES.indexOf(n)];
  const pic = (n: (typeof DEMO_FILES)[number], cap: string): Media => ({ id: by(n).id, name: by(n).name, mime: by(n).mime, cap });
  const pdf = by('manual.pdf').id;
  const day = 24 * 3600 * 1000;
  const t0 = Date.now() - 2 * day;

  const d = mkDoc('Demo: engine build');
  d.manual = 'Demo engine service manual';
  d.mech = true;
  d.pdfs = [{ id: pdf, name: 'Demo engine service manual', marks: [{ p: 8, t: 'Torque table' }, { p: 6, t: 'Ring gaps' }] }];

  const step = (text: string, o: Partial<Item> = {}) => mkItem(text, { pdf, ...o });
  const main = (text: string, o: Partial<Item>, steps: Item[] = []) => mkItem(text, { pdf, ...o, steps });
  const doneBy = (n: number, signed = false): Partial<Item> => ({
    done: true, by: who, at: t0 + n * 3600 * 1000,
    ...(signed ? { sign: { by: who, at: t0 + n * 3600 * 1000 + 600000 } } : {}),
  });

  const teardown = mkSection('Teardown');
  teardown.items = [
    main('Drain oil and coolant', { page: '3', qty: '6 qt', desc: 'Pull the drain plug with the engine warm so it drains fully. Keep the old oil for the lab sample.', ...doneBy(1) }, [
      step('Oil drained, filter removed', doneBy(1)),
      step('Coolant drained from block and radiator', doneBy(1)),
    ]),
    main('Mount the engine on the stand', { page: '3', desc: 'Bolt the stand to the rear block face with all four bolts before taking the hoist off.', ...doneBy(2) }),
    main('Remove manifolds and accessories', { page: '3', size: '13 mm', desc: 'Bag and label each part\'s fasteners: most bolts are the same thread but different lengths. Photograph hose routing before removing.', ...doneBy(3) }, [
      step('Intake manifold', doneBy(3)),
      step('Exhaust manifold', doneBy(3)),
      step('Water pump and brackets', doneBy(3)),
    ]),
    main('Remove the cylinder head', { page: '3', size: '14 mm', desc: 'Loosen the head bolts in the reverse of the tightening order, half a turn at a time. Lift straight up: never pry between the head and the block.', media: [pic('torque.png', 'Loosen in reverse: 10 first, 1 last')] }),
  ];

  const block = mkSection('Block inspection', true);
  block.items = [
    main('Clean the block and oil galleries', { page: '4', desc: 'Hot tank or parts washer. Remove the gallery plugs and run a brush through every passage, then blow out with air.', ...doneBy(5, true) }),
    main('Check deck flatness', { page: '4', spec: '0.004 in max', desc: 'Straightedge and feeler gauge lengthwise, across and on both diagonals. Over the limit: send it out to have the deck machined.', media: [pic('block.png', 'Straightedge positions on the deck')] }, [
      step('Lengthwise', { spec: '0.004 in max' }),
      step('Diagonal, front left to rear right', { spec: '0.004 in max' }),
      step('Diagonal, front right to rear left', { spec: '0.004 in max' }),
    ]),
    main('Measure the cylinder bores', { page: '4', qty: '4', spec: 'Taper 0.002 in max', desc: 'Top, middle and bottom of ring travel, in line with and across the crankshaft. Write each reading in the notes.' }, [
      step('Cylinder 1'), step('Cylinder 2'), step('Cylinder 3'), step('Cylinder 4'),
    ]),
    main('Fit new core plugs', { page: '4', qty: '5', size: '1-5/8 in', desc: 'Light coat of sealer on the edge, drive in square until flush.' }),
  ];

  const crank = mkSection('Crankshaft', true);
  crank.items = [
    main('Measure the journals', { page: '5', desc: 'Micrometer on every main and rod journal, in two directions.', media: [pic('crank.png', 'Main and rod journals. #3 is the thrust bearing.')] }, [
      step('Main journals', { qty: '5' }),
      step('Rod journals', { qty: '4' }),
    ]),
    main('Fit the main bearings and crank', { page: '5', qty: '5 pairs', desc: 'Assembly lube on the bearing faces only, never the backs. Main cap arrows point to the front.' }),
    main('Torque the main caps', { page: '8', spec: '65 ft-lb', size: '17 mm', desc: 'Three stages: 20, 45, then 65 ft-lb. Turn the crank by hand after each cap: it must turn smoothly with no tight spots.' }, [
      step('Stage 1', { spec: '20 ft-lb' }), step('Stage 2', { spec: '45 ft-lb' }), step('Stage 3', { spec: '65 ft-lb' }),
    ]),
    main('Check crank end play', { page: '5', spec: '0.002 - 0.007 in', desc: 'Dial indicator on the crank nose. Pry the crank fully forward and back.' }),
  ];

  const pistons = mkSection('Pistons and rods');
  pistons.items = [
    main('Check ring end gaps', { page: '6', qty: '4 sets', desc: 'Push each ring square in its own bore with a piston, then measure with a feeler gauge.' }),
    main('Fit the rings to the pistons', { page: '6', desc: 'Stagger the gaps as shown so they do not line up.', media: [pic('piston.png', 'Ring gap positions, seen from the top of the piston')] }),
    main('Install pistons and rods', { page: '6', qty: '4', desc: 'Oil the bore and rings, use a ring compressor and tap in with a hammer handle. Guide the rod so it does not touch the journal.' }, [
      step('Cylinder 1'), step('Cylinder 2'), step('Cylinder 3'), step('Cylinder 4'),
    ]),
    main('Torque the rod caps', { page: '8', spec: '45 ft-lb', size: '12 mm', desc: 'Two stages.' }),
  ];

  const head = mkSection('Cylinder head', true);
  head.items = [
    main('Lap the valves', { page: '7', qty: '8', desc: 'Lap until there is an even grey ring all the way round each seat. Clean every bit of compound off afterwards.', media: [pic('head.png', 'Valve, spring and retainer')] }),
    main('Check installed spring height', { page: '7', spec: '1.700 in', desc: 'From the spring seat to the underside of the retainer. Shim springs that are taller.' }),
    main('Fit the head gasket and head', { page: '7', desc: 'Clean both faces with a plastic scraper. New gasket goes on dry, marked side up.' }),
    main('Torque the head bolts', { page: '8', spec: '85 ft-lb', size: '14 mm', desc: 'Clean and oil the threads. Tighten in order 1 to 10, in three stages.', media: [pic('torque.png', 'Tightening order, front at the left')] }, [
      step('Stage 1, in order', { spec: '30 ft-lb' }), step('Stage 2, in order', { spec: '60 ft-lb' }), step('Stage 3, in order', { spec: '85 ft-lb' }),
    ]),
    main('Set the valve lash', { page: '7', spec: 'In 0.010 / Ex 0.012 in', desc: 'Engine cold. Set each cylinder at top dead centre of its compression stroke.' }),
  ];

  const start = mkSection('First start', true);
  start.items = [
    main('Prime the oil system', { page: '9', desc: 'Turn the pump with a priming tool until oil comes out at every rocker and the gauge shows pressure.' }),
    main('Fill fluids and check for leaks', { page: '9', qty: '6 qt oil', desc: 'Oil, coolant, then a walk round with a light at every gasket.' }),
    main('First run', { page: '9', desc: 'Hold a fast idle. Watch oil pressure and temperature, and stop at once if either looks wrong.' }),
    main('Re-check after cool-down', { page: '9', desc: 'Fluid levels and every gasket again once it has cooled.' }),
  ];

  d.sections = [teardown, block, crank, pistons, head, start];
  return d;
}

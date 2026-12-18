// The demo checklist: a made-up engine build with pictures and a manual, to look around the app with.
// It also shows the parts list, estimated times and problem flags (one fixed, two still open).
// The pictures and the PDF are built into the app (src-tauri/demo) and added by `add_demo_media`.
import { mkDoc, mkItem, mkParts, mkSection, type Doc, type Issue, type Item, type Media } from './model';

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
  const hr = 3600 * 1000;
  const issue = (id: string, text: string, n: number, fix?: { n: number; note: string; by?: string }): Issue => ({
    id, text, by: who, at: t0 + n * hr, ...(fix ? { fix: { by: fix.by ?? who, at: t0 + fix.n * hr, note: fix.note } } : {}),
  });
  const doneBy = (n: number, signed = false): Partial<Item> => ({
    done: true, by: who, at: t0 + n * 3600 * 1000,
    ...(signed ? { sign: { by: who, at: t0 + n * 3600 * 1000 + 600000 } } : {}),
  });

  // The parts list: what to pull from stores before starting. Checked off as each part is on the bench.
  const part = (text: string, qty: string, size: string, o: Partial<Item> = {}, steps: Item[] = []) => mkItem(text, { qty, size, ...o, steps });
  const got = (n: number): Partial<Item> => ({ done: true, by: who, at: t0 + n * 0.25 * hr });
  const parts = mkParts();
  parts.items = [
    part('Engine oil', '6 qt', '15W-40', got(0)),
    part('Oil filter', '1', 'CH48110-1', got(0)),
    part('Gasket set', '1 kit', 'Full engine set', { done: true, by: who, at: t0 + 0.5 * hr }, [
      part('Head gasket', '1', 'MLS', got(1)),
      part('Intake manifold gaskets', '2', '', got(1)),
      part('Exhaust manifold gaskets', '2', '', got(1)),
      part('Valve cover gasket', '1', '', got(1)),
    ]),
    part('Bearings', '', 'Standard size', {}, [
      part('Main bearing pairs', '5', 'STD', got(2)),
      part('Rod bearing pairs', '4', 'STD', got(2)),
      part('Thrust washers', '2', 'STD'),
    ]),
    part('Piston ring sets', '4', 'STD'),
    part('Core plugs', '5', '1-5/8 in'),
    part('Head bolts', '10', 'M12 x 1.5', { desc: 'Torque-to-yield: always new, never re-use the old ones.' }),
    part('Rear main seal', '1', '', { issues: [issue('demo-p3', 'On backorder at the supplier: due Friday. Everything up to the crankshaft can carry on.', 1)] }),
    part('Assembly lube', '1 tube', ''),
    part('Coolant', '2 gal', '50/50 premix'),
  ];

  const teardown = mkSection('Teardown');
  teardown.items = [
    main('Drain oil and coolant', { page: '3', est: 30, qty: '6 qt', desc: 'Pull the drain plug with the engine warm so it drains fully. Keep the old oil for the lab sample.', ...doneBy(1) }, [
      step('Oil drained, filter removed', doneBy(1)),
      step('Coolant drained from block and radiator', doneBy(1)),
    ]),
    main('Mount the engine on the stand', { page: '3', est: 45, desc: 'Bolt the stand to the rear block face with all four bolts before taking the hoist off.', ...doneBy(2) }),
    main('Remove manifolds and accessories', { page: '3', est: 90, size: '13 mm', desc: 'Bag and label each part\'s fasteners: most bolts are the same thread but different lengths. Photograph hose routing before removing.', ...doneBy(3) }, [
      step('Intake manifold', doneBy(3)),
      step('Exhaust manifold', doneBy(3)),
      step('Water pump and brackets', doneBy(3)),
    ]),
    main('Remove the cylinder head', { page: '3', size: '14 mm', est: 60, issues: [issue('demo-p1', 'Two head bolts seized (numbers 4 and 7).', 3.5, { n: 20, note: 'Penetrating oil overnight; both came out clean, threads chased.' })], desc: 'Loosen the head bolts in the reverse of the tightening order, half a turn at a time. Lift straight up: never pry between the head and the block.', media: [pic('torque.png', 'Loosen in reverse: 10 first, 1 last')] }),
  ];

  const block = mkSection('Block inspection', true);
  block.items = [
    main('Clean the block and oil galleries', { page: '4', est: 180, desc: 'Hot tank or parts washer. Remove the gallery plugs and run a brush through every passage, then blow out with air.', ...doneBy(5, true) }),
    main('Check deck flatness', { page: '4', spec: '0.004 in max', est: 30, issues: [issue('demo-p2', 'Rear diagonal reads 0.006 in: over the limit. Block needs the deck machined before the head goes on.', 6)], desc: 'Straightedge and feeler gauge lengthwise, across and on both diagonals. Over the limit: send it out to have the deck machined.', media: [pic('block.png', 'Straightedge positions on the deck')] }, [
      step('Lengthwise', { spec: '0.004 in max' }),
      step('Diagonal, front left to rear right', { spec: '0.004 in max' }),
      step('Diagonal, front right to rear left', { spec: '0.004 in max' }),
    ]),
    main('Measure the cylinder bores', { page: '4', est: 60, qty: '4', spec: 'Taper 0.002 in max', desc: 'Top, middle and bottom of ring travel, in line with and across the crankshaft. Write each reading in the notes.' }, [
      step('Cylinder 1'), step('Cylinder 2'), step('Cylinder 3'), step('Cylinder 4'),
    ]),
    main('Fit new core plugs', { page: '4', est: 30, qty: '5', size: '1-5/8 in', desc: 'Light coat of sealer on the edge, drive in square until flush.' }),
  ];

  const crank = mkSection('Crankshaft', true);
  crank.items = [
    main('Measure the journals', { page: '5', est: 45, desc: 'Micrometer on every main and rod journal, in two directions.', media: [pic('crank.png', 'Main and rod journals. #3 is the thrust bearing.')] }, [
      step('Main journals', { qty: '5' }),
      step('Rod journals', { qty: '4' }),
    ]),
    main('Fit the main bearings and crank', { page: '5', est: 60, qty: '5 pairs', desc: 'Assembly lube on the bearing faces only, never the backs. Main cap arrows point to the front.' }),
    main('Torque the main caps', { page: '8', est: 30, spec: '65 ft-lb', size: '17 mm', desc: 'Three stages: 20, 45, then 65 ft-lb. Turn the crank by hand after each cap: it must turn smoothly with no tight spots.' }, [
      step('Stage 1', { spec: '20 ft-lb' }), step('Stage 2', { spec: '45 ft-lb' }), step('Stage 3', { spec: '65 ft-lb' }),
    ]),
    main('Check crank end play', { page: '5', est: 15, spec: '0.002 - 0.007 in', desc: 'Dial indicator on the crank nose. Pry the crank fully forward and back.' }),
  ];

  const pistons = mkSection('Pistons and rods');
  pistons.items = [
    main('Check ring end gaps', { page: '6', est: 60, qty: '4 sets', desc: 'Push each ring square in its own bore with a piston, then measure with a feeler gauge.' }),
    main('Fit the rings to the pistons', { page: '6', est: 45, desc: 'Stagger the gaps as shown so they do not line up.', media: [pic('piston.png', 'Ring gap positions, seen from the top of the piston')] }),
    main('Install pistons and rods', { page: '6', est: 90, qty: '4', desc: 'Oil the bore and rings, use a ring compressor and tap in with a hammer handle. Guide the rod so it does not touch the journal.' }, [
      step('Cylinder 1'), step('Cylinder 2'), step('Cylinder 3'), step('Cylinder 4'),
    ]),
    main('Torque the rod caps', { page: '8', est: 20, spec: '45 ft-lb', size: '12 mm', desc: 'Two stages.' }),
  ];

  const head = mkSection('Cylinder head', true);
  head.items = [
    main('Lap the valves', { page: '7', est: 120, qty: '8', desc: 'Lap until there is an even grey ring all the way round each seat. Clean every bit of compound off afterwards.', media: [pic('head.png', 'Valve, spring and retainer')] }),
    main('Check installed spring height', { page: '7', est: 30, spec: '1.700 in', desc: 'From the spring seat to the underside of the retainer. Shim springs that are taller.' }),
    main('Fit the head gasket and head', { page: '7', est: 45, desc: 'Clean both faces with a plastic scraper. New gasket goes on dry, marked side up.' }),
    main('Torque the head bolts', { page: '8', est: 30, spec: '85 ft-lb', size: '14 mm', desc: 'Clean and oil the threads. Tighten in order 1 to 10, in three stages.', media: [pic('torque.png', 'Tightening order, front at the left')] }, [
      step('Stage 1, in order', { spec: '30 ft-lb' }), step('Stage 2, in order', { spec: '60 ft-lb' }), step('Stage 3, in order', { spec: '85 ft-lb' }),
    ]),
    main('Set the valve lash', { page: '7', est: 45, spec: 'In 0.010 / Ex 0.012 in', desc: 'Engine cold. Set each cylinder at top dead centre of its compression stroke.' }),
  ];

  const start = mkSection('First start', true);
  start.items = [
    main('Prime the oil system', { page: '9', est: 20, desc: 'Turn the pump with a priming tool until oil comes out at every rocker and the gauge shows pressure.' }),
    main('Fill fluids and check for leaks', { page: '9', est: 30, qty: '6 qt oil', desc: 'Oil, coolant, then a walk round with a light at every gasket.' }),
    main('First run', { page: '9', est: 40, desc: 'Hold a fast idle. Watch oil pressure and temperature, and stop at once if either looks wrong.' }),
    main('Re-check after cool-down', { page: '9', est: 15, desc: 'Fluid levels and every gasket again once it has cooled.' }),
  ];

  d.sections = [parts, teardown, block, crank, pistons, head, start];
  return d;
}

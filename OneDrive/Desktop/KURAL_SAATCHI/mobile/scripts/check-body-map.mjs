// Checks the injury map geometry and wording. Run from mobile/: node scripts/check-body-map.mjs
import assert from 'node:assert/strict';

import { BODY_ZONES, findZone, getZone, zoneCentre, zoneLabel, zonePhrase } from '../lib/bodyZones.ts';
import { injurySentence } from '../lib/injuryOptions.ts';

for (const view of ['front', 'back']) {
  const zones = BODY_ZONES[view];
  assert.equal(new Set(zones.map((zone) => zone.id)).size, zones.length);
  for (const zone of zones) {
    const centre = zoneCentre(zone);
    assert.equal(findZone(view, centre.x, centre.y)?.id, zone.id, `${view} ${zone.id}`);
    assert.ok(zone.polygon.flat().every((value) => value >= 0 && value <= 1), `${view} ${zone.id}`);
    if (zone.side) {
      // Facing the patient, their left is on the right of the screen. From behind, on the left.
      const onScreenRight = centre.x > 0.5;
      assert.equal(onScreenRight, (zone.side === 'left') === (view === 'front'), `${view} ${zone.id}`);
      const opposite = zone.side === 'left' ? 'right' : 'left';
      assert.equal(findZone(view, 1 - centre.x, centre.y)?.id, zone.id.replace(zone.side, opposite));
    }
  }
}
assert.equal(findZone('front', 0.02, 0.02), null);

const forearm = getZone('front', 'left_forearm');
assert.equal(zoneLabel('front', forearm), "Patient's LEFT forearm, front");
const details = {
  injuryType: 'laceration',
  lengthCm: 4,
  breadthCm: 1,
  depthCm: 0.5,
  possibleCause: 'blunt',
  estimatedAge: 'under_6h',
  note: '',
};
assert.equal(
  injurySentence(details, zonePhrase('front', forearm)),
  'Laceration, 4 × 1 × 0.5 cm, on the front of the left forearm. Possible cause: blunt. Estimated age: under 6 hours.',
);
assert.equal(
  injurySentence(
    { ...details, lengthCm: null, breadthCm: null, depthCm: null, possibleCause: 'reserved', estimatedAge: 'uncertain' },
    zonePhrase('front', getZone('front', 'chest')),
  ),
  'Laceration, size not measured, on the chest. Possible cause: opinion reserved. Estimated age: not certain.',
);
console.log('All body map checks passed!');

/**
 * What gets a hand-drawn outline (see surfaces.ts): every plate, panel, pill and button of the
 * interface. A class missing here keeps the old flat look; a class that no longer exists in the
 * stylesheets is caught by surfaces.test.ts.
 */
export const SURFACES = [
  '.card',
  '.card-plain',
  '.btn:not(.btn-ghost)',
  '.chip',
  '.segmented-thumb',
  '.matia-chip',
  '.toast',
  '.hint-pill',
  '.rec-pill',
  '.reconnect-pill',
  '.label',
  '.bubble',
  '.gb-preview',
  '.gb-form',
  '.whats-new',
  '.world-row',
  '.profile-card',
  '.part-pill',
  '.rule',
  '.key-slot',
  '.drop-overlay-card',
  '.ui-reveal',
  '.touch-btn',
  '.joy-base',
  '.shot-preview',
  '.pf-savebar',
  '.draw-zoom',
  '.draw-away',
  '.info-tip',
  '.matia-preview',
  '.toggle .track',
  '.toggle .knob',
].join(',');

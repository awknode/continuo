'use strict'
// Lane p5-vid (VID-020): the product catalog is local only. A section that tests the KEPT FLUX 3 / Wan 3.0 renderer
// logic (directed Mode row, continuation of a cloud clip, GMI form) runs on the test-only paid fixture
// (checks/lib/paid-fixture.cjs) for every install it makes, and the next section gets the real catalog again.
module.exports = (PL, body) => async () => {
  PL.paidCatalog = true
  try { await body() } finally { PL.paidCatalog = false }
}

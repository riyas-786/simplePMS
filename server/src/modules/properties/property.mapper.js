const { camel, compact } = require('../../db');

// The address columns of a property row, as the nested { line1, line2, city ... } object the website uses.
function addressOf(row) {
  return compact({
    line1: row.address_line1,
    line2: row.address_line2,
    city: row.city,
    state: row.state,
    country: row.country,
    postalCode: row.postal_code,
  });
}

// A property as the website sees it. `manager` can be a ready { id, name, email } object; otherwise it is just the id.
function shapeProperty(row, { manager, unitStats } = {}) {
  const {
    address_line1: _a1, address_line2: _a2, city: _c, state: _s, country: _co, postal_code: _p,
    manager_name: _mn, manager_email: _me, ...rest
  } = row;
  const out = camel(rest);
  out.address = addressOf(row);
  out.manager = manager || out.managerId;
  delete out.managerId;
  if (!out.manager) delete out.manager;
  if (unitStats) out.unitStats = unitStats;
  return out;
}

module.exports = { addressOf, shapeProperty };

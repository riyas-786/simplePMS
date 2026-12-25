// Who may see, add and remove attachments. Pure functions, unit-tested in test/attachments.test.js.
//
// `facts` are looked up by the service:
//   maintenance: { tenantUserId, assignedToId, status }
//   lease:       { tenantUserId }
//   tenant:      {}

const STAFF = ['admin', 'manager'];
const FINISHED = ['closed', 'cancelled'];
const same = (a, b) => !!a && !!b && String(a) === String(b);

function canView(user, ownerType, facts) {
  switch (ownerType) {
    case 'maintenance':
      if (user.role === 'admin' || user.role === 'manager' || user.role === 'accountant') return true;
      if (user.role === 'maintenance') return same(facts.assignedToId, user.id);
      if (user.role === 'tenant') return same(facts.tenantUserId, user.id);
      return false;
    case 'lease':
      if (user.role === 'admin' || user.role === 'manager' || user.role === 'accountant') return true;
      return user.role === 'tenant' && same(facts.tenantUserId, user.id);
    case 'tenant':
      return STAFF.includes(user.role); // ID copies and similar: office staff only
    default:
      return false;
  }
}

function canUpload(user, ownerType, facts) {
  if (!canView(user, ownerType, facts)) return false;
  if (ownerType === 'maintenance') {
    if (STAFF.includes(user.role)) return true;
    // Maintenance staff and the tenant can add photos while the request is still being worked on.
    return (user.role === 'maintenance' || user.role === 'tenant') && !FINISHED.includes(facts.status);
  }
  return STAFF.includes(user.role); // lease documents and tenant documents
}

// An attachment can be removed by office staff, or by the person who added it while the request is still going.
function canDelete(user, ownerType, facts, attachment) {
  if (!canView(user, ownerType, facts)) return false;
  if (STAFF.includes(user.role)) return true;
  return (
    ownerType === 'maintenance' &&
    (user.role === 'maintenance' || user.role === 'tenant') &&
    same(attachment.uploadedBy, user.id) &&
    !FINISHED.includes(facts.status)
  );
}

module.exports = { canView, canUpload, canDelete };
